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
import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { gunzipSync, inflateSync, zstdDecompressSync } from 'node:zlib'
import Schema from '@deepseek-ai/schemastery'
import { createWslToast, detectWsl, normalizeWslToast } from './wsl-toast.js'

const CREDENTIALS_ROUTE = '/api/credentials-plain/read'
const NOTIFY_STATUS_ROUTE = '/api/dsh-toolkit/notify/status'
const NOTIFY_TEST_ROUTE = '/api/dsh-toolkit/notify/test'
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


// ── Toolkit routes: patch runner + single-file session export ─────────────
//
// Both answer only to this machine's own browser session (same fence as the
// credentials route): loopback Host, no cross-site fetch, signed cookie.

const TOOLKIT_DIR = fileURLToPath(new URL('.', import.meta.url))
const PATCHES_DIR = join(TOOLKIT_DIR, 'patches')
const SESSIONS_ROOT = join(homedir(), '.dsh', 'sessions')
const PATCH_STATUS_ROUTE = '/api/dsh-toolkit/patches/status'
const PATCH_RUN_ROUTE = '/api/dsh-toolkit/patches/run'
const SESSION_EXPORT_ROUTE = '/api/dsh-toolkit/session/export'
const PATCH_NAME_RE = /^[A-Za-z0-9._-]+\.(?:mjs|js|sh)$/
const PATCH_TIMEOUT_MS = 120000
const EXPORT_OUTPUT_CAP = 20000

function toolkitSend(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(body))
}

async function readRequestJson(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const raw = Buffer.concat(chunks).toString('utf8')
  return raw ? JSON.parse(raw) : {}
}

/** Every patch script this checkout ships. */
async function listPatches() {
  let names = []
  try {
    names = await readdir(PATCHES_DIR)
  } catch {
    return []
  }
  const scripts = names.filter((name) => PATCH_NAME_RE.test(name)).sort()
  return Promise.all(
    scripts.map(async (name) => {
      const info = await stat(join(PATCHES_DIR, name))
      return { name, bytes: info.size, mtime: info.mtimeMs }
    }),
  )
}

/**
 * Run one patch script and report what it printed. Scripts are idempotent by
 * contract (their header says so), so running twice is safe; the point of this
 * endpoint is to re-apply them after a DSH upgrade without leaving the app.
 */
async function runPatch(name) {
  if (!PATCH_NAME_RE.test(name)) throw new Error('invalid patch name')
  const known = await listPatches()
  if (!known.some((entry) => entry.name === name)) throw new Error(`unknown patch: ${name}`)
  const file = join(PATCHES_DIR, name)
  const command = name.endsWith('.sh')
    ? { bin: '/bin/sh', args: [file] }
    : { bin: process.execPath, args: [file] }
  return await new Promise((resolve) => {
    execFile(
      command.bin,
      command.args,
      { cwd: TOOLKIT_DIR, timeout: PATCH_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, env: process.env },
      (error, stdout, stderr) => {
        resolve({
          ok: !error,
          exitCode: error && typeof error.code === 'number' ? error.code : error ? 1 : 0,
          stdout: String(stdout || '').slice(-EXPORT_OUTPUT_CAP),
          stderr: String(stderr || '').slice(-EXPORT_OUTPUT_CAP),
          error: error ? String(error.message || error) : undefined,
        })
      },
    )
  })
}

/** Locate the persisted event log for one session id. */
async function locateSessionFile(id) {
  const wanted = new Set([id, `session-${id}`])
  let homes = []
  try {
    homes = await readdir(SESSIONS_ROOT)
  } catch {
    return undefined
  }
  for (const home of homes) {
    const homeDir = join(SESSIONS_ROOT, home)
    let dirs = []
    try {
      dirs = await readdir(homeDir)
    } catch {
      continue
    }
    const hit = dirs.find((entry) => wanted.has(entry))
    if (!hit) continue
    const sessionDir = join(homeDir, hit)
    let files = []
    try {
      files = await readdir(sessionDir)
    } catch {
      continue
    }
    const pick = files.find((f) => f.endsWith('.jsonl.zstd'))
      || files.find((f) => f.endsWith('.jsonl.gz'))
      || files.find((f) => f.endsWith('.jsonl'))
    if (pick) return join(sessionDir, pick)
  }
  return undefined
}

