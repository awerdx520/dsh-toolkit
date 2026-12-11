#!/usr/bin/env python3
"""dsh-toolkit -- org.freedesktop.Notifications bridge for WSL.

A stock WSL distribution ships `notify-send` but no notification server, so the
call fails with `ServiceUnknown: The name is not activatable`. This daemon
claims that name on the session bus and forwards every notification to a WinRT
toast through `powershell.exe`, which is what makes `notify-send` -- from this
plugin, from a build script, from anything -- reach the Windows desktop.

Started and stopped by lib/wsl-toast.js; also usable standalone:

    python3 lib/wsl-dbus-bridge.py          # foreground, Ctrl-C to stop

It exits with code 3 when another process already owns the name, so starting it
next to a real server (dunst, notification-daemon) is harmless.

The dependency is the vendored `jeepney` package in lib/vendor: pure Python, no
compiled extension, which keeps this working on a distribution where pip is not
wired to a system interpreter.
"""

import base64
import json
import os
import queue
import shutil
import signal
import subprocess
import sys
import threading

HERE = os.path.dirname(os.path.abspath(__file__))
VENDOR = os.path.join(HERE, "vendor")
if VENDOR not in sys.path:
    sys.path.insert(0, VENDOR)

try:
    from jeepney import DBusAddress, HeaderFields, MessageType, new_error, new_method_return, new_signal
    from jeepney.bus_messages import message_bus
    from jeepney.io.blocking import open_dbus_connection
except Exception as error:  # pragma: no cover - reported to the node side
    print("cannot import jeepney from %s: %s" % (VENDOR, error), file=sys.stderr, flush=True)
    sys.exit(2)

BUS_NAME = "org.freedesktop.Notifications"
OBJECT_PATH = "/org/freedesktop/Notifications"
SERVER_NAME = "DSH WSL Bridge"
SERVER_VENDOR = "dsh-toolkit"
SERVER_VERSION = "1.0"
SPEC_VERSION = "1.2"

# A toast runner call is a PowerShell cold start; 20 s is generous and only
# exists so one wedged process cannot stall the queue forever.
TOAST_TIMEOUT = 20

# Notification ids are ours to mint; the spec only asks that they be unique per
# replace group and non-zero.
_next_id = [0]
_id_lock = threading.Lock()

# The blocking connection is written from the main loop and from expiry timers,
# each message a single sendall() under this lock.
_send_lock = threading.Lock()


def mint_id():
    with _id_lock:
        _next_id[0] = (_next_id[0] + 1) % 0xFFFFFFFF
        if _next_id[0] == 0:
            _next_id[0] = 1
        return _next_id[0]


def powershell_path():
    """Locate the Windows PowerShell executable through the interop mount."""
    candidates = [
        os.environ.get("DSH_WSL_POWERSHELL"),
        "/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe",
    ]
    for candidate in candidates:
        if candidate and os.path.exists(candidate):
            return candidate
    return shutil.which("powershell.exe")


def script_windows_path():
    """Give Windows a path it can open for the toast runner."""
    script = os.path.join(HERE, "wsl-toast.ps1")
    try:
        done = subprocess.run(["wslpath", "-w", script], capture_output=True, text=True, timeout=5)
        if done.returncode == 0 and done.stdout.strip():
            return done.stdout.strip()
    except Exception:
        pass
    distro = os.environ.get("WSL_DISTRO_NAME")
    if distro:
        rest = script.lstrip("/").replace("/", "\\")
        return "\\\\wsl.localhost\\%s\\%s" % (distro, rest)
    return None


POWERSHELL = powershell_path()
TOAST_SCRIPT = script_windows_path()

# Run the PowerShell start off the D-Bus loop: a burst of notifications must not
# serialize into one long stall for every client calling Notify().
_jobs = queue.Queue()


def _worker():
    while True:
        job = _jobs.get()
        if job is None:
            return
        spec, nid = job
        try:
            show_toast(spec, nid)
        except Exception as error:  # keep the worker alive
            print("toast job failed: %s" % error, file=sys.stderr, flush=True)
        finally:
            _jobs.task_done()


