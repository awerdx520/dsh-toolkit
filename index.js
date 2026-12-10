/**
 * Host half of dsh-toolkit.
 *
 * Every capability that needs a Host service is mounted here and may be absent
 * in a profile that does not run it (for example a headless profile has no
 * webServer), so each mount waits for its service with ctx.inject and does
 * nothing when the service never appears.
 *
 * The only Host capability today is the credentials reader used by the
 * Credentials settings page: the engine's credentials Remote is write-only by
 * design (no method returns a secret), so revealing a value the owner already
 * stored on this machine needs one loopback-only route. See credentialsRoute().
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

const CREDENTIALS_ROUTE = '/api/credentials-plain/read'
const CREDENTIAL_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/

/** Signed browser-session record key created by dsh-client-connection. */
const AUTH_RECORD_KEY = 'client-connection/browser-session'
const COOKIE_PREFIX = 'dsh-auth-'
const SECRET_BYTES = 32
const COOKIE_PAYLOAD_VERSIONS = new Set([1, 2])
const COOKIE_VALUE_VERSIONS = ['v1', 'v2']

function dshHome() {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

async function loadCredentialsDocument() {
  const file = join(dshHome(), '.credentials.yaml')
  const text = await readFile(file, 'utf8')
  const { default: yaml } = await import('js-yaml')
  return { doc: yaml.load(text) || {}, file }
}

function readCredential(doc, ref) {
  const refs = (doc && doc.refs) || {}
  return Object.prototype.hasOwnProperty.call(refs, ref) ? refs[ref] : undefined
}

function isLoopbackHostname(hostname) {
  const name = hostname.toLowerCase()
  if (name === 'localhost' || name === '::1') return true
  if (name.startsWith('127.')) return true
  return false
}

/** Host header must name a loopback authority: rebinding keeps the attacker's name there. */
function trustedHost(host) {
  if (typeof host !== 'string' || !host) return false
  try {
    return isLoopbackHostname(new URL(`http://${host}`).hostname)
  } catch {
    return false
  }
}

function b64url(buffer) {
  return Buffer.from(buffer).toString('base64url')
}

function signingSecret(doc) {
  const record = (doc && doc.records && doc.records[AUTH_RECORD_KEY]) || undefined
  if (!record || record.kind !== 'grant' || !record.payload || typeof record.payload.secret !== 'string') return undefined
  const secret = Buffer.from(record.payload.secret, 'base64url')
  return secret.byteLength === SECRET_BYTES ? secret : undefined
}

function cookieValue(headerValue, name) {
  if (typeof headerValue !== 'string') return undefined
  for (const segment of headerValue.split(';')) {
    const at = segment.indexOf('=')
    if (at === -1 || segment.slice(0, at).trim() !== name) continue
    return segment.slice(at + 1).trim()
  }
  return undefined
}

function decodeCookie(value, secret) {
  const parts = value.split('.')
  if (parts.length !== 3) return undefined
  const [version, body, encodedSignature] = parts
  if (!COOKIE_VALUE_VERSIONS.includes(version) || !body || !encodedSignature) return undefined
  const actual = Buffer.from(encodedSignature, 'base64url')
  const expected = createHmac('sha256', secret).update(body).digest()
  if (actual.byteLength !== expected.byteLength || !timingSafeEqual(actual, expected)) return undefined
  let decoded
  try {
    decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
  } catch {
    return undefined
  }
  if (!decoded || typeof decoded !== 'object') return undefined
  if (!COOKIE_PAYLOAD_VERSIONS.has(decoded.version) || version !== `v${decoded.version}`) return undefined
  if (typeof decoded.authority !== 'string') return undefined
  if (!Number.isSafeInteger(decoded.issuedAt) || !Number.isSafeInteger(decoded.expiresAt)) return undefined
  return { version: decoded.version, authority: decoded.authority, issuedAt: decoded.issuedAt, expiresAt: decoded.expiresAt }
}

/** Mirrors BrowserAuth.authenticate: authority-bound signed cookie, unexpired. */
function authenticated(req, doc, secure) {
  const host = req.headers.host
  if (!trustedHost(host)) return false
  if (req.headers['sec-fetch-site'] === 'cross-site') return false
  const origin = req.headers.origin
  if (origin !== undefined) {
    try {
      if (new URL(origin).host !== host) return false
    } catch {
      return false
    }
  }
  const secret = signingSecret(doc)
  if (!secret) return false
  const authority = secure ? `https://${host}` : host
  const name = COOKIE_PREFIX + b64url(createHash('sha256').update(authority).digest())
  const value = cookieValue(req.headers.cookie, name)
  if (!value) return false
  const payload = decodeCookie(value, secret)
  if (!payload || payload.authority !== authority) return false
  const now = Date.now()
  if (payload.issuedAt > now || payload.expiresAt <= now) return false
  if (payload.expiresAt <= payload.issuedAt) return false
  return true
}

/**
 * Read a stored credential in clear text for the Credentials settings page.
 *
 * SECURITY: the route answers a persisted secret, so it enforces the same fence
 * the engine applies to /api requests:
 *  1. Host must name this machine (loopback), which defeats DNS rebinding.
 *  2. Cross-site browser requests are refused.
 *  3. The request must carry a browser-session cookie signed by the engine's
 *     own secret, verified here.
 * Anything else gets 401.
 */
function credentialsRoute(req, res, secure) {
  const send = (status, body) => {
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    })
    res.end(JSON.stringify(body))
  }
  if (req.method !== 'POST') return send(405, { error: 'method not allowed' })
  return (async () => {
    try {
      const { doc } = await loadCredentialsDocument()
      if (!authenticated(req, doc, secure)) return send(401, { error: 'unauthorized' })
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
      if (body && body.op === 'list') {
        const refs = Object.keys(doc.refs || {}).filter((name) => CREDENTIAL_NAME_RE.test(name)).sort()
        return send(200, { refs })
      }
      const ref = typeof body.ref === 'string' ? body.ref : ''
      if (!CREDENTIAL_NAME_RE.test(ref)) return send(400, { error: 'invalid ref' })
      const value = readCredential(doc, ref)
      if (value === undefined) return send(404, { error: 'not found' })
      send(200, { ref, value: String(value) })
    } catch (e) {
      send(500, { error: String((e && e.message) || e) })
    }
  })()
}

export function apply(ctx) {
  // The route only exists where a web server does; a headless profile simply
  // never gets the service and the pack keeps working without it.
  ctx.inject(['webServer'], (inner) => {
    const secure = inner.webServer?.protocol === 'https:'
    inner.effect(() =>
      inner.webServer.register({
        kind: 'exact',
        path: CREDENTIALS_ROUTE,
        handler: (req, res) => credentialsRoute(req, res, secure),
      }),
    )
  })
}