/** The log is zstd today; keep gzip / plain readable for older profiles. */
function decodeSessionBytes(raw) {
  if (raw.length >= 4 && raw[0] === 0x28 && raw[1] === 0xb5 && raw[2] === 0x2f && raw[3] === 0xfd) {
    return zstdDecompressSync(raw).toString('utf8')
  }
  if (raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b) return gunzipSync(raw).toString('utf8')
  try {
    return inflateSync(raw).toString('utf8')
  } catch {
    return raw.toString('utf8')
  }
}

function parseSessionEvents(text) {
  const events = []
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      events.push(JSON.parse(trimmed))
    } catch {
      // A torn final line is normal for a live session; skip it.
    }
  }
  return events
}

function textOfContent(content) {
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (block && block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
  }
  return parts.join('\n\n').trim()
}

const ROLE_LABEL = { user: '用户', assistant: '助手', 'tool-call': '工具调用', 'tool-result': '工具结果' }

function formatTime(time) {
  if (!Number.isFinite(time)) return ''
  try {
    return new Date(time).toISOString().replace('T', ' ').slice(0, 19)
  } catch {
    return ''
  }
}

/** One flat transcript: user / assistant text / tool calls / results. */
function buildTranscript(events, options) {
  const includeTools = !options || options.includeTools !== false
  const includeReasoning = Boolean(options && options.includeReasoning)
  const records = []
  for (const event of events) {
    const data = event.data || {}
    if (event.type === 'user/message') {
      const text = textOfContent(data.content)
      if (text) records.push({ role: 'user', time: event.time, text })
      continue
    }
    if (event.type === 'assistant/message') {
      const message = data.message || {}
      const content = Array.isArray(message.content) ? message.content : []
      if (includeReasoning) {
        const reasoning = content
          .filter((block) => block && block.type === 'reasoning' && typeof block.text === 'string')
          .map((block) => block.text)
          .join('\n\n')
          .trim()
        if (reasoning) records.push({ role: 'reasoning', time: event.time, text: reasoning })
      }
      const text = textOfContent(content)
      if (text) records.push({ role: 'assistant', time: event.time, text })
      continue
    }
    if (event.type === 'tool/call' && includeTools) {
      let parsed = data.arguments
      try {
        parsed = JSON.parse(data.arguments)
      } catch {
        // keep the raw string
      }
      records.push({ role: 'tool-call', time: event.time, name: data.name, input: parsed })
      continue
    }
    if (event.type === 'tool/result' && includeTools) {
      const text = textOfContent((data.message || {}).content)
      if (text) records.push({ role: 'tool-result', time: event.time, text })
    }
  }
  return records
}

function sessionMeta(events, fallbackId) {
  const head = events.find((event) => event.type === 'session') || {}
  const titleEvent = [...events].reverse().find((event) => event.type === 'session/title')
  const title = titleEvent && titleEvent.data && titleEvent.data.title
  return {
    id: head.id || fallbackId,
    cwd: head.cwd || '',
    createdAt: head.createdAt,
    title: typeof title === 'string' && title.trim() ? title.trim() : '未命名会话',
  }
}

function fenceFor(text, lang) {
  const body = String(text == null ? '' : text)
  let fence = '```'
  while (body.includes(fence)) fence += '`'
  return `${fence}${lang || ''}\n${body}\n${fence}`
}

