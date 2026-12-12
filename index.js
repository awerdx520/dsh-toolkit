/**
 * Host half of dsh-toolkit.
 *
 * Every capability that needs a Host service is mounted here and may be absent
 * in a profile that does not run it (for example a headless profile has no
 * webServer), so each mount waits for its service with ctx.inject and does
 * nothing when the service never appears.
 *
 * Host capabilities mounted here (each module waits for its own services):
 * credentials plaintext route, restart / hot-reload routes, session export and
 * patch replay, notification delivery (the page raises browser notifications
 * while it is up, Windows toasts are the fallback once no page can), and the
 * usage ledger. The engine's credentials Remote is write-only by design (no
 * method returns a secret), so revealing a value the owner already stored on
 * this machine needs one loopback-only route. See credentialsRoute().
 */
import { appendFile, mkdir, readFile, readdir, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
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
const NOTIFY_PRESENCE_ROUTE = '/api/dsh-toolkit/notify/presence'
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

/**
 * Same-origin fence for the notification presence beat: a page on another site
 * must not be able to claim "a DSH page is open" and silence the Windows toast.
 */
function notifyTrustedRequest(req) {
  if (!trustedHost(req.headers.host)) return false
  if (req.headers['sec-fetch-site'] === 'cross-site') return false
  const origin = req.headers.origin
  if (origin === undefined) return true
  try {
    return new URL(origin).host === req.headers.host
  } catch {
    return false
  }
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
const USAGE_ROUTE = '/api/dsh-toolkit/usage'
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

// ---------------------------------------------------------------------------
// Usage ledger — the spend figures of the composer bar.
//
// The projections already carry model, context and token totals; spend is the
// one figure the engine cannot supply because it keeps no price table. This
// mounts one `llm/stream` middleware: every conversation request is watched
// until its stream ends and its final `usage` chunk is appended to a local
// ledger as TOKENS ONLY. Prices stay out of the ledger on purpose — they are
// applied when the ledger is read, so updating a price re-prices history
// instead of forking it.
//
// A model without a list price is reported as unpriced tokens, never guessed.
// The ledger lives at ~/.dsh/dsh-toolkit/usage-ledger.jsonl.
// ---------------------------------------------------------------------------
const USAGE_LEDGER_VERSION = 1
const DAY_MS = 24 * 3600 * 1000

// DeepSeek list prices, CNY per million tokens, verified 2026-12 (peak hours are
// Beijing workdays 09:00-12:00 and 14:00-18:00; every other hour is off-peak).
// Keys are tried as `provider:model`, `provider:model-basename`, `model`,
// `model-basename`, so a gateway route such as `deepseek/deepseek-flash` still
// prices with the flash entry.
const USAGE_PRICES = {
  'deepseek-flash': {
    currency: 'CNY',
    peak: { hit: 0.04, miss: 2.0, out: 8.0 },
    offpeak: { hit: 0.02, miss: 1.0, out: 4.0 },
  },
  'deepseek-v4-flash': {
    currency: 'CNY',
    peak: { hit: 0.04, miss: 2.0, out: 8.0 },
    offpeak: { hit: 0.02, miss: 1.0, out: 4.0 },
  },
  'deepseek-v4-pro': {
    currency: 'CNY',
    peak: { hit: 0.30, miss: 9.0, out: 27.0 },
    offpeak: { hit: 0.15, miss: 4.5, out: 13.5 },
  },
}

let usageWriteChain = Promise.resolve()
let usageWriteError = null

function usageLedgerFile() {
  return join(dshHome(), 'dsh-toolkit', 'usage-ledger.jsonl')
}

function usageCount(value) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
}

function usageBasename(model) {
  const text = String(model || '')
  const cut = text.lastIndexOf('/')
  return cut === -1 ? text : text.slice(cut + 1)
}

// modlens registers `modlens-<upstream>` providers (and `deepseek-modlens` for
// the official route) that wrap the upstream model with a vision bridge. The
// billed model is the upstream one, so pricing looks the wrapper back up.
function usageUpstreamProvider(provider) {
  if (typeof provider !== 'string') return provider
  if (provider === 'deepseek-modlens') return 'deepseek-official'
  if (provider.startsWith('modlens-')) return provider.slice('modlens-'.length)
  return provider
}

function usageIsWrapper(provider) {
  return typeof provider === 'string' && (/^modlens-/.test(provider) || provider === 'deepseek-modlens')
}

function usagePriceFor(provider, model) {
  const upstream = usageUpstreamProvider(provider)
  const base = usageBasename(model)
  const candidates = [
    `${provider}:${model}`,
    `${provider}:${base}`,
    `${upstream}:${model}`,
    `${upstream}:${base}`,
    String(model || ''),
    base,
  ]
  for (const key of candidates) {
    if (key && Object.hasOwn(USAGE_PRICES, key)) return USAGE_PRICES[key]
  }
  return null
}

function usagePeakLeg(date) {
  const beijing = new Date(date.getTime() + 8 * 3600 * 1000)
  const day = beijing.getUTCDay()
  if (day === 0 || day === 6) return false
  const minutes = beijing.getUTCHours() * 60 + beijing.getUTCMinutes()
  return (minutes >= 9 * 60 && minutes < 12 * 60) || (minutes >= 14 * 60 && minutes < 18 * 60)
}

function usageCostOf(record) {
  const price = usagePriceFor(record.p, record.m)
  if (!price) return { cost: null, currency: 'CNY', unpricedTokens: record.i + record.r + record.w + record.o }
  const leg = usagePeakLeg(new Date(record.t)) ? price.peak : price.offpeak
  const cost = (record.r * leg.hit + (record.i + record.w) * leg.miss + record.o * leg.out) / 1e6
  return { cost, currency: price.currency, unpricedTokens: 0 }
}

function emptyUsageBucket() {
  return { requests: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0, cost: 0, unpricedTokens: 0 }
}

function addUsageToBucket(bucket, record) {
  bucket.requests += 1
  bucket.input += record.i
  bucket.cacheRead += record.r
  bucket.cacheWrite += record.w
  bucket.output += record.o
  const priced = usageCostOf(record)
  bucket.unpricedTokens += priced.unpricedTokens
  if (typeof priced.cost === 'number') bucket.cost += priced.cost
}

function aggregateUsage(records, filter) {
  const bucket = emptyUsageBucket()
  for (const record of records) {
    if (filter(record)) addUsageToBucket(bucket, record)
  }
  return bucket
}

async function readUsageRecords() {
  let text
  try {
    text = await readFile(usageLedgerFile(), 'utf8')
  } catch (error) {
    if (error && error.code === 'ENOENT') return []
    throw error
  }
  const records = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      const parsed = JSON.parse(line)
      const record = {
        t: Number(parsed.t),
        s: typeof parsed.s === 'string' ? parsed.s : '',
        p: typeof parsed.p === 'string' ? parsed.p : '',
        m: typeof parsed.m === 'string' ? parsed.m : '',
        i: usageCount(parsed.i),
        r: usageCount(parsed.r),
        w: usageCount(parsed.w),
        o: usageCount(parsed.o),
      }
      if (!Number.isFinite(record.t)) continue
      records.push(record)
    } catch {
      // A torn line (crash mid-append) must not make the whole ledger unreadable.
    }
  }
  records.sort((left, right) => left.t - right.t)
  return usageCollapseTwins(records)
}

