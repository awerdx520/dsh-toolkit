/**
 * dsh-toolkit — WSL host toast delivery.
 *
 * A DSH host that runs inside WSL has no native notification surface of its
 * own: the Windows desktop shell is on the other side of the 9P boundary, and
 * the plugin's Windows channel (lib/win-toast.js) only exists when the host
 * process is the Windows Electron binary.
 *
 * This module closes that gap for the one thing the host still knows how to do
 * from Linux: spawn a process. Two transports are available.
 *
 *   - `notify-send` speaks to the session bus. It only works when some process
 *     owns `org.freedesktop.Notifications`; a stock WSL distribution has none.
 *     That is what `lib/wsl-dbus-bridge.py` is for: a small daemon that claims
 *     the name and forwards every notification to a WinRT toast, so the plain
 *     `notify-send` an ordinary Linux user would reach for starts working --
 *     for this plugin and for every other program on the distribution.
 *   - `powershell.exe` interop calls WinRT directly. It needs no notification
 *     daemon, only WSL interop, which is why it is the fallback.
 *
 * `transport: auto` prefers notify-send (starting the bundled daemon when the
 * bus name is free) and falls back to PowerShell, so a distribution that
 * already runs dunst or notification-daemon keeps its own server and still
 * gets the alerts somewhere visible.
 *
 * Delivery decisions are made in lib/host-fallback.js, which owns the "page is
 * open" lease; this module only turns one already-decided note into one toast.
 */

import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TOAST_SCRIPT = path.join(HERE, "wsl-toast.ps1");
const DAEMON_SCRIPT = path.join(HERE, "wsl-dbus-bridge.py");

/** Longest title/body accepted by the toast runner; the rest is clipped. */
const TITLE_LIMIT = 160;
const BODY_LIMIT = 400;

/** Bus name every freedesktop notification server claims. */
const NOTIFICATION_NAME = "org.freedesktop.Notifications";

/** Re-check the bus owner at most this often while nothing is delivering. */
const OWNER_TTL_MS = 20000;

/**
 * True when this Linux process runs under the Windows Subsystem for Linux.
 *
 * `process.platform` alone cannot tell: a plain Arch box looks identical. The
 * kernel release string carries the `microsoft` tag on both WSL1 and WSL2, and
 * the interop variables (`WSL_DISTRO_NAME`, `WSL_INTEROP`) are set by a login
 * shell before the host ever starts. Any one of the three is enough; the
 * kernelstring is the one that survives a `su` and an empty environment.
 * @returns whether the host is running inside WSL.
 */
export function detectWsl() {
  if (process.platform !== "linux") return false;
  if (process.env.WSL_DISTRO_NAME || process.env.WSL_INTEROP) return true;
  const read = (file) => {
    try {
      return readFileSync(file, "utf8").toLowerCase();
    } catch {
      return "";
    }
  };
  return read("/proc/sys/kernel/osrelease").includes("microsoft") || read("/proc/version").includes("microsoft");
}

/** Whether this host *is* WSL, resolved once: the kernel does not change. */
export const IS_WSL = detectWsl();

/** Defaults for the `wslToast` configuration section. */
export const WSL_TOAST_DEFAULTS = {
  // `auto` = on exactly when the host runs inside WSL.
  enabled: "auto",
  // `auto` = notify-send when the bus has a server (starting the bundled one if
  // allowed), PowerShell otherwise. The explicit values pin one transport and
  // still fall back on failure, because a toast that never arrives is worse
  // than a toast from the other transport.
  transport: "auto",
  // Start lib/wsl-dbus-bridge.py when no process owns the notification name.
  // It is what makes `notify-send` work outside this plugin as well.
  daemon: true,
  appId: "dsh-toolkit",
  appName: "DSH",
  // PowerShell interop is a process start plus a .NET load; 15 s covers a cold
  // start on a loaded machine without masking a hang.
  timeoutMs: 15000,
  // How long the Windows banner stays up before it collapses to the center.
  expireMs: 8000,
};

/**
 * Read the `wslToast` section.
 *
 * Every key is normalized here and not just in the loader, because a profile
 * patch replaces the whole `config` object: the section arrives half-written
 * more often than not.
 * @param value - the raw `wslToast` section.
 * @returns the resolved section; `enabled` is already folded onto the platform.
 */