function buildExportMarkdown(events, meta) {
  const records = buildTranscript(events, { includeTools: true })
  const out = [`# ${meta.title}`, '']
  out.push(`- 会话：\`${meta.id}\``)
  if (meta.cwd) out.push(`- 工作目录：\`${meta.cwd}\``)
  if (Number.isFinite(meta.createdAt)) out.push(`- 创建时间：${formatTime(meta.createdAt)}`)
  out.push(`- 导出时间：${formatTime(Date.now())}`)
  out.push(`- 记录数：${records.length}`, '', '---', '')
  for (const record of records) {
    if (record.role === 'tool-call') {
      const input = typeof record.input === 'string' ? record.input : JSON.stringify(record.input, null, 2)
      out.push('<details>', `<summary>工具调用：${record.name || 'unknown'}</summary>`, '', fenceFor(input, 'json'), '', '</details>', '')
      continue
    }
    if (record.role === 'tool-result') {
      out.push('<details>', '<summary>工具结果</summary>', '', fenceFor(record.text, 'text'), '', '</details>', '')
      continue
    }
    if (record.role === 'reasoning') {
      out.push('### 思考', '', record.text, '')
      continue
    }
    out.push(`## ${ROLE_LABEL[record.role] || record.role}`, '', record.text, '')
  }
  return out.join('\n')
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function buildExportHtml(events, meta) {
  const records = buildTranscript(events, { includeTools: true })
  const parts = []
  for (const record of records) {
    const time = formatTime(record.time)
    if (record.role === 'tool-call') {
      const input = typeof record.input === 'string' ? record.input : JSON.stringify(record.input, null, 2)
      parts.push(
        `<details class="tool"><summary>工具调用 · ${escapeHtml(record.name || 'unknown')}</summary><pre>${escapeHtml(input)}</pre></details>`,
      )
      continue
    }
    if (record.role === 'tool-result') {
      parts.push(`<details class="tool"><summary>工具结果</summary><pre>${escapeHtml(record.text)}</pre></details>`)
      continue
    }
    const kind = record.role === 'user' ? 'user' : record.role === 'assistant' ? 'assistant' : 'other'
    parts.push(
      `<section class="${kind}"><header><span>${escapeHtml(ROLE_LABEL[record.role] || record.role)}</span><time>${escapeHtml(time)}</time></header><div class="body">${escapeHtml(record.text).replace(/\n/g, '<br>')}</div></section>`,
    )
  }
  const stamp = formatTime(Date.now())
  return `<!doctype html>
<html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(meta.title)}</title>
<style>
:root{color-scheme:light dark}
body{margin:0;padding:24px;font:15px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;max-width:900px;margin:0 auto;background:#fafafa;color:#1c1c1e}
@media (prefers-color-scheme:dark){body{background:#141416;color:#e8e8ea}}
h1{font-size:22px;margin:0 0 8px}
.meta{font-size:12px;opacity:.62;margin-bottom:20px}
.meta code{font-size:11px}
section{border:1px solid rgba(128,128,128,.28);border-radius:10px;padding:10px 14px;margin:12px 0;background:rgba(128,128,128,.06)}
section.user{border-left:3px solid #3b82f6}
section.assistant{border-left:3px solid #22c55e}
section header{display:flex;justify-content:space-between;font-size:12px;opacity:.7;margin-bottom:6px}
.body{white-space:normal;word-break:break-word}
details.tool{margin:8px 0 8px 12px;font-size:13px;opacity:.92}
details.tool summary{cursor:pointer;opacity:.8}
pre{white-space:pre-wrap;word-break:break-word;background:rgba(128,128,128,.12);padding:10px;border-radius:8px;overflow:auto;max-height:420px;font-size:12px}
footer{margin-top:28px;font-size:11px;opacity:.5;text-align:center}
</style></head><body>
<h1>${escapeHtml(meta.title)}</h1>
<div class="meta">会话 <code>${escapeHtml(meta.id)}</code>${meta.cwd ? ` · 工作目录 <code>${escapeHtml(meta.cwd)}</code>` : ''} · 导出于 ${escapeHtml(stamp)}</div>
${parts.join('\n')}
<footer>由 dsh-toolkit 导出 · ${escapeHtml(meta.id)}</footer>
</body></html>`
}

function safeFileName(title) {
  const cleaned = String(title || 'session').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim()
  return (cleaned || 'session').slice(0, 80)
}

function patchesStatusRoute(req, res, secure) {
  return (async () => {
    try {
      if (req.method !== 'GET') return toolkitSend(res, 405, { error: 'method not allowed' })
      const { doc } = await loadCredentialsDocument()
      if (!authenticated(req, doc, secure)) return toolkitSend(res, 401, { error: 'unauthorized' })
      const patches = await listPatches()
      toolkitSend(res, 200, { ok: true, dir: PATCHES_DIR, patches })
    } catch (error) {
      toolkitSend(res, 500, { ok: false, error: String((error && error.message) || error) })
    }
  })()
}

function patchesRunRoute(req, res, secure) {
  return (async () => {
    try {
      if (req.method !== 'POST') return toolkitSend(res, 405, { error: 'method not allowed' })
      const { doc } = await loadCredentialsDocument()
      if (!authenticated(req, doc, secure)) return toolkitSend(res, 401, { error: 'unauthorized' })
      const body = await readRequestJson(req)
      const name = typeof body.name === 'string' ? body.name : ''
      const result = await runPatch(name)
      toolkitSend(res, 200, { ok: result.ok, name, ...result })
    } catch (error) {
      toolkitSend(res, 500, { ok: false, error: String((error && error.message) || error) })
    }
  })()
}

function sessionExportRoute(req, res, secure) {
  return (async () => {
    try {
      if (req.method !== 'GET') return toolkitSend(res, 405, { error: 'method not allowed' })
      const { doc } = await loadCredentialsDocument()
      if (!authenticated(req, doc, secure)) return toolkitSend(res, 401, { error: 'unauthorized' })
      const url = new URL(req.url || '/', 'http://localhost')
      const id = url.searchParams.get('id') || ''
      if (!/^[A-Za-z0-9._:-]{1,200}$/.test(id)) return toolkitSend(res, 400, { error: 'invalid session id' })
      const format = (url.searchParams.get('format') || 'md').toLowerCase() === 'html' ? 'html' : 'md'
      const file = await locateSessionFile(id)
      if (!file) return toolkitSend(res, 404, { error: 'session not found', id })
      const events = parseSessionEvents(decodeSessionBytes(await readFile(file)))
      const meta = sessionMeta(events, id)
      const body = format === 'html' ? buildExportHtml(events, meta) : buildExportMarkdown(events, meta)
      const name = `${safeFileName(meta.title)}.${format}`
      res.writeHead(200, {
        'content-type': format === 'html' ? 'text/html; charset=utf-8' : 'text/markdown; charset=utf-8',
        'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
        'cache-control': 'no-store',
      })
      res.end(body)
    } catch (error) {
      toolkitSend(res, 500, { error: String((error && error.message) || error) })
    }
  })()
}

function applyToolkitRoutes(webCtx, secure) {
  webCtx.effect(() => {
    const disposers = [
      webCtx.webServer.register({ kind: 'exact', path: PATCH_STATUS_ROUTE, handler: (req, res) => patchesStatusRoute(req, res, secure) }),
      webCtx.webServer.register({ kind: 'exact', path: PATCH_RUN_ROUTE, handler: (req, res) => patchesRunRoute(req, res, secure) }),
      webCtx.webServer.register({ kind: 'exact', path: SESSION_EXPORT_ROUTE, handler: (req, res) => sessionExportRoute(req, res, secure) }),
    ]
    return () => {
      for (const dispose of disposers.splice(0)) {
        try {
          dispose()
        } catch {
          // teardown must not throw
        }
      }
    }
  }, 'dsh-toolkit: routes')
}

// ---------------------------------------------------------------------------
// WSL notifications — migrated from local dsh-notify (WSL toast channel).
//
// The host runs inside WSL, where no native notification surface exists: the
// page's browser notifications stop with the tab. This mount subscribes to the
// session event feed directly and turns a finished turn or a pending approval
// into a Windows toast through the bundled bridge (notify-send daemon, with
// PowerShell WinRT interop as the fallback). It is auto-enabled only when the
// host really is WSL; every other platform simply gets no mount and a status
// route that says so.
// ---------------------------------------------------------------------------
function applyWslNotify(ctx) {
  const wsl = detectWsl()
  const toast = wsl ? createWslToast({ config: normalizeWslToast(undefined), logger: ctx.logger }) : null
  const lastTurnAt = new Map()
  const seenApprovals = new Set()
  const TURN_THROTTLE_MS = 15000
  const APPROVAL_CACHE_LIMIT = 500
  const sessionTitle = (session) => {
    const header = session && session.header
    const title = header && typeof header.title === 'string' ? header.title.trim() : ''
    return title.length > 0 ? title : 'DSH'
  }
  const reasonKind = (reason) => {
    if (typeof reason === 'string') return reason
    if (reason && typeof reason === 'object' && typeof reason.kind === 'string') return reason.kind
    return ''
  }

  if (toast) {
    ctx.effect(() => {
      const off = ctx.on('session/event', (session, event) => {
        try {
          const type = event && event.type
          if (type === 'approval/asked') {
            const id = event.data && event.data.id !== undefined ? String(event.data.id) : ''
            if (id.length > 0) {
              if (seenApprovals.has(id)) return
              seenApprovals.add(id)
              if (seenApprovals.size > APPROVAL_CACHE_LIMIT) seenApprovals.delete(seenApprovals.values().next().value)
            }
            const tool = event.data && typeof event.data.toolName === 'string' && event.data.toolName.length > 0 ? event.data.toolName : '工具'
            const raw = event.data && typeof event.data.reason === 'string' ? event.data.reason.trim() : ''
            const reason = raw.length > 120 ? `${raw.slice(0, 119)}…` : raw
            void toast.send({
              title: `需要确认 · ${sessionTitle(session)}`,
              body: reason.length > 0 ? `${tool} · ${reason}` : tool,
              type: 'warning',
            })
            return
          }
          if (type !== 'turn/end') return
          const header = session && session.header
          const sessionId = header && typeof header.id === 'string' ? header.id : 'unknown'
          const kind = reasonKind(event.data && event.data.reason)
          const now = Date.now()
          // Only a normal finish is throttled: an aborted or failed turn is
          // exactly the alert worth interrupting for.
          if ((kind === '' || kind === 'completed') && now - (lastTurnAt.get(sessionId) || 0) < TURN_THROTTLE_MS) return
          lastTurnAt.set(sessionId, now)
          void toast.send({
            title: kind === '' || kind === 'completed' ? '回复完成' : `回复中断（${kind}）`,
            body: sessionTitle(session),
            type: 'info',
          })
        } catch (error) {
          ctx.logger?.warn?.(`dsh-toolkit: 通知事件处理失败: ${error && error.message ? error.message : error}`)
        }
      })
      return () => {
        if (typeof off === 'function') off()
      }
    }, 'dsh-toolkit: WSL 通知订阅')
    ctx.effect(() => () => toast.dispose(), 'dsh-toolkit: WSL 通知清理')
  }

  ctx.inject(['webServer'], (inner) => {
    inner.effect(() =>
      inner.webServer.register({
        kind: 'exact',
        path: NOTIFY_STATUS_ROUTE,
        handler: (req, res) => {
          if (req.method !== 'GET' && req.method !== 'HEAD') return toolkitSend(res, 405, { error: 'method not allowed' })
          toolkitSend(res, 200, { wsl, enabled: toast !== null, probe: toast ? toast.probe() : null })
        },
      }),
    )
    inner.effect(() =>
      inner.webServer.register({
        kind: 'exact',
        path: NOTIFY_TEST_ROUTE,
        handler: (req, res) => {
          if (req.method !== 'POST') return toolkitSend(res, 405, { error: 'method not allowed' })
          if (!toast) return toolkitSend(res, 409, { ok: false, error: '该主机不在 WSL 中，未挂载 WSL 通知' })
          void toast.send({ title: 'DSH 通知测试', body: '来自 dsh-toolkit 的 WSL 通知', type: 'info' }).then(
            (result) => toolkitSend(res, 200, { ok: result.ok === true, result }),
            (error) => toolkitSend(res, 500, { ok: false, error: String((error && error.message) || error) }),
          )
        },
      }),
    )
  })
}

/** Restart routes, mounted only when a web server exists in this profile. */
function applyRestart(outer, config) {
  outer.inject(['webServer'], (ctx) => applyRestartRoutes(ctx, config))
}

const RestartConfig = Schema.object({
  unit: Schema.string()
    .default('dsh-web.service')
    .description('systemctl --user 管理的 DSH 服务单元名 / systemd user unit that runs this DSH web instance'),
  restartMode: Schema.union(['systemd', 'command'])
    .default('systemd')
    .description('重启方式：systemd = systemctl --user restart <unit>；command = 自定义命令 / restart strategy'),
  restartCommand: Schema.string()
    .default('')
    .description('restartMode=command 时执行的 shell 命令（异步，不等待）/ command run instead of systemctl'),
  stopMode: Schema.union(['systemd', 'command'])
    .default('systemd')
    .description('仅关闭方式：systemd = systemctl --user stop <unit>；command = 自定义命令 / stop strategy'),
  stopCommand: Schema.string()
    .default('')
    .description('stopMode=command 时执行的 shell 命令（异步，不等待）/ command run instead of systemctl'),
  confirmRestart: Schema.boolean()
    .default(true)
    .description('重启前弹出确认框 / ask for confirmation before restarting'),
  confirmStop: Schema.boolean()
    .default(true)
    .description('仅关闭前弹出确认框 / ask for confirmation before stopping'),
  showMenuRestart: Schema.boolean()
    .default(true)
    .description('在账户弹出菜单「退出登录」下方显示「重启 DSH」/ show restart item in the account menu'),
  showMenuStop: Schema.boolean()
    .default(true)
    .description('在账户弹出菜单中显示关闭项 / show close-only item in the account menu'),
  labelRestart: Schema.string()
    .default('重启')
    .description('账户菜单重启项文字 / restart item label'),
  labelStop: Schema.string()
    .default('关闭')
    .description('账户菜单关闭项文字 / close-only item label'),
  showHotRestart: Schema.boolean()
    .default(true)
    .description('在侧栏折叠按钮左侧显示热重启按钮 / show hot-restart button beside the sidebar toggle'),
  showSidebarHard: Schema.boolean()
    .default(true)
    .description('在侧栏折叠按钮旁显示硬刷新按钮 / show hard-refresh button beside the sidebar toggle'),
  hotMode: Schema.union(['plugins', 'command'])
    .default('plugins')
    .description('热重启方式：plugins = 进程内重载插件与配置（hmr）；command = 自定义命令 / hot restart strategy'),
  hotCommand: Schema.string()
    .default('')
    .description('hotMode=command 时执行的 shell 命令 / command run for hot restart'),
  reloadAfter: Schema.boolean()
    .default(true)
    .description('重启/热重启成功后自动刷新页面 / reload the page after a successful restart'),
  pollTimeoutMs: Schema.number()
    .default(90000)
    .description('客户端等待后端恢复的最长时间（毫秒）/ client recovery timeout in ms'),
})

const DEFAULT_SETTINGS = {
  unit: 'dsh-web.service',
  restartMode: 'systemd',
  restartCommand: '',
  stopMode: 'systemd',
  stopCommand: '',
  confirmRestart: true,
  confirmStop: true,
  showMenuRestart: true,
  showMenuStop: true,
  labelRestart: '重启',
  labelStop: '关闭',
  showHotRestart: true,
  showSidebarHard: true,
  hotMode: 'plugins',
  hotCommand: '',
  reloadAfter: true,
  pollTimeoutMs: 90000,
}

const DELAY_BEFORE_SPAWN_MS = 250

let restartPending = false
let hotPending = false

function isLoopbackRequest(req) {
  const address = req.socket?.remoteAddress
  if (address !== '127.0.0.1' && address !== '::1' && address !== '::ffff:127.0.0.1') return false
  const host = req.headers?.host
  if (typeof host !== 'string') return false
  let hostUrl
  try {
    hostUrl = new URL(`http://${host}`)
  } catch {
    return false
  }
  if (hostUrl.hostname !== '127.0.0.1' && hostUrl.hostname !== 'localhost' && hostUrl.hostname !== '[::1]') return false
  if (req.headers?.['sec-fetch-site'] === 'cross-site') return false
  const origin = req.headers?.origin
  if (origin === undefined) return true
  try {
    return new URL(origin).host === hostUrl.host
  } catch {
    return false
  }
}

function writeJson(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
  })
  res.end(JSON.stringify(body))
}