// A wrapper hop and its upstream hop can both reach the ledger: builds before
// the `via` guard recorded each modlens call twice. Two rows for one billed
// call would double every total, so a wrapper row collapses onto the upstream
// row it mirrored; rows farther apart than the window stay separate requests.
const USAGE_TWIN_WINDOW_MS = 3000

function usageCollapseTwins(records) {
  const kept = []
  for (const record of records) {
    let twin = -1
    for (let index = kept.length - 1; index >= 0; index -= 1) {
      const prior = kept[index]
      if (record.t - prior.t > USAGE_TWIN_WINDOW_MS) break
      if (prior.s !== record.s || prior.m !== record.m) continue
      if (prior.i !== record.i || prior.r !== record.r || prior.w !== record.w || prior.o !== record.o) continue
      if (prior.p === record.p) continue
      if (usageUpstreamProvider(prior.p) !== usageUpstreamProvider(record.p)) continue
      if (!usageIsWrapper(prior.p) && !usageIsWrapper(record.p)) continue
      twin = index
      break
    }
    if (twin === -1) {
      kept.push(record)
      continue
    }
    // Keep the upstream identity on screen; the wrapper adds nothing here.
    if (usageIsWrapper(kept[twin].p) && !usageIsWrapper(record.p)) kept[twin] = record
  }
  return kept
}