export function normalizeWslToast(value) {
  const source = value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
  const wanted = source.enabled === false ? false : source.enabled === true ? true : IS_WSL;
  const transport = source.transport === "notify-send" || source.transport === "powershell" ? source.transport : "auto";
  return {
    enabled: wanted && IS_WSL,
    transport,
    daemon: source.daemon !== false,
    appId: text(source.appId, WSL_TOAST_DEFAULTS.appId),
    appName: text(source.appName, WSL_TOAST_DEFAULTS.appName),
    timeoutMs: count(source.timeoutMs, WSL_TOAST_DEFAULTS.timeoutMs),
    expireMs: count(source.expireMs, WSL_TOAST_DEFAULTS.expireMs),
  };
}

/**
 * @param value - any config value.
 * @param fallback - value when it is not a non-empty string.
 * @returns the trimmed string.
 */
function text(value, fallback) {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : fallback;
}

/**
 * @param value - any config value.
 * @param fallback - value when it is not a finite, non-negative number.
 * @returns the number.
 */
function count(value, fallback) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

/**
 * @param value - text to shorten.
 * @param limit - maximum length.
 * @returns the text, clipped with an ellipsis when it was longer.
 */
function clip(value, limit) {
  const string = typeof value === "string" ? value : String(value ?? "");
  if (string.length <= limit) return string;
  return `${string.slice(0, Math.max(0, limit - 1))}…`;
}

/**
 * Spawn one process and collect its output, never throwing.
 * @param command - executable.
 * @param args - argument list.
 * @param options - `{ input, timeout }`; `input` is written to stdin.
 * @returns `{ code, out, err, timedOut }`; `code` is `null` when the process
 *   could not be started at all.
 */
export function run(command, args, options = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"] });
    } catch (error) {
      resolve({ code: null, out: "", err: String(error?.message ?? error), timedOut: false });
      return;
    }
    let out = "";
    let err = "";
    let settled = false;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill("SIGKILL");
      } catch {}
    }, options.timeout ?? 10000);
    const finish = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, out, err, timedOut });
    };
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk) => {
      out += chunk;
    });
    child.stderr?.on("data", (chunk) => {
      err += chunk;
    });
    child.on("error", (error) => {
      err += String(error?.message ?? error);
      finish(null);
    });
    child.on("close", (code) => finish(code));
    if (options.input !== undefined) {
      try {
        child.stdin?.end(options.input);
      } catch {}
    } else {
      try {
        child.stdin?.end();
      } catch {}
    }
  });
}

/**
 * The Windows path of a file inside the distribution.
 *
 * `wslpath` is the authority: it knows the configured distribution name and
 * whether the mount is the legacy `wsl$` or the current `wsl.localhost`. The
 * hand-built UNC path is only the fallback, for a stripped environment where
 * the tool is missing.
 * @param target - an absolute path in the distribution.
 * @returns the path Windows can open, or `null` when neither method worked.
 */
function windowsPathOf(target) {
  const viaWslpath = spawnSync("wslpath", ["-w", target], { encoding: "utf8", timeout: 5000 });
  if (viaWslpath.status === 0) {
    const value = String(viaWslpath.stdout ?? "").trim();
    if (value.length > 0) return value;
  }
  const distro = process.env.WSL_DISTRO_NAME;
  if (!distro) return null;
  const rest = target.replace(/^\/+/, "").split("/").join("\\");
  return `\\\\wsl.localhost\\${distro}\\${rest}`;
}

/**
 * Locate the Windows PowerShell executable through the interop mount.
 *
 * The interop `PATH` frequently loses `/mnt/c/Windows/System32/...` when the
 * host is started by a service or by `su`, so the well-known location is tried
 * before the bare name.
 * @returns the executable path, or `null` when neither exists.
 */
export function resolvePowershell() {
  const candidates = [
    process.env.DSH_WSL_POWERSHELL,
    process.env.POWERSHELL_PATH,
    "/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe",
    "/mnt/c/Program Files/PowerShell/7/pwsh.exe",
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.length > 0 && existsSync(candidate)) return candidate;
  }
  const which = spawnSync("which", ["powershell.exe"], { encoding: "utf8", timeout: 5000 });
  if (which.status === 0) {
    const value = String(which.stdout ?? "").trim();
    if (value.length > 0) return value;
  }
  return null;
}

/**
 * @returns the local Python 3 interpreter used for the bundled daemon.
 */
function resolvePython() {
  const candidates = [process.env.DSH_WSL_PYTHON, "/usr/bin/python3", "/usr/bin/python3.14", "/usr/bin/python3.13", "python3"];
  for (const candidate of candidates) {
    if (typeof candidate !== "string" || candidate.length === 0) continue;
    const probe = spawnSync(candidate, ["-c", "import sys;print(sys.version_info[0])"], { encoding: "utf8", timeout: 5000 });
    if (probe.status === 0 && String(probe.stdout ?? "").trim() === "3") return candidate;
  }
  return null;
}