function settingsOf(config) {
  return { ...DEFAULT_SETTINGS, ...(config ?? {}) }
}

/** Run a shell command detached; errors are reported through onError. */
function runDetached(command, args, onError) {
  try {
    const child = spawn(command, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    })
    child.on('error', error => onError?.(error))
    child.unref()
    return true
  } catch (error) {
    onError?.(error)
    return false
  }
}

function runShellDetached(command, onError) {
  return runDetached('/bin/sh', ['-c', command], onError)
}

function systemdUnit(unit) {
  const trimmed = typeof unit === 'string' ? unit.trim() : ''
  if (trimmed === '' || /[\s;|&$`]/.test(trimmed)) return undefined
  return trimmed
}

function emitBackgroundError(kind, error) {
  console.warn(`[dsh-restart] ${kind} failed:`, error instanceof Error ? error.message : error)
}

function schedule(kind, settings, onError) {
  if (kind === 'restart') {
    if (settings.restartMode === 'command') {
      const command = settings.restartCommand.trim()
      if (command === '') return false
      return runShellDetached(command, onError)
    }
    const unit = systemdUnit(settings.unit)
    if (unit === undefined) return false
    return runDetached('systemctl', ['--user', 'restart', '--no-block', unit], onError)
  }
  if (settings.stopMode === 'command') {
    const command = settings.stopCommand.trim()
    if (command === '') return false
    return runShellDetached(command, onError)
  }
  const unit = systemdUnit(settings.unit)
  if (unit === undefined) return false
  return runDetached('systemctl', ['--user', 'stop', '--no-block', unit], onError)
}

function applyRestartRoutes(ctx, config) {
  const settings = () => settingsOf(config)

  const statusHandler = (req, res) => {
    if (!isLoopbackRequest(req)) {
      writeJson(res, 403, { error: 'forbidden: loopback-only' })
      return
    }
    if ((req.method ?? 'GET') !== 'GET') {
      writeJson(res, 405, { error: `method not allowed: ${req.method}` })
      return
    }
    const hmr = ctx.get('hmr')
    writeJson(res, 200, {
      ok: true,
      pid: process.pid,
      pending: restartPending,
      hotPending,
      hotAvailable: typeof hmr?.reconcileProfile === 'function',
      settings: settings(),
    })
  }

  const actionHandler = (kind, extra) => (req, res) => {
    if (!isLoopbackRequest(req)) {
      writeJson(res, 403, { error: 'forbidden: loopback-only' })
      return
    }
    if ((req.method ?? 'GET') !== 'POST') {
      writeJson(res, 405, { error: `method not allowed: ${req.method}` })
      return
    }
    const current = settings()
    if (kind === 'restart' || kind === 'stop') {
      if (restartPending) {
        writeJson(res, 202, { ok: true, note: 'restart/stop already scheduled' })
        return
      }
      restartPending = true
      writeJson(res, 200, { ok: true, note: kind === 'restart' ? 'restart scheduled' : 'stop scheduled' })
      // Give the HTTP response a moment to flush before the unit goes away.
      setTimeout(() => {
        const spawned = schedule(kind, current, error => emitBackgroundError(kind, error))
        if (!spawned) {
          restartPending = false
          emitBackgroundError(kind, new Error('no usable unit or command configured'))
        }
      }, DELAY_BEFORE_SPAWN_MS)
      return
    }
    void (async () => {
      if (hotPending) {
        writeJson(res, 202, { ok: true, note: 'hot restart already running' })
        return
      }
      hotPending = true
      try {
        if (current.hotMode === 'command') {
          const command = current.hotCommand.trim()
          if (command === '') throw new Error('hotMode=command 但 hotCommand 为空')
          const spawned = runShellDetached(command, error => emitBackgroundError('hot restart command', error))
          if (!spawned) throw new Error('hot restart command could not be spawned')
          writeJson(res, 200, { ok: true, note: 'hot restart command started' })
          return
        }
        const hmr = ctx.get('hmr')
        if (typeof hmr?.reconcileProfile !== 'function') {
          throw new Error('当前 profile 未启用 DSH HMR，无法进程内热重载')
        }
        const result = await hmr.runExclusive(() => hmr.reconcileProfile())
        writeJson(res, 200, {
          ok: true,
          warnings: result?.warnings ?? [],
          pending: Array.isArray(result?.pending) ? result.pending.length : 0,
          restartReason: result?.restartReason ?? undefined,
        })
      } catch (error) {
        writeJson(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) })
      } finally {
        hotPending = false
      }
    })()
  }

  ctx.effect(
    () => {
      const disposers = [
        ctx.webServer.register({ kind: 'exact', path: '/api/dsh-restart/status', handler: statusHandler }),
        ctx.webServer.register({ kind: 'exact', path: '/api/dsh-restart/restart', handler: actionHandler('restart') }),
        ctx.webServer.register({ kind: 'exact', path: '/api/dsh-restart/stop', handler: actionHandler('stop') }),
        ctx.webServer.register({ kind: 'exact', path: '/api/dsh-restart/hot', handler: actionHandler('hot') }),
      ]
      return () => {
        for (const dispose of disposers.splice(0)) {
          try {
            dispose()
          } catch (error) {
            emitBackgroundError('route dispose', error)
          }
        }
      }
    },
    'dsh-restart: routes',
  )
}

export const Config = RestartConfig

export function apply(ctx, config) {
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
  applyRestart(ctx, config)
  applyWslNotify(ctx)
  ctx.inject(['webServer'], (inner) => {
    applyToolkitRoutes(inner, inner.webServer?.protocol === 'https:')
  })
}