def show_toast(spec, nid):
    if not POWERSHELL or not TOAST_SCRIPT:
        print("no powershell.exe interop; dropping notification %d" % nid, file=sys.stderr, flush=True)
        return
    payload = base64.b64encode(json.dumps(spec, ensure_ascii=False).encode("utf-8")).decode("ascii")
    try:
        done = subprocess.run(
            [POWERSHELL, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", TOAST_SCRIPT],
            input=payload,
            capture_output=True,
            text=True,
            timeout=TOAST_TIMEOUT,
        )
    except Exception as error:
        print("powershell toast failed: %s" % error, file=sys.stderr, flush=True)
        return
    lines = [line for line in (done.stdout or "").strip().splitlines() if line.strip()]
    if not lines:
        print("powershell toast produced no result: %s" % (done.stderr or "").strip(), file=sys.stderr, flush=True)
        return
    try:
        result = json.loads(lines[-1])
    except ValueError:
        print("powershell toast returned non-JSON: %s" % lines[-1], file=sys.stderr, flush=True)
        return
    if not result.get("ok"):
        print("powershell toast failed: %s" % result.get("error"), file=sys.stderr, flush=True)


def as_text(value):
    if isinstance(value, bytes):
        return value.decode("utf-8", "replace")
    return "" if value is None else str(value)


def notify(spec):
    """Queue one toast and return the id handed back to the caller."""
    nid = mint_id()
    _jobs.put((spec, nid))
    return nid


def main():
    if not POWERSHELL:
        print("powershell.exe not found through WSL interop; cannot toast", file=sys.stderr, flush=True)
        return 5

    conn = open_dbus_connection(bus="SESSION")
    answer = conn.send_and_get_reply(message_bus.RequestName(BUS_NAME, 4), timeout=5)
    code = answer.body[0] if answer.body else 4
    # 1 = primary owner, 4 = already owner. Anything else means a real server
    # (dunst, notification-daemon, gnome-shell) is in charge and this process
    # must not fight it.
    if code not in (1, 4):
        print("another process already owns %s" % BUS_NAME, file=sys.stderr, flush=True)
        return 3

    target = DBusAddress(OBJECT_PATH, bus_name=BUS_NAME, interface=BUS_NAME)
    worker = threading.Thread(target=_worker, daemon=True)
    worker.start()
    print("owning %s; forwarding to Windows toasts" % BUS_NAME, file=sys.stderr, flush=True)

    def on_term(_signum, _frame):
        _jobs.put(None)
        try:
            conn.close()
        except Exception:
            pass
        sys.exit(0)

    signal.signal(signal.SIGTERM, on_term)
    signal.signal(signal.SIGINT, on_term)

    def send_signal(nid, reason):
        try:
            with _send_lock:
                conn.send(new_signal(target, "NotificationClosed", "uu", (nid, reason)))
        except Exception:
            pass

    while True:
        message = conn.receive()
        if message is None:
            break
        if message.header.message_type != MessageType.method_call:
            continue
        fields = message.header.fields
        member = as_text(fields.get(HeaderFields.member))

        if member == "GetCapabilities":
            conn.send(new_method_return(message, "as", (["body", "body-markup", "icon-static", "persistence"],)))
        elif member == "GetServerInformation":
            conn.send(new_method_return(message, "ssss", (SERVER_NAME, SERVER_VENDOR, SERVER_VERSION, SPEC_VERSION)))
        elif member == "CloseNotification":
            conn.send(new_method_return(message))
        elif member == "Notify":
            body = message.body + (None,) * (8 - len(message.body))
            app_name, _replaces, _icon, summary, text, _actions, _hints, expire_timeout = body[:8]
            title = as_text(summary) or as_text(app_name) or "Notification"
            content = as_text(text)
            # An expired timeout collapses the banner; `-1` is "server decides"
            # and `0` is "until the user dismisses it", which a banner is not.
            timeout = 8000
            if isinstance(expire_timeout, int) and expire_timeout > 0:
                timeout = max(3000, expire_timeout)
            nid = notify({"title": title, "body": content, "scenario": "default", "appId": "dsh-toolkit", "appName": "DSH"})
            conn.send(new_method_return(message, "u", (nid,)))
            # Tell clients that wait on the notification (notify-send --wait,
            # most shells' notification libraries) when it went away. Reason 1
            # is "expired": this bridge never learns that the banner was
            # dismissed, and inventing a dismissal would be a lie.
            threading.Timer(max(3.0, timeout / 1000.0), send_signal, args=(nid, 1)).start()
        else:
            conn.send(new_error(message, "org.freedesktop.DBus.Error.UnknownMethod", "no such method %s" % member))


if __name__ == "__main__":
    sys.exit(main())
