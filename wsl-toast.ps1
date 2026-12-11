# dsh-toolkit -- Windows toast runner for the WSL side of the bridge.
#
# Invoked by lib/wsl-toast.js (and by lib/wsl-dbus-bridge.py) through
# powershell.exe interop. The payload arrives on stdin as base64(UTF-8 JSON),
# because a command line cannot carry Chinese text reliably: PowerShell 5.1
# decodes its arguments with the OEM code page, so passing the title as an
# argument turns it into mojibake. Base64 is ASCII, and the JSON itself is
# decoded here with an explicit UTF-8 reader.
#
# Payload: { title, body, appId, appName, scenario, icon }
# Result (stdout, one line): { "ok": true } or { "ok": false, "error": "..." }
#
# The AppUserModelId identity is registered on first use and then reused. That
# is what makes the toast show the product name instead of "Windows PowerShell"
# and what lets the banner survive in the notification center.

$ErrorActionPreference = 'Stop'

function Fail([string]$message) {
    $payload = @{ ok = $false; error = $message } | ConvertTo-Json -Compress
    [Console]::Out.Write($payload)
    exit 0
}

try {
    $encoded = [Console]::In.ReadToEnd()
    if ([string]::IsNullOrWhiteSpace($encoded)) { Fail 'empty-payload' }
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    $json = $utf8.GetString([Convert]::FromBase64String($encoded.Trim()))
    $spec = $json | ConvertFrom-Json
} catch {
    Fail ("bad-payload: " + $_.Exception.Message)
}

$appId = 'dsh-toolkit'
if ($spec.appId -and ([string]$spec.appId).Trim().Length -gt 0) { $appId = [string]$spec.appId }
$appName = 'DSH'
if ($spec.appName -and ([string]$spec.appName).Trim().Length -gt 0) { $appName = [string]$spec.appName }

try {
    # Identity first: Windows drops the toast silently when the AUMID has no
    # registered display name for an unpackaged app.
    $key = "HKCU:\Software\Classes\AppUserModelId\$appId"
    if (-not (Test-Path $key)) {
        New-Item -Path $key -Force | Out-Null
        New-ItemProperty -Path $key -Name DisplayName -Value $appName -PropertyType String -Force | Out-Null
    }

    [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
    [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null

    $title = [System.Security.SecurityElement]::Escape([string]$spec.title)
    $body = [System.Security.SecurityElement]::Escape([string]$spec.body)
    $scenario = 'default'
    if ($spec.scenario -and ([string]$spec.scenario).Trim().Length -gt 0) { $scenario = [string]$spec.scenario }

    $image = ''
    if ($spec.icon -and ([string]$spec.icon).Trim().Length -gt 0) {
        $src = [System.Security.SecurityElement]::Escape([string]$spec.icon)
        $image = "<image placement=`"appLogoOverride`" hint-crop=`"none`" src=`"$src`" />"
    }

    # Buttons. Only the protocol activation type is offered here: the click is
    # handed to the shell, which starts the registered dsh-notify-approve handler
    # (lib/windows/wsl-approve.ps1). The URI is built by lib/wsl-approval.js and
    # already carries the one-shot token and the loopback port.
    $actions = ''
    foreach ($action in $spec.actions) {
        if (-not $action) { continue }
        $label = [System.Security.SecurityElement]::Escape([string]$action.content)
        $target = [System.Security.SecurityElement]::Escape([string]$action.arguments)
        if ($label.Length -eq 0 -or $target.Length -eq 0) { continue }
        $style = ''
        if ($action.style -eq 'success') { $style = ' hint-buttonStyle="Success"' }
        elseif ($action.style -eq 'critical') { $style = ' hint-buttonStyle="Critical"' }
        $actions += "<action content=`"$label`" arguments=`"$target`" activationType=`"protocol`"$style />"
    }

    # hint-buttonStyle (Success / Critical) only applies when the toast element
    # opts in with useButtonStyle="true".
    # A button toast needs to stay on screen long enough to be clicked: `long`
    # is the WinRT maximum (~25 s, still subject to the user's banner setting).
    $buttonStyle = ''
    $actionsXml = ''
    if ($actions.Length -gt 0) {
        $buttonStyle = ' useButtonStyle="true" duration="long"'
        # WinRT requires every <action> to sit inside an <actions> container;
        # a bare action under <toast> makes the payload invalid and the
        # notification is dropped silently by the platform.
        $actionsXml = "<actions>$actions</actions>"
    }

    $xmlText = "<toast scenario=`"$scenario`"$buttonStyle><visual><binding template=`"ToastGeneric`"><text>$title</text><text>$body</text>$image</binding></visual>$actionsXml<audio src=`"ms-winsoundevent:Notification.Default`" /></toast>"

    $xml = New-Object Windows.Data.Xml.Dom.XmlDocument
    $xml.LoadXml($xmlText)
    $toast = New-Object Windows.UI.Notifications.ToastNotification $xml
    [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast)

    [Console]::Out.Write((@{ ok = $true } | ConvertTo-Json -Compress))
} catch {
    Fail ("toast-failed: " + $_.Exception.Message)
}