/**
 * Ask the session bus whether anything owns the notification name.
 *
 * `dbus-send` ships with the `dbus` package that every desktop distribution
 * already installs, so this avoids adding a native D-Bus binding to a plugin
 * that must load in a plain Node process.
 * @returns `true`/`false` when the bus answered, `null` when the probe itself
 *   could not run (no bus, no dbus-send).
 */
function notificationOwner() {
  const probe = spawnSync(
    "dbus-send",
    ["--session", "--print-reply", "--dest=org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus.NameHasOwner", `string:${NOTIFICATION_NAME}`],
    { encoding: "utf8", timeout: 5000 },
  );
  if (probe.status !== 0) return null;
  return /boolean\s+true/.test(String(probe.stdout ?? ""));
}

/**
 * Build the single delivery object the host fallback calls.
 *
 * The returned `send` is serialized: a burst of events (an approval and a turn
 * end from two sessions) must not race two PowerShell cold starts against each
 * other, and the ordering of the banners is the ordering of the events.
 * @param options - `{ config, logger }`, with a section already normalized by
 *   {@link normalizeWslToast}.
 * @returns `{ send, probe, dispose }`.
 */
export function createWslToast(options) {
  // Normalize here as well: a caller that builds the channel directly (a test,
  // or a future code path that skips `normalizeConfig`) must still get the
  // defaults, otherwise `--expire-time undefined` breaks notify-send.
  const config = normalizeWslToast(options.config);
  const logger = options.logger;

  const powershell = resolvePowershell();
  const scriptWindowsPath = powershell === null ? null : windowsPathOf(TOAST_SCRIPT);
  const python = config.daemon ? resolvePython() : null;

  let disposed = false;
  let daemonChild = null;
  let daemonAttempted = false;
  let notifyBrokenUntil = 0;
  let owner = null;
  let ownerCheckedAt = 0;
  let transportInUse = null;
  let lastDelivery = null;
  let chain = Promise.resolve();

  /**
   * @param force - ignore the cache.
   * @returns whether the session bus has a notification server.
   */
  const hasServer = (force = false) => {
    const now = Date.now();
    if (!force && owner !== null && now - ownerCheckedAt < OWNER_TTL_MS) return owner;
    const answer = notificationOwner();
    owner = answer === null ? false : answer;
    ownerCheckedAt = now;
    return owner;
  };

  /**
   * Start the bundled D-Bus bridge once and wait for it to own the name.
   * @returns whether notify-send can be expected to work now.
   */
  const ensureDaemon = async () => {
    if (hasServer(true)) return true;
    if (!config.daemon || daemonAttempted) return hasServer(true);
    daemonAttempted = true;
    if (python === null) {
      logger?.warn?.("dsh-toolkit: no python3 found, the bundled WSL notification daemon cannot start; using PowerShell toasts");
      return false;
    }
    try {
      daemonChild = spawn(python, [DAEMON_SCRIPT], { stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      logger?.warn?.(`dsh-toolkit: WSL notification daemon failed to start: ${error?.message ?? String(error)}`);
      return false;
    }
    daemonChild.stderr?.setEncoding("utf8");
    daemonChild.stderr?.on("data", (chunk) => {
      const line = String(chunk).trim();
      if (line.length > 0) logger?.info?.(`dsh-toolkit: wsl daemon: ${line}`);
    });
    daemonChild.on("error", (error) => {
      logger?.warn?.(`dsh-toolkit: WSL notification daemon error: ${error?.message ?? String(error)}`);
    });
    daemonChild.on("exit", (code, signal) => {
      daemonChild = null;
      if (!disposed && code !== 0) {
        logger?.warn?.(`dsh-toolkit: WSL notification daemon exited (code ${code}, signal ${signal ?? "none"})`);
      }
    });

    const deadline = Date.now() + 6000;
    while (Date.now() < deadline && !disposed) {
      if (hasServer(true)) {
        logger?.info?.("dsh-toolkit: WSL notification daemon owns org.freedesktop.Notifications; notify-send now reaches the Windows desktop");
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    logger?.warn?.("dsh-toolkit: WSL notification daemon did not claim the bus name; falling back to PowerShell toasts");
    return false;
  };

  /**
   * @param payload - the toast fields.
   * @returns the delivery result in the shape host-fallback records.
   */
  const viaNotifySend = async (payload) => {
    if (Date.now() < notifyBrokenUntil) {
      return { ok: false, status: 0, text: "notify-send disabled after a recent failure", reason: "notify-send-unavailable" };
    }
    const urgency = payload.scenario === "reminder" ? "normal" : "low";
    const result = await run(
      "notify-send",
      ["--app-name", config.appName, "--urgency", urgency, "--expire-time", String(config.expireMs), payload.title, payload.body],
      { timeout: 8000 },
    );
    if (result.code === 0) return { ok: true, status: 200, text: "notify-send", reason: null };
    notifyBrokenUntil = Date.now() + 60000;
    return {
      ok: false,
      status: 0,
      text: (result.err || result.out || (result.timedOut ? "notify-send timed out" : `notify-send exited ${result.code}`)).trim(),
      reason: "notify-send-failed",
    };
  };

  /**
   * @param payload - the toast fields.
   * @returns the delivery result in the shape host-fallback records.
   */
  const viaPowerShell = async (payload) => {
    if (powershell === null || scriptWindowsPath === null) {
      return { ok: false, status: 0, text: "powershell.exe interop not available", reason: "no-powershell" };
    }
    const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64");
    const result = await run(
      powershell,
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptWindowsPath],
      { input: encoded, timeout: config.timeoutMs },
    );
    const text = result.out.trim();
    if (text.length > 0) {
      try {
        const parsed = JSON.parse(text.slice(text.lastIndexOf("\n") + 1));
        if (parsed?.ok === true) return { ok: true, status: 200, text: "powershell-toast", reason: null };
        return { ok: false, status: 0, text: String(parsed?.error ?? "toast runner failed"), reason: "toast-failed" };
      } catch {}
    }
    const error = (result.err || (result.timedOut ? "powershell timed out" : `powershell exited ${result.code}`))
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .slice(-2)
      .join(" | ");
    return { ok: false, status: 0, text: error || "toast runner produced no result", reason: "toast-failed" };
  };

  /**
   * Turn one note into one toast, choosing and falling back between transports.
   * @param note - `{ title, body, type }` from host-fallback.
   * @returns the delivery result.
   */
  const deliver = async (note) => {
    const payload = {
      appId: config.appId,
      appName: config.appName,
      title: clip(note?.title, TITLE_LIMIT),
      body: clip(note?.body, BODY_LIMIT),
      scenario: note?.type === "warning" ? "reminder" : "default",
    };
    // Buttons are a WinRT-only feature: the bundled D-Bus daemon advertises no
    // `actions` capability and cannot forward a protocol click, so a note that
    // carries them pins the PowerShell transport instead of racing notify-send.
    const actions = Array.isArray(note?.actions) ? note.actions : [];
    if (actions.length > 0) payload.actions = actions;

    let result;
    let chosen = config.transport;
    if (chosen === "auto") chosen = (await ensureDaemon()) ? "notify-send" : "powershell";
    if (payload.actions !== undefined) chosen = "powershell";

    if (chosen === "notify-send") {
      result = await viaNotifySend(payload);
      if (!result.ok && config.transport === "auto") {
        logger?.info?.(`dsh-toolkit: notify-send did not deliver (${result.text}); using a WinRT toast instead`);
        const fallback = await viaPowerShell(payload);
        if (fallback.ok) {
          result = fallback;
          transportInUse = "powershell";
        }
      } else if (result.ok) {
        transportInUse = "notify-send";
      }
    } else {
      result = await viaPowerShell(payload);
      if (result.ok) transportInUse = "powershell";
    }

    lastDelivery = {
      at: new Date().toISOString(),
      ok: result.ok === true,
      transport: result.ok ? transportInUse : null,
      reason: result.reason ?? null,
      text: result.text ?? null,
    };
    if (!result.ok) logger?.warn?.(`dsh-toolkit: WSL toast failed (${result.reason}): ${result.text}`);
    return result;
  };

  const send = (note) => {
    const next = chain.then(() => (disposed ? { ok: false, status: 0, text: "disposed", reason: "disposed" } : deliver(note)));
    chain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };

  /** Read-only snapshot for the host-fallback health probe. */
  const probe = () => ({
    wsl: IS_WSL,
    enabled: config.enabled,
    transport: config.transport,
    transportInUse,
    notifyServer: owner,
    powershell,
    python,
    daemonRunning: daemonChild !== null,
    lastDelivery,
  });

  const dispose = () => {
    disposed = true;
    if (daemonChild !== null) {
      try {
        daemonChild.kill("SIGTERM");
      } catch {}
      daemonChild = null;
    }
  };

  // Warm the bus-owner answer in the background so the first real alert does
  // not pay for a probe before it can toast. Never start the daemon here: that
  // would take the notification name even in a profile where no alert is ever
  // wanted.
  void Promise.resolve().then(() => {
    try {
      if (config.transport !== "powershell") hasServer(true);
    } catch {}
  });

  return { send, probe, dispose };
}
