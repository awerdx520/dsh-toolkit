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
import { spawn } from 'node:child_process'
import Schema from '@deepseek-ai/schemastery'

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
}