function appendUsageRecord(record) {
  usageWriteChain = usageWriteChain
    .then(async () => {
      await mkdir(dirname(usageLedgerFile()), { recursive: true })
      await appendFile(usageLedgerFile(), `${JSON.stringify(record)}\n`, 'utf8')
      usageWriteError = null
    })
    .catch((error) => {
      usageWriteError = String((error && error.message) || error)
    })
  return usageWriteChain
}

/**
 * Watches one conversation request and records its final usage chunk.
 *
 * The usage chunk is snapshotted (never referenced) because later chunks may
 * reuse the same object; the last one wins, which matches the engine's own
 * accounting. Streams without a session (one-shot auxiliary calls) are skipped.
 */
function usageMiddleware(options, next) {
  const sessionId = options && options.sessionId
  if (!sessionId) return next()
  // A wrapper such as modlens re-enters `llm.stream` for its upstream route
  // with `via` naming the wrapper it forwarded for. The upstream hop below
  // already records the real billed call, so counting this hop too would
  // double every wrapped request.
  if (options && typeof options.via === 'string' && options.via) return next()
  return (async function* () {
    let latest = null
    try {
      for await (const chunk of next()) {
        if (chunk && chunk.type === 'usage' && chunk.usage) latest = { ...chunk.usage }
        yield chunk
      }
    } finally {
      if (latest) {
        void appendUsageRecord({
          v: USAGE_LEDGER_VERSION,
          t: Date.now(),
          s: String(sessionId),
          p: String(usageUpstreamProvider((options && options.provider) || '')),
          m: String((options && options.model) || ''),
          i: usageCount(latest.inputTokens),
          r: usageCount(latest.cacheReadTokens),
          w: usageCount(latest.cacheWriteTokens),
          o: usageCount(latest.outputTokens),
        })
      }
    }
  })()
}

function usageRoute(req, res, secure) {
  return (async () => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') return toolkitSend(res, 405, { error: 'method not allowed' })
      const { doc } = await loadCredentialsDocument()
      if (!authenticated(req, doc, secure)) return toolkitSend(res, 401, { error: 'unauthorized' })
      const url = new URL(req.url || '/', 'http://localhost')
      const sessionId = (url.searchParams.get('session') || '').slice(0, 200)
      const records = await readUsageRecords()
      const now = Date.now()
      const startOfToday = new Date(now)
      startOfToday.setHours(0, 0, 0, 0)
      const todayStart = startOfToday.getTime()
      const monthStart = now - 30 * DAY_MS
      toolkitSend(res, 200, {
        ok: true,
        currency: 'CNY',
        records: records.length,
        writeError: usageWriteError,
        session: aggregateUsage(records, (record) => sessionId !== '' && record.s === sessionId),
        today: aggregateUsage(records, (record) => record.t >= todayStart),
        month: aggregateUsage(records, (record) => record.t >= monthStart),
        total: aggregateUsage(records, () => true),
      })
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
      webCtx.webServer.register({ kind: 'exact', path: USAGE_ROUTE, handler: (req, res) => usageRoute(req, res, secure) }),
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
  // Live browser pages, one row per page that posted a presence beat. The page
  // is the approval answerer in this application, so an open page always owns
  // the notification; this registry exists only to stop the Windows toast from
  // duplicating what the page can already surface.
  const PRESENCE_TTL_MS = 45000
  const presence = new Map()
  /** Origin of the bound listener (`http://127.0.0.1:3080`), filled in once webServer is up. */
  let pageOrigin = ''
  const livePresence = () => {
    const now = Date.now()
    for (const [id, entry] of presence) if (now - entry.at > PRESENCE_TTL_MS) presence.delete(id)
    return [...presence.values()]
  }
  /**
   * Which channel owns a notification right now: `browser` when a page is open
   * on screen or can raise its own notification, `toast` when only the Windows
   * surface is left, `none` when neither exists.
   */
  const delivery = () => {
    const rows = livePresence()
    if (rows.some((row) => row.visibility === 'visible')) return 'browser'
    if (rows.some((row) => row.permission === 'granted')) return 'browser'
    return toast ? 'toast' : 'none'
  }
  const sendToast = (note) => {
    if (!toast) return
    void toast.send(note)
  }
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
            // The page handles this one whenever it is up: a visible tab shows
            // the approval card itself, and a background tab raises a browser
            // notification with its own allow/deny buttons.
            if (delivery() !== 'toast') return
            sendToast({
              title: `需要确认 · ${sessionTitle(session)}`,
              body: reason.length > 0 ? `${tool} · ${reason}` : tool,
              type: 'warning',
              // The host cannot answer an approval (the page is the only
              // answerer), so the button opens the application where the card
              // is waiting instead of pretending to decide it here.
              actions: pageOrigin ? [{ content: '打开处理', arguments: pageOrigin, style: 'success' }] : [],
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
          if (delivery() !== 'toast') return
          sendToast({
            title: kind === '' || kind === 'completed' ? '回复完成' : `回复中断（${kind}）`,
            body: sessionTitle(session),
            type: 'info',
            actions: pageOrigin ? [{ content: '打开会话', arguments: pageOrigin }] : [],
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
    pageOrigin = (() => {
      try {
        return String(inner.webServer.getOrigin() || '')
      } catch {
        return ''
      }
    })()
    inner.effect(() =>
      inner.webServer.register({
        kind: 'exact',
        path: NOTIFY_STATUS_ROUTE,
        handler: (req, res) => {
          if (req.method !== 'GET' && req.method !== 'HEAD') return toolkitSend(res, 405, { error: 'method not allowed' })
          toolkitSend(res, 200, {
            wsl,
            enabled: toast !== null,
            probe: toast ? toast.probe() : null,
            origin: pageOrigin,
            delivery: delivery(),
            presence: livePresence().map((row) => ({
              visibility: row.visibility,
              focused: row.focused === true,
              permission: row.permission,
              ageMs: Date.now() - row.at,
            })),
          })
        },
      }),
    )
    inner.effect(() =>
      inner.webServer.register({
        kind: 'exact',
        path: NOTIFY_PRESENCE_ROUTE,
        handler: (req, res) => {
          return (async () => {
            if (req.method !== 'POST') return toolkitSend(res, 405, { error: 'method not allowed' })
            if (!notifyTrustedRequest(req)) return toolkitSend(res, 403, { error: 'forbidden' })
            const declared = Number(req.headers['content-length'])
            if (Number.isFinite(declared) && declared > 4096) return toolkitSend(res, 413, { error: 'payload too large' })
            let body = {}
            try {
              body = await readRequestJson(req)
            } catch {
              return toolkitSend(res, 400, { error: 'invalid json' })
            }
            const clientId = typeof body.clientId === 'string' ? body.clientId.slice(0, 64) : ''
            if (clientId.length === 0) return toolkitSend(res, 400, { error: 'clientId required' })
            const visibility = body.visibility === 'visible' || body.visibility === 'closed' ? body.visibility : 'hidden'
            const permission = body.permission === 'granted' || body.permission === 'denied' ? body.permission : 'default'
            if (visibility === 'closed') presence.delete(clientId)
            else
              presence.set(clientId, {
                at: Date.now(),
                visibility,
                focused: body.focused === true,
                permission,
              })
            // Answering the beat with the decision the host itself just took
            // keeps the page and the toast from disagreeing about who owns it.
            toolkitSend(res, 200, { ok: true, delivery: delivery(), origin: pageOrigin })
          })()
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
          void toast
            .send({
              title: 'DSH 通知测试',
              body: '这条通知带审批按钮：点「打开处理」回到页面',
              type: 'info',
              // Demonstrates the approval affordance a real approval toast
              // carries; the button only opens the app, it never decides.
              actions: pageOrigin ? [{ content: '打开处理', arguments: pageOrigin, style: 'success' }] : [],
            })
            .then(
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

  // Usage ledger: only conversation requests carry a session id, and only they
  // are billed to a session. Registered synchronously so the first turn after a
  // reload is already recorded.
  ctx.effect(() => {
    const off = ctx.on('llm/stream', usageMiddleware)
    return () => {
      if (typeof off === 'function') off()
    }
  }, 'dsh-toolkit: usage ledger')
  ctx.inject(['webServer'], (inner) => {
    applyToolkitRoutes(inner, inner.webServer?.protocol === 'https:')
  })
}
