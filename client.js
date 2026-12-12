/**
 * dsh-toolkit — client half.
 *
 * Bundle format: this file is already built for the DSH client module system —
 * it registers its factory through `window.__ModuleLoader__.load` and requires
 * only the platform `react` module, so it has no build step and no package
 * dependencies.
 *
 * Feature pack shape: every capability of this plugin is an entry in FEATURES.
 * A feature is a set of slot contributions that is mounted only while the
 * feature is enabled, and every feature is switched on or off from this
 * plugin's own settings page (Settings → 功能合集). The switch state lives in
 * `localStorage` because a client plugin cannot read the host-side plugin
 * Config; it is per browser profile.
 */
window.__ModuleLoader__.load({
  id: 'dsh-toolkit',
  factory: (require) => {
    const React = require('react')
    const { useCallback, useEffect, useMemo, useRef, useState } = React
    const h = React.createElement

    const NS = 'dsh-toolkit'
    const STORAGE_KEY = 'dsh-toolkit.features.v1'

    // -----------------------------------------------------------------
    // Design tokens — the aliases the shipped surfaces use, so this pack
    // follows the active theme instead of hard-coding colours.
    // -----------------------------------------------------------------
    const T = {
      text: 'var(--dsw-alias-label-primary)',
      secondary: 'var(--dsw-alias-label-secondary)',
      tertiary: 'var(--dsw-alias-label-tertiary)',
      caption: 'var(--dsw-alias-label-caption)',
      border: 'var(--dsw-alias-border-l1)',
      borderStrong: 'var(--dsw-alias-border-l2)',
      surface: 'var(--dsw-alias-bg-overlay)',
      base: 'var(--dsw-alias-bg-base)',
      hover: 'var(--dsw-alias-interactive-bg-hover)',
      fill: 'var(--dsw-alias-fill-l1)',
      warn: 'var(--dsw-alias-state-warn-primary)',
      warnLabel: 'var(--dsw-alias-state-warn-label)',
      business: 'var(--dsw-alias-state-business-primary)',
      success: 'var(--dsw-alias-state-success-primary)',
      idle: 'var(--dsw-alias-state-idle-primary)',
      elevation: 'var(--dsw-elevation-prominent)',
      blur: 'var(--dsw-menu-backdrop-filter)',
      radiusSm: 'var(--dsw-radius-sm)',
      radiusMd: 'var(--dsw-radius-md)',
      radiusLg: 'var(--dsw-radius-lg)',
      font: 'var(--dsw-font-family)',
      fontCode: 'var(--ds-font-family-code)',
    }
    const FONT_SMALL = 'max(12px, calc(var(--dsh-content-font-size, 14px) - 2px))'

    // -----------------------------------------------------------------
    // Feature registry. Adding a capability = adding an entry here plus its
    // contributions in `apply`. `defaultEnabled` applies until the user
    // toggles the feature for the first time.
    // -----------------------------------------------------------------
    const FEATURES = [
      {
        id: 'active-sessions',
        labelKey: 'feature.active-sessions.label',
        hintKey: 'feature.active-sessions.hint',
        defaultEnabled: true,
      },
      {
        id: 'credentials',
        labelKey: 'feature.credentials.label',
        hintKey: 'feature.credentials.hint',
        defaultEnabled: true,
      },
      {
        id: 'notifications',
        labelKey: 'feature.notifications.label',
        hintKey: 'feature.notifications.hint',
        defaultEnabled: true,
      },
      {
        id: 'diagrams',
        labelKey: 'feature.diagrams.label',
        hintKey: 'feature.diagrams.hint',
        defaultEnabled: true,
      },
      {
        id: 'jobs-monitor',
        labelKey: 'feature.jobs-monitor.label',
        hintKey: 'feature.jobs-monitor.hint',
        defaultEnabled: true,
      },
      {
        id: 'restart',
        labelKey: 'feature.restart.label',
        hintKey: 'feature.restart.hint',
        defaultEnabled: true,
      },
      {
        id: 'command-palette',
        labelKey: 'feature.command-palette.label',
        hintKey: 'feature.command-palette.hint',
        defaultEnabled: true,
      },
      {
        id: 'patch-runner',
        labelKey: 'feature.patch-runner.label',
        hintKey: 'feature.patch-runner.hint',
        defaultEnabled: true,
      },
      {
        id: 'code-fences',
        labelKey: 'feature.code-fences.label',
        hintKey: 'feature.code-fences.hint',
        defaultEnabled: true,
      },
      {
        id: 'session-tags',
        labelKey: 'feature.session-tags.label',
        hintKey: 'feature.session-tags.hint',
        defaultEnabled: true,
      },
      {
        id: 'client-diagnostics',
        labelKey: 'feature.client-diagnostics.label',
        hintKey: 'feature.client-diagnostics.hint',
        defaultEnabled: false,
      },
      {
        id: 'session-export',
        labelKey: 'feature.session-export.label',
        hintKey: 'feature.session-export.hint',
        defaultEnabled: true,
      },
      {
        id: 'custom-css',
        labelKey: 'feature.custom-css.label',
        hintKey: 'feature.custom-css.hint',
        defaultEnabled: false,
      },
      {
        id: 'resize-lock',
        labelKey: 'feature.resize-lock.label',
        hintKey: 'feature.resize-lock.hint',
        defaultEnabled: false,
      },
      {
        id: 'diagnostics',
        labelKey: 'feature.diagnostics.label',
        hintKey: 'feature.diagnostics.hint',
        defaultEnabled: true,
      },
      {
        id: 'bottom-info',
        labelKey: 'feature.bottom-info.label',
        hintKey: 'feature.bottom-info.hint',
        defaultEnabled: true,
      },
    ]

    // -----------------------------------------------------------------
    // Feature switches: a tiny observable map persisted in localStorage.
    // -----------------------------------------------------------------
    // Features that used to be separate switches. A merged switch keeps the
    // user's "off" choice when either predecessor was off; the merged default
    // applies otherwise. Old keys are dropped so the settings page shows one row.
    const MERGED_FEATURES = [
      { id: 'diagrams', previous: ['plot-flow', 'more-diagrams'] },
    ]

    function readEnabled() {
      let parsed = null
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY)
        parsed = raw ? JSON.parse(raw) : null
      } catch {
        // A corrupt or blocked store just means "nothing saved yet".
      }
      if (!parsed || typeof parsed !== 'object') return {}
      let changed = false
      for (const { id, previous } of MERGED_FEATURES) {
        const hasPrevious = previous.some((old) => old in parsed)
        if (!hasPrevious) continue
        if (typeof parsed[id] !== 'boolean') {
          parsed[id] = previous.every((old) => parsed[old] !== false)
        }
      }
      for (const { previous } of MERGED_FEATURES) {
        for (const old of previous) {
          if (old in parsed) {
            delete parsed[old]
            changed = true
          }
        }
      }
      if (changed) {
        try {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed))
        } catch {
          // Private mode: the merged state still holds for this page.
        }
      }
      return parsed
    }

    let enabledMap = readEnabled()
    const watchers = new Set()

    function snapshotEnabled() {
      return { ...enabledMap }
    }

    function isFeatureEnabled(id) {
      const stored = enabledMap[id]
      if (typeof stored === 'boolean') return stored
      const feature = FEATURES.find((entry) => entry.id === id)
      return !!(feature && feature.defaultEnabled)
    }

    function setFeatureEnabled(id, on) {
      enabledMap = { ...enabledMap, [id]: !!on }
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(enabledMap))
      } catch {
        // Private mode: the switch still holds for this page's lifetime.
      }
      for (const fn of [...watchers]) fn()
    }

    function subscribeFeatureChanges(fn) {
      watchers.add(fn)
      return () => {
        watchers.delete(fn)
      }
    }

    // Frozen empties: stable identities keep the selectors from re-rendering.
    const EMPTY_IDS = Object.freeze([])
    const EMPTY_MAP = Object.freeze({})
    const EMPTY_STATUS = new Map()

    function basename(path) {
      const text = String(path || '').replace(/[\\/]+$/, '')
      const cut = text.split(/[\\/]/)
      return cut[cut.length - 1] || ''
    }

    // -----------------------------------------------------------------
    function SectionTitle({ color, text }) {
      return h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '6px 8px 4px',
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: '0.02em',
            color: T.secondary,
            textTransform: 'uppercase',
          },
        },
        h('span', { style: { width: 6, height: 6, borderRadius: '50%', background: color } }),
        text,
      )
    }

    function SessionRow({ item, dot, badge, onOpen, tr }) {
      const [hover, setHover] = useState(false)
      return h(
        'button',
        {
          type: 'button',
          onClick: () => onOpen(item.id),
          onMouseEnter: () => setHover(true),
          onMouseLeave: () => setHover(false),
          title: item.title,
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            width: '100%',
            padding: '7px 8px',
            border: 'none',
            borderRadius: T.radiusSm,
            background: hover ? T.hover : 'transparent',
            color: T.text,
            fontFamily: T.font,
            fontSize: FONT_SMALL,
            textAlign: 'left',
            cursor: 'pointer',
          },
        },
        h('span', {
          style: { flex: '0 0 auto', width: 7, height: 7, borderRadius: '50%', background: dot },
        }),
        h(
          'span',
          { style: { flex: '1 1 auto', minWidth: 0 } },
          h(
            'span',
            { style: { display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 } },
            h(
              'span',
              { style: { flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
              item.title,
            ),
            badge && h('span', { style: { flex: '0 0 auto', fontSize: 10, color: dot } }, badge),
          ),
          item.where &&
            h(
              'span',
              {
                style: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 11, color: T.tertiary },
              },
              item.where,
            ),
        ),
      )
    }

    // -----------------------------------------------------------------
    // Plugin diagnostics — migrated from @ragnoryok1/dsh-plugin-doctor. The
    // inventory comes from the Remote-bridged plugin manager, so the panel
    // keeps working across harness updates without reading other packages.
    // -----------------------------------------------------------------
    function unwrapRemoteResult(result, what) {
      if (result !== null && typeof result === 'object' && 'ok' in result) {
        if (result.ok !== true) {
          const code = result.error && result.error.code ? result.error.code : 'unknown'
          const message = result.error && result.error.message ? result.error.message : ''
          throw new Error(`${what} refused: ${code}${message === '' ? '' : ` — ${message}`}`)
        }
        return result.value
      }
      return result
    }

    async function diagnosePlugins(ctx, tr) {
      const findings = []
      let plugins = 0
      let rows = 0
      try {
        const manager = ctx.remote && ctx.remote.pluginManager
        if (!manager) throw new Error('remote.pluginManager is not available in this profile')
        if (typeof manager.listPlugins !== 'function') throw new Error(`pluginManager.listPlugins is missing; available: ${Object.keys(manager).join(', ')}`)
        const list = unwrapRemoteResult(await manager.listPlugins(), 'pluginManager.listPlugins')
        const pluginRows = Array.isArray(list) ? list : []
        plugins = pluginRows.length
        for (const row of pluginRows) {
          const name = row.meta && typeof row.meta.title === 'string' ? row.meta.title : row.moduleName || row.entryId || '?'
          if (row.meta && row.meta.error !== undefined && row.meta.error !== '') {
            findings.push({ severity: 'error', section: 'doctor.sectionFailed', title: name, detail: String(row.meta.error), hint: tr('doctor.hintFailed') })
            continue
          }
          if (row.readOnlyReason !== undefined) {
            findings.push({ severity: 'info', section: 'doctor.sectionReadOnly', title: name, detail: `${tr('doctor.phase')}: ${row.readOnlyReason}`, hint: tr('doctor.hintReadOnly') })
            continue
          }
          if (row.enabled === false) findings.push({ severity: 'info', section: 'doctor.sectionDisabled', title: name, detail: `${tr('doctor.moduleLabel')}: ${row.moduleName || '?'}`, hint: tr('doctor.hintDisabled') })
        }
        const bundles = unwrapRemoteResult(await manager.listBundles(), 'pluginManager.listBundles')
        for (const bundle of Array.isArray(bundles) ? bundles : []) {
          if (bundle.enabled === false) continue
          for (const row of bundle.rows || []) {
            rows += 1
            if (row.entryId !== undefined) continue
            findings.push({ severity: 'error', section: 'doctor.sectionRowMissing', title: `${row.rowId || '?'} (${bundle.name || '?'})`, detail: `${tr('doctor.moduleLabel')}: ${row.moduleName || '?'}`, hint: tr('doctor.hintRowMissing') })
          }
        }
        const exemptions = unwrapRemoteResult(await manager.listVersionExemptions(), 'pluginManager.listVersionExemptions')
        for (const warning of (exemptions && exemptions.warnings) || []) findings.push({ severity: 'warn', section: 'doctor.sectionWarnings', title: String(warning), detail: '', hint: tr('doctor.hintWarnings') })
        return { findings, failure: null, plugins, rows }
      } catch (error) {
        return { findings, failure: error instanceof Error ? error.message : String(error), plugins, rows }
      }
    }

    const DOCTOR_DOT = { error: '#f87171', warn: '#fbbf24', info: '#94a3b8' }

    function DoctorTab(props) {
      const tr = props && typeof props.t === 'function' ? props.t : (key) => key
      const check = props && typeof props.check === 'function' ? props.check : null
      const [state, setState] = useState(null)
      const [busy, setBusy] = useState(true)
      const run = useCallback(() => {
        setBusy(true)
        Promise.resolve(check ? check() : { findings: [], failure: null, plugins: 0, rows: 0 }).then((result) => {
          setState(result)
          setBusy(false)
        })
      }, [check])
      useEffect(() => {
        run()
      }, [run])
      const children = [
        h('div', { key: 'header', style: { display: 'flex', alignItems: 'center', gap: 12, marginBottom: 6 } },
          h('h3', { style: { fontWeight: 600, fontSize: 14, margin: 0 } }, tr('doctor.title')),
          h('button', { style: { marginLeft: 'auto', padding: '4px 12px', borderRadius: 6, cursor: 'pointer', border: `1px solid ${T.borderStrong}`, background: 'transparent', color: 'inherit' }, onClick: run, disabled: busy }, busy ? tr('doctor.running') : tr('doctor.run'))),
        h('p', { key: 'intro', style: { opacity: 0.75, margin: '0 0 12px' } }, tr('doctor.intro')),
      ]
      const findings = state ? state.findings : []
      if (state && state.failure !== null) children.push(h('div', { key: 'failure', style: { color: '#f87171', marginTop: 10 } }, tr('doctor.error', { message: state.failure })))
      if (state) {
        children.push(h('div', { key: 'checked', style: { opacity: 0.6, fontSize: 12, marginTop: 8 } }, tr('doctor.checked', { plugins: state.plugins, rows: state.rows })))
        if (state.plugins === 0 && state.failure === null) children.push(h('div', { key: 'nothing', style: { color: '#f87171', marginTop: 10 } }, tr('doctor.sawNothing')))
      }
      if (state && state.failure === null && state.plugins > 0 && findings.every((finding) => finding.severity !== 'error')) children.push(h('div', { key: 'ok', style: { color: '#4ade80', fontWeight: 600, margin: '10px 0' } }, tr('doctor.healthy')))
      const problems = findings.filter((finding) => finding.severity === 'error').length
      if (problems > 0) children.push(h('div', { key: 'summary', style: { fontWeight: 600, margin: '10px 0 4px' } }, tr(problems === 1 ? 'doctor.problemCount.one' : 'doctor.problemCount.other', { count: problems })))
      const sections = []
      for (const finding of findings) if (sections.indexOf(finding.section) < 0) sections.push(finding.section)
      for (const section of sections) {
        const inSection = findings.filter((finding) => finding.section === section)
        children.push(h('div', { key: `s-${section}`, style: { marginTop: 14, fontWeight: 600 } }, `${tr(section)} (${inSection.length})`))
        const advice = inSection[0] && inSection[0].hint ? inSection[0].hint : ''
        if (advice !== '') children.push(h('div', { key: `h-${section}`, style: { opacity: 0.65, marginTop: 2 } }, advice))
        inSection.forEach((finding, index) => {
          children.push(h('div', { key: `f-${section}-${index}`, style: { display: 'flex', gap: 8, marginTop: 8, alignItems: 'flex-start' } },
            h('span', { style: { width: 8, height: 8, borderRadius: 4, marginTop: 6, flex: '0 0 auto', background: DOCTOR_DOT[finding.severity] || DOCTOR_DOT.info } }),
            h('div', null,
              h('div', { style: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' } }, finding.title),
              finding.detail !== '' ? h('div', { style: { opacity: 0.8, whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, finding.detail) : null)))
        })
      }
      return h('div', { style: { padding: '4px 0', fontSize: 13, lineHeight: 1.5 } }, children)
    }

    // -----------------------------------------------------------------
    // WSL notifications — migrated from local dsh-notify (WSL toast
    // channel). The host mount is automatic on WSL; this card only reports
    // the state and offers a one-click test toast.
    // -----------------------------------------------------------------
    // -----------------------------------------------------------------
    // Notifications — two channels that must never fire together.
    //
    // The page is the only surface that can ANSWER an approval (it holds the
    // pending interaction), so it owns approvals whenever it is connected: a
    // hidden tab raises a browser notification whose buttons decide the
    // request, and it tells the host through a presence beat so the Windows
    // toast stays quiet. With no page connected the host owns the notification,
    // and since nothing on the Windows side can answer for a page that is not
    // there, its only button opens the application where the approval waits.
    // -----------------------------------------------------------------
    function MiniSwitch({ enabled, onToggle, label, hint }) {
      return h(
        'div',
        {
          role: 'switch',
          'aria-checked': enabled,
          tabIndex: 0,
          onClick: () => onToggle(!enabled),
          onKeyDown: (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              onToggle(!enabled)
            }
          },
          style: { display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', cursor: 'pointer', userSelect: 'none' },
        },
        h(
          'span',
          { style: { flex: '1 1 auto', minWidth: 0 } },
          h('span', { style: { display: 'block', fontSize: FONT_SMALL, fontWeight: 600, color: T.text } }, label),
          hint
            ? h('span', { style: { display: 'block', marginTop: 1, fontSize: 11, color: T.tertiary, lineHeight: 1.5 } }, hint)
            : null,
        ),
        h(
          'span',
          {
            'aria-hidden': 'true',
            style: {
              flex: '0 0 auto',
              position: 'relative',
              width: 36,
              height: 20,
              borderRadius: 10,
              background: enabled ? T.success : T.borderStrong,
              transition: 'background-color 160ms ease',
            },
          },
          h('span', {
            style: {
              position: 'absolute',
              top: 2,
              left: enabled ? 18 : 2,
              width: 16,
              height: 16,
              borderRadius: 8,
              background: '#fff',
              transition: 'left 160ms ease',
            },
          }),
        ),
      )
    }

    function NotifySection({ tr }) {
      const [state, setState] = useState(null)
      const [busy, setBusy] = useState(false)
      const [result, setResult] = useState('')
      const [permission, setPermission] = useState(notifyPermission)
      const [prefs, setPrefs] = useState(readNotifyPrefs)
      useEffect(() => subscribeNotifyPrefs(() => setPrefs(readNotifyPrefs())), [])
      useEffect(() => {
        let alive = true
        const load = () => {
          fetch(NOTIFY_STATUS_ROUTE, { credentials: 'same-origin' })
            .then((res) => res.json())
            .then((data) => {
              if (alive) setState(data)
            })
            .catch(() => {
              if (alive) setState({ wsl: false, enabled: false })
            })
        }
        load()
        // The channel ownership moves with the pages that are open, so the
        // report stays live while the panel is on screen.
        const timer = window.setInterval(() => {
          if (document.visibilityState !== 'hidden') load()
        }, 8000)
        return () => {
          alive = false
          window.clearInterval(timer)
        }
      }, [])
      const send = () => {
        setBusy(true)
        setResult('')
        fetch(NOTIFY_TEST_ROUTE, { method: 'POST', credentials: 'same-origin' })
          .then((res) => res.json())
          .then((data) => setResult(data && data.ok === true ? tr('notify.sent') : data && data.error ? String(data.error) : tr('notify.failed')))
          .catch(() => setResult(tr('notify.failed')))
          .finally(() => setBusy(false))
      }
      const ask = () => {
        setResult('')
        requestNotifyPermission().then((value) => setPermission(value === 'granted' ? 'granted' : notifyPermission()))
      }
      const update = (patch) => writeNotifyPrefs({ ...readNotifyPrefs(), ...patch })
      const test = () => {
        setResult('')
        if (permission !== 'granted') {
          setResult(tr('notify.needPermission'))
          return
        }
        const note = raiseNotification(tr('notify.testTitle'), { body: tr('notify.testBody'), tag: 'dsh-toolkit-test' })
        setResult(note ? tr('notify.testSent') : tr('notify.failed'))
      }
      const wsl = Boolean(state && state.wsl)
      const delivery = state && typeof state.delivery === 'string' ? state.delivery : ''
      const deliveryText = delivery === 'browser' ? tr('notify.channelBrowser') : delivery === 'toast' ? tr('notify.channelToast') : delivery === 'none' ? tr('notify.channelNone') : ''
      const permissionText =
        permission === 'granted'
          ? tr('notify.permissionGranted')
          : permission === 'denied'
            ? tr('notify.permissionDenied')
            : permission === 'unsupported'
              ? tr('notify.permissionUnsupported')
              : tr('notify.permissionDefault')
      const card = { border: `1px solid ${T.border}`, borderRadius: T.radiusMd, background: T.base, padding: '10px 12px', fontFamily: T.font }
      const button = { padding: '4px 12px', borderRadius: 6, cursor: 'pointer', border: `1px solid ${T.borderStrong}`, background: 'transparent', color: 'inherit' }
      return h(
        'div',
        { style: card },
        h('div', { style: { fontWeight: 600, marginBottom: 4 } }, tr('notify.title')),
        deliveryText !== '' ? h('div', { style: { fontSize: FONT_SMALL, color: T.secondary, marginBottom: 8 } }, deliveryText) : null,

        h('div', { style: { fontSize: FONT_SMALL, fontWeight: 700, color: T.secondary, margin: '8px 0 2px' } }, tr('notify.browser')),
        h('div', { style: { fontSize: FONT_SMALL, color: T.secondary, lineHeight: 1.6 } }, tr('notify.browserHint')),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 10, marginTop: 8, flexWrap: 'wrap' } },
          h('span', { style: { fontSize: FONT_SMALL, color: permission === 'granted' ? T.success : T.secondary } }, permissionText),
          permission !== 'granted' && permission !== 'unsupported'
            ? h('button', { onClick: ask, style: button }, tr('notify.askPermission'))
            : null,
          permission !== 'unsupported'
            ? h('button', { onClick: test, style: button }, tr('notify.testBrowser'))
            : null,
          result !== '' ? h('span', { style: { fontSize: FONT_SMALL, color: T.secondary } }, result) : null,
        ),
        h(MiniSwitch, {
          enabled: prefs.approve,
          onToggle: (next) => update({ approve: next }),
          label: tr('notify.prefApprove'),
          hint: tr('notify.prefApproveHint'),
        }),
        h(MiniSwitch, {
          enabled: prefs.done,
          onToggle: (next) => update({ done: next }),
          label: tr('notify.prefDone'),
        }),
        h(MiniSwitch, {
          enabled: prefs.hiddenOnly,
          onToggle: (next) => update({ hiddenOnly: next }),
          label: tr('notify.prefHiddenOnly'),
          hint: tr('notify.prefHiddenOnlyHint'),
        }),

        h('div', { style: { fontSize: FONT_SMALL, fontWeight: 700, color: T.secondary, margin: '12px 0 2px' } }, tr('notify.wslTitle')),
        h('div', { style: { fontSize: FONT_SMALL, color: T.secondary, lineHeight: 1.6 } }, wsl ? tr('notify.auto') : tr('notify.notWsl')),
        wsl
          ? h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 } },
              h('button', { onClick: send, disabled: busy, style: button }, busy ? tr('notify.testing') : tr('notify.test')),
              result !== '' ? h('span', { style: { fontSize: FONT_SMALL, color: T.secondary } }, result) : null,
            )
          : null,
      )
    }

    /**
     * Mount the page side of the notification channel.
     *
     * Two jobs: raise browser notifications for approvals and finished turns,
     * and keep telling the host what this page can surface, so the host knows
     * whether its Windows toast is the channel or a duplicate. Disposed with
     * the feature switch.
     *
     * The status seat is resolved lazily through `ctx.get('uiSession')` rather
     * than added to `inject`: a missing service must degrade to "no browser
     * notification" instead of deactivating the whole plugin.
     */
    function startBrowserNotify(ctx) {
      const clientId = notifyClientId()
      const lastRunning = new Map()
      const seenApprovals = new Set()
      let seat = null
      let seatOff = null
      const snapshot = () => {
        if (!seat) return null
        try {
          const value = seat.getSnapshot()
          return value && typeof value.get === 'function' ? value : null
        } catch {
          return null
        }
      }
      const sessionLabel = (sessionId) => {
        try {
          const list = ctx.sessions && ctx.sessions.list ? ctx.sessions.list.getSnapshot() : null
          const summary = list && list.byId ? list.byId[sessionId] : null
          const title = summary && (summary.displayTitle || summary.title)
          return typeof title === 'string' && title.trim() !== '' ? title.trim() : 'DSH'
        } catch {
          return 'DSH'
        }
      }
      const openSession = (sessionId) => {
        try {
          window.focus()
        } catch {
          /* the tab may already be focused */
        }
        try {
          if (ctx.uiWorkspace && typeof ctx.uiWorkspace.openSession === 'function') ctx.uiWorkspace.openSession(sessionId)
        } catch {
          /* the page is still where the approval waits */
        }
      }
      /**
       * Answer the request the notification announced. A stale notification
       * must not decide the NEXT request, so the key has to match.
       */
      const answerPending = (sessionId, key, decision) => {
        const current = snapshot()
        if (!current) return false
        try {
          const state = current.get(sessionId)
          const pending = state && state.pendingInteraction
          if (!pending || typeof pending.answer !== 'function') return false
          if (key && pending.key && pending.key !== key) return false
          const outcome = pending.answer(decision)
          if (outcome && typeof outcome.catch === 'function') outcome.catch(() => {})
          return true
        } catch {
          return false
        }
      }
      const bind = (note, onAction, onOpen) => {
        if (!note) return
        note.onclick = (event) => {
          const action = event && typeof event.action === 'string' ? event.action : ''
          const decided = action !== '' && onAction(action) === true
          if (!decided) onOpen()
          try {
            note.close()
          } catch {
            /* already gone */
          }
        }
      }
      /**
       * First tab to claim a notification announces it, so two open tabs do
       * not toast the same approval twice.
       */
      const claim = (key) => {
        try {
          const raw = window.localStorage.getItem('dsh-toolkit.notify-claims.v1')
          const claims = raw ? JSON.parse(raw) : {}
          const now = Date.now()
          if (claims && typeof claims[key] === 'number' && now - claims[key] < 45000) return false
          const next = {}
          for (const [id, at] of Object.entries(claims || {})) if (typeof at === 'number' && now - at < 120000) next[id] = at
          next[key] = now
          window.localStorage.setItem('dsh-toolkit.notify-claims.v1', JSON.stringify(next))
          return true
        } catch {
          return true
        }
      }
      const showApproval = (sessionId, pending, key) => {
        const prefs = readNotifyPrefs()
        if (!isFeatureEnabled('notifications') || !prefs.approve) return
        if (prefs.hiddenOnly && document.visibilityState === 'visible') return
        if (!claim(`approval:${key}`)) return
        const tool = typeof pending.toolName === 'string' && pending.toolName !== '' ? pending.toolName : 'tool'
        const raw =
          typeof pending.reason === 'string'
            ? pending.reason.trim()
            : typeof pending.displayReason === 'string'
              ? pending.displayReason.trim()
              : ''
        const note = raiseNotification(`需要确认 · ${sessionLabel(sessionId)}`, {
          body: raw === '' ? tool : `${tool} · ${raw.slice(0, 140)}`,
          tag: `dsh-approval-${key}`,
          renotify: true,
          requireInteraction: true,
          actions: [
            { action: 'allow', title: '允许一次' },
            { action: 'deny', title: '拒绝' },
          ],
        })
        bind(
          note,
          (action) => {
            if (action === 'allow') return answerPending(sessionId, pending.key, 'allowed-once')
            if (action === 'deny') return answerPending(sessionId, pending.key, 'rejected')
            return false
          },
          () => openSession(sessionId),
        )
      }
      const showDone = (sessionId) => {
        const prefs = readNotifyPrefs()
        if (!isFeatureEnabled('notifications') || !prefs.done) return
        if (document.visibilityState === 'visible') return
        if (!claim(`done:${sessionId}:${Math.floor(Date.now() / 45000)}`)) return
        const note = raiseNotification('回复完成', { body: sessionLabel(sessionId), tag: `dsh-done-${sessionId}`, renotify: true })
        bind(note, () => false, () => openSession(sessionId))
      }
      const tick = () => {
        if (!isFeatureEnabled('notifications')) return
        const current = snapshot()
        if (!current) return
        current.forEach((state, sessionId) => {
          if (!state) return
          const wasRunning = lastRunning.get(sessionId) === true
          const pending = state.pendingInteraction && state.pendingInteraction.kind === 'approval' ? state.pendingInteraction : null
          if (pending) {
            const key = typeof pending.key === 'string' && pending.key !== '' ? pending.key : `${sessionId}:${pending.callId || ''}`
            if (!seenApprovals.has(key)) {
              seenApprovals.add(key)
              if (seenApprovals.size > 200) seenApprovals.delete(seenApprovals.values().next().value)
              showApproval(sessionId, pending, key)
            }
          }
          if (wasRunning && state.running !== true && state.completionUnread === true) showDone(sessionId)
          lastRunning.set(sessionId, state.running === true)
        })
      }

      // Presence: what this page can surface, so the host can stay silent. The
      // beat reports 'granted' only when this page really will raise an
      // approval notification — a page that muted them must not silence the
      // Windows toast as well.
      const ownsApprovals = () => seat !== null && isFeatureEnabled('notifications') && readNotifyPrefs().approve && notifyPermission() === 'granted'
      const presenceBody = (visibility) =>
        JSON.stringify({
          clientId,
          visibility,
          focused: typeof document.hasFocus === 'function' ? document.hasFocus() === true : false,
          permission: ownsApprovals() ? 'granted' : notifyPermission() === 'denied' ? 'denied' : 'default',
        })
      const beat = (visibility) => {
        const body = presenceBody(visibility || (document.visibilityState === 'hidden' ? 'hidden' : 'visible'))
        try {
          const pending = fetch(NOTIFY_PRESENCE_ROUTE, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body,
            keepalive: true,
          })
          if (pending && typeof pending.catch === 'function') pending.catch(() => {})
        } catch {
          /* the next beat retries */
        }
      }
      const leave = () => {
        const body = presenceBody('closed')
        try {
          if (typeof navigator.sendBeacon === 'function' && navigator.sendBeacon(NOTIFY_PRESENCE_ROUTE, new Blob([body], { type: 'application/json' })) === true) return
        } catch {
          /* fall through to the fetch */
        }
        beat('closed')
      }
      /** Resolve the status seat and follow it; polled until the service is up. */
      const attach = () => {
        if (seat) return
        try {
          const service = typeof ctx.get === 'function' ? ctx.get('uiSession') : ctx.uiSession
          const value = service && service.sessionStatus ? service.sessionStatus : null
          if (!value || typeof value.getSnapshot !== 'function') return
          seat = value
          if (typeof value.subscribe === 'function') {
            seatOff = value.subscribe(() => {
              tick()
              beat()
            })
          }
          tick()
          beat()
        } catch {
          /* keep polling from the timer */
        }
      }
      const onVisibility = () => {
        beat()
        tick()
      }
      const onFocus = () => beat()
      const onBlur = () => beat()
      const onPrefs = () => {
        beat()
        tick()
      }
      document.addEventListener('visibilitychange', onVisibility)
      window.addEventListener('focus', onFocus)
      window.addEventListener('blur', onBlur)
      window.addEventListener('pagehide', leave)
      const unsubscribePrefs = subscribeNotifyPrefs(onPrefs)
      const tickTimer = window.setInterval(() => {
        attach()
        tick()
      }, 1500)
      const beatTimer = window.setInterval(() => beat(), 20000)
      attach()
      beat()
      // Diagnostics handle: lets the settings page and a browser console see
      // which channel the page is claiming without guessing from the toasts.
      const debug = {
        state: () => ({
          seat: seat !== null,
          permission: notifyPermission(),
          owns: ownsApprovals(),
          visibility: document.visibilityState === 'hidden' ? 'hidden' : 'visible',
          prefs: readNotifyPrefs(),
          sessions: [...(snapshot() || new Map())].map(([id, state]) => ({
            id,
            running: !!(state && state.running),
            pending: state && state.pendingInteraction ? String(state.pendingInteraction.kind || '') : '',
            unread: !!(state && state.completionUnread),
          })),
        }),
        beat: () => beat(),
        tick: () => tick(),
      }
      try {
        window.__dshToolkitNotify = debug
      } catch {
        /* a locked-down page simply has no handle */
      }
      return () => {
        try {
          if (window.__dshToolkitNotify === debug) delete window.__dshToolkitNotify
        } catch {
          /* ignore */
        }
        if (typeof seatOff === 'function') {
          try {
            seatOff()
          } catch {
            /* the seat is already gone */
          }
        }
        seatOff = null
        seat = null
        document.removeEventListener('visibilitychange', onVisibility)
        window.removeEventListener('focus', onFocus)
        window.removeEventListener('blur', onBlur)
        window.removeEventListener('pagehide', leave)
        unsubscribePrefs()
        window.clearInterval(tickTimer)
        window.clearInterval(beatTimer)
        // The toast channel comes back as soon as this page stops claiming it.
        leave()
      }
    }

    // -----------------------------------------------------------------
    // Surface 2: the feature switches (settings.section).
    // -----------------------------------------------------------------
    function ToolkitSettings({ t }) {
      const tr = typeof t === 'function' ? t : (key) => key
      const [state, setState] = useState(snapshotEnabled)

      useEffect(() => subscribeFeatureChanges(() => setState(snapshotEnabled())), [])

      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 12, padding: '4px 0 24px', fontFamily: T.font } },
        h('div', { style: { fontSize: FONT_SMALL, color: T.secondary, lineHeight: 1.6 } }, tr('settings.intro')),
        h(
          'div',
          {
            style: {
              display: 'flex',
              flexDirection: 'column',
              border: `1px solid ${T.border}`,
              borderRadius: T.radiusMd,
              background: T.base,
              overflow: 'hidden',
            },
          },
          FEATURES.map((feature, index) => {
            const enabled = state[feature.id] === true || (state[feature.id] !== false && feature.defaultEnabled)
            return h(
              FeatureRow,
              {
                key: feature.id,
                feature,
                enabled,
                first: index === 0,
                onToggle: (next) => {
                  setFeatureEnabled(feature.id, next)
                },
                tr,
              },
            )
          }),
        ),
        h(BottomInfoSection, { tr }),
        h(ToolkitFeatureSections, { state, tr }),
        h(NotifySection, { tr }),
        h('div', { style: { fontSize: 11, color: T.caption, fontFamily: T.fontCode } }, tr('settings.storage')),
      )
    }

    // -----------------------------------------------------------------
    // Shared stores for the feature sections (session tags, custom CSS).
    // -----------------------------------------------------------------
    const TAGS_KEY = 'dsh-toolkit.session-tags.v1'
    const CUSTOM_CSS_KEY = 'dsh-toolkit.custom-css.v1'
    const CUSTOM_CSS_STYLE_ID = 'dsh-toolkit-custom-css'
    const PATCH_STATUS_ROUTE = '/api/dsh-toolkit/patches/status'
    const NOTIFY_STATUS_ROUTE = '/api/dsh-toolkit/notify/status'
    const NOTIFY_TEST_ROUTE = '/api/dsh-toolkit/notify/test'
    const NOTIFY_PRESENCE_ROUTE = '/api/dsh-toolkit/notify/presence'
    const NOTIFY_PREFS_KEY = 'dsh-toolkit.notify-prefs.v1'
    const NOTIFY_PREFS_DEFAULTS = { approve: true, done: true, hiddenOnly: true }
    const notifyPrefWatchers = new Set()

    function readNotifyPrefs() {
      const raw = readStore(NOTIFY_PREFS_KEY, {})
      return raw && typeof raw === 'object' ? { ...NOTIFY_PREFS_DEFAULTS, ...raw } : { ...NOTIFY_PREFS_DEFAULTS }
    }

    function writeNotifyPrefs(next) {
      writeStore(NOTIFY_PREFS_KEY, next)
      for (const watcher of [...notifyPrefWatchers]) {
        try {
          watcher()
        } catch {
          /* one dead watcher must not block the writer */
        }
      }
    }

    function subscribeNotifyPrefs(fn) {
      notifyPrefWatchers.add(fn)
      return () => {
        notifyPrefWatchers.delete(fn)
      }
    }

    /** The page's Notification implementation, or null where the browser has none. */
    function notificationApi() {
      try {
        return typeof window !== 'undefined' && typeof window.Notification === 'function' ? window.Notification : null
      } catch {
        return null
      }
    }

    function notifyPermission() {
      const api = notificationApi()
      if (!api) return 'unsupported'
      return api.permission === 'granted' || api.permission === 'denied' ? api.permission : 'default'
    }

    function requestNotifyPermission() {
      const api = notificationApi()
      if (!api || typeof api.requestPermission !== 'function') return Promise.resolve('unsupported')
      try {
        return Promise.resolve(api.requestPermission()).then(
          (value) => (value === 'granted' ? 'granted' : notifyPermission()),
          () => notifyPermission(),
        )
      } catch {
        return Promise.resolve(notifyPermission())
      }
    }

    /**
     * Raise one page notification. `actions` is attempted first because
     * Chromium renders the inline buttons; a browser that refuses the option
     * still gets the plain notification from the retry.
     */
    function raiseNotification(title, options) {
      const api = notificationApi()
      if (!api || api.permission !== 'granted') return null
      try {
        return new api(title, options)
      } catch {
        const plain = { ...options }
        delete plain.actions
        try {
          return new api(title, plain)
        } catch {
          return null
        }
      }
    }

    /** Per-tab identity for the presence beat; survives reloads within a tab. */
    function notifyClientId() {
      const key = 'dsh-toolkit.notify-client.v1'
      try {
        const stored = window.sessionStorage.getItem(key)
        if (typeof stored === 'string' && stored !== '') return stored
        const generated =
          window.crypto && typeof window.crypto.randomUUID === 'function'
            ? window.crypto.randomUUID()
            : `p${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
        window.sessionStorage.setItem(key, generated)
        return generated
      } catch {
        return `p${Date.now().toString(36)}`
      }
    }
    const PATCH_RUN_ROUTE = '/api/dsh-toolkit/patches/run'
    const SESSION_EXPORT_ROUTE = '/api/dsh-toolkit/session/export'
    const tagWatchers = new Set()

    function readStore(key, fallback) {
      try {
        const raw = window.localStorage.getItem(key)
        return raw ? JSON.parse(raw) : fallback
      } catch {
        return fallback
      }
    }

    function writeStore(key, value) {
      try {
        window.localStorage.setItem(key, JSON.stringify(value))
      } catch {
        /* quota / private mode: the UI keeps its in-memory value */
      }
    }

    function readSessionTags() {
      const raw = readStore(TAGS_KEY, {})
      return raw && typeof raw === 'object' ? raw : {}
    }

    function writeSessionTags(next) {
      writeStore(TAGS_KEY, next)
      for (const watcher of tagWatchers) {
        try {
          watcher()
        } catch {
          /* one dead watcher must not block the writer */
        }
      }
    }

    function subscribeSessionTags(watcher) {
      tagWatchers.add(watcher)
      return () => tagWatchers.delete(watcher)
    }

    const TAG_COLORS = ['#3b82f6', '#22c55e', '#f59e0b', '#ef4444', '#a855f7', '#14b8a6', '#ec4899', '#6b7280']

    function applyCustomCss(css) {
      if (typeof document === 'undefined') return
      const existing = document.getElementById(CUSTOM_CSS_STYLE_ID)
      if (!css) {
        if (existing) existing.remove()
        return
      }
      const node = existing || document.createElement('style')
      if (!existing) {
        node.id = CUSTOM_CSS_STYLE_ID
        document.head.appendChild(node)
      }
      node.textContent = css
    }

    function readCustomCss() {
      const value = readStore(CUSTOM_CSS_KEY, '')
      return typeof value === 'string' ? value : ''
    }

    // Client-side errors worth showing on the diagnostics page.
    const clientErrors = []
    function recordClientError(entry) {
      clientErrors.push(entry)
      if (clientErrors.length > 50) clientErrors.shift()
    }

    function SectionCard({ title, hint, children, extra }) {
      return h(
        'div',
        {
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            border: `1px solid ${T.border}`,
            borderRadius: T.radiusMd,
            background: T.base,
            padding: '14px 16px',
          },
        },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 8 } },
          h('div', { style: { flex: '1 1 auto', fontSize: FONT_SMALL, fontWeight: 600, color: T.text } }, title),
          extra || null,
        ),
        hint ? h('div', { style: { fontSize: 11, color: T.tertiary, lineHeight: 1.55 } }, hint) : null,
        children,
      )
    }

    function SmallButton({ label, onClick, disabled, primary, title }) {
      return h(
        'button',
        {
          type: 'button',
          title,
          disabled: Boolean(disabled),
          onClick,
          style: {
            appearance: 'none',
            border: `1px solid ${T.border}`,
            background: primary ? T.accent || '#3b82f6' : T.surface,
            color: primary ? '#ffffff' : T.text,
            borderRadius: 7,
            padding: '5px 12px',
            fontSize: 12,
            fontWeight: 600,
            cursor: disabled ? 'not-allowed' : 'pointer',
            opacity: disabled ? 0.55 : 1,
            whiteSpace: 'nowrap',
          },
        },
        label,
      )
    }

    function MonoBlock({ text, maxHeight }) {
      return h(
        'pre',
        {
          style: {
            margin: 0,
            padding: '10px 12px',
            borderRadius: 8,
            background: T.surface,
            color: T.secondary,
            fontFamily: T.fontCode,
            fontSize: 11,
            lineHeight: 1.55,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            maxHeight: maxHeight || 220,
            overflow: 'auto',
          },
        },
        text,
      )
    }

    // -----------------------------------------------------------------
    // Surface 4: sections under the feature switches.
    // -----------------------------------------------------------------
    function ToolkitFeatureSections({ state, tr }) {
      const isOn = (id) => {
        const feature = FEATURES.find((entry) => entry.id === id)
        if (!feature) return false
        return state[id] === true || (state[id] !== false && feature.defaultEnabled)
      }
      const sections = []
      if (isOn('patch-runner')) sections.push(h(PatchSection, { key: 'patch', tr }))
      if (isOn('custom-css')) sections.push(h(CustomCssSection, { key: 'css', tr }))
      if (isOn('client-diagnostics')) sections.push(h(DiagnosticsSection, { key: 'diag', tr }))
      if (isOn('session-tags')) sections.push(h(SessionTagsSection, { key: 'tags', tr }))
      if (isOn('session-export')) sections.push(h(SessionExportHelp, { key: 'export', tr }))
      if (sections.length === 0) return null
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 14 } }, sections)
    }

    function PatchSection({ tr }) {
      const [status, setStatus] = useState({ loading: true, patches: [], dir: '', error: '' })
      const [busy, setBusy] = useState('')
      const [result, setResult] = useState(null)

      async function refresh() {
        setStatus((prev) => ({ ...prev, loading: true }))
        try {
          const res = await fetch(PATCH_STATUS_ROUTE, { credentials: 'same-origin' })
          const body = await res.json().catch(() => ({}))
          if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`)
          setStatus({ loading: false, patches: body.patches || [], dir: body.dir || '', error: '' })
        } catch (error) {
          setStatus({ loading: false, patches: [], dir: '', error: String((error && error.message) || error) })
        }
      }

      useEffect(() => {
        void refresh()
      }, [])

      async function run(name) {
        setBusy(name)
        setResult(null)
        try {
          const res = await fetch(PATCH_RUN_ROUTE, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name }),
          })
          const body = await res.json().catch(() => ({}))
          setResult({ name, ...body })
        } catch (error) {
          setResult({ name, ok: false, error: String((error && error.message) || error), stdout: '', stderr: '' })
        } finally {
          setBusy('')
        }
      }

      const rows = status.patches.map((patch) =>
        h(
          'div',
          {
            key: patch.name,
            style: { display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', borderTop: `1px solid ${T.border}` },
          },
          h(
            'div',
            { style: { flex: '1 1 auto', minWidth: 0 } },
            h('div', { style: { fontFamily: T.fontCode, fontSize: 12, color: T.text } }, patch.name),
            h(
              'div',
              { style: { fontSize: 10.5, color: T.caption, marginTop: 2 } },
              `${(patch.bytes / 1024).toFixed(1)} KB · ${new Date(patch.mtime).toLocaleString()}`,
            ),
          ),
          SmallButton({
            label: busy === patch.name ? '运行中…' : tr('patch.run'),
            disabled: Boolean(busy),
            onClick: () => void run(patch.name),
          }),
        ),
      )

      const output = result
        ? h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
            h(
              'div',
              { style: { fontSize: 11, fontWeight: 600, color: result.ok ? '#22c55e' : '#ef4444' } },
              `${result.name} · ${result.ok ? tr('patch.ok') : tr('patch.fail')}${Number.isFinite(result.exitCode) ? ` (exit ${result.exitCode})` : ''}`,
            ),
            result.stdout ? MonoBlock({ text: result.stdout }) : null,
            result.stderr ? MonoBlock({ text: result.stderr }) : null,
            result.error ? h('div', { style: { fontSize: 11, color: '#ef4444' } }, result.error) : null,
          )
        : null

      return h(
        SectionCard,
        {
          title: tr('patch.title'),
          hint: status.dir ? `${tr('patch.hint')} · ${status.dir}` : tr('patch.hint'),
          extra: SmallButton({ label: tr('patch.refresh'), disabled: status.loading, onClick: () => void refresh() }),
        },
        status.error
          ? h('div', { style: { fontSize: 11, color: '#ef4444' } }, status.error)
          : status.loading
            ? h('div', { style: { fontSize: 11, color: T.tertiary } }, tr('patch.loading'))
            : rows.length === 0
              ? h('div', { style: { fontSize: 11, color: T.tertiary } }, tr('patch.empty'))
              : h('div', null, rows),
        output,
      )
    }

    function CustomCssSection({ tr }) {
      const [text, setText] = useState(() => readCustomCss())
      const [savedAt, setSavedAt] = useState(0)

      const save = () => {
        writeStore(CUSTOM_CSS_KEY, text)
        applyCustomCss(text)
        setSavedAt(Date.now())
      }

      return h(
        SectionCard,
        {
          title: tr('css.title'),
          hint: tr('css.hint'),
          extra: h(
            'div',
            { style: { display: 'flex', gap: 8 } },
            SmallButton({ label: tr('css.apply'), primary: true, onClick: save }),
            SmallButton({
              label: tr('css.clear'),
              onClick: () => {
                setText('')
                writeStore(CUSTOM_CSS_KEY, '')
                applyCustomCss('')
                setSavedAt(Date.now())
              },
            }),
          ),
        },
        h('textarea', {
          value: text,
          spellCheck: false,
          placeholder: tr('css.placeholder'),
          onChange: (event) => setText(event.target.value),
          style: {
            minHeight: 150,
            resize: 'vertical',
            padding: '10px 12px',
            borderRadius: 8,
            border: `1px solid ${T.border}`,
            background: T.surface,
            color: T.text,
            fontFamily: T.fontCode,
            fontSize: 12,
            lineHeight: 1.6,
            outline: 'none',
          },
        }),
        savedAt
          ? h('div', { style: { fontSize: 11, color: T.caption } }, tr('css.saved'))
          : null,
      )
    }

    function DiagnosticsSection({ tr }) {
      const [tick, setTick] = useState(0)
      const [copied, setCopied] = useState(false)

      const build = () => {
        const lines = []
        lines.push(`time: ${new Date().toISOString()}`)
        lines.push(`url: ${window.location.href}`)
        lines.push(`ua: ${navigator.userAgent}`)
        lines.push(`features: ${JSON.stringify(snapshotEnabled())}`)
        lines.push(`customCss: ${readCustomCss().length} chars`)
        lines.push(`sessionTags: ${Object.keys(readSessionTags()).length}`)
        lines.push(`errors: ${clientErrors.length}`)
        for (const entry of clientErrors.slice(-20)) {
          lines.push(`  - ${entry.time} ${entry.kind}: ${entry.message}`)
        }
        return lines.join('\n')
      }

      return h(
        SectionCard,
        {
          title: tr('diag.title'),
          hint: tr('diag.hint'),
          extra: h(
            'div',
            { style: { display: 'flex', gap: 8 } },
            SmallButton({ label: tr('diag.refresh'), onClick: () => setTick(tick + 1) }),
            SmallButton({
              label: copied ? tr('diag.copied') : tr('diag.copy'),
              primary: true,
              onClick: () => {
                const text = build()
                const done = () => {
                  setCopied(true)
                  window.setTimeout(() => setCopied(false), 1600)
                }
                if (navigator.clipboard && navigator.clipboard.writeText) {
                  void navigator.clipboard.writeText(text).then(done, () => {
                    setCopied(false)
                  })
                } else {
                  setCopied(false)
                }
              },
            }),
          ),
        },
        MonoBlock({ text: build(), maxHeight: 260 }),
        h(
          'div',
          { style: { fontSize: 10.5, color: T.caption } },
          tr('diag.note'),
        ),
      )
    }

    function SessionTagsSection({ tr }) {
      const [tags, setTags] = useState(() => readSessionTags())
      useEffect(() => subscribeSessionTags(() => setTags(readSessionTags())), [])
      const entries = Object.keys(tags).map((id) => ({ id, ...tags[id] }))
      return h(
        SectionCard,
        { title: tr('tags.title'), hint: tr('tags.hint') },
        entries.length === 0
          ? h('div', { style: { fontSize: 11, color: T.tertiary } }, tr('tags.empty'))
          : h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
              entries.map((entry) =>
                h(
                  'div',
                  { key: entry.id, style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 } },
                  h('span', {
                    style: {
                      width: 9,
                      height: 9,
                      borderRadius: '50%',
                      background: entry.color || TAG_COLORS[0],
                      flex: '0 0 auto',
                    },
                  }),
                  h('span', { style: { flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, entry.tag || entry.id),
                  SmallButton({
                    label: tr('tags.remove'),
                    onClick: () => {
                      const next = readSessionTags()
                      delete next[entry.id]
                      writeSessionTags(next)
                    },
                  }),
                ),
              ),
            ),
      )
    }

    function SessionExportHelp({ tr }) {
      return h(SectionCard, { title: tr('export.title'), hint: tr('export.hint') }, null)
    }

    function FeatureRow({ feature, enabled, first, onToggle, tr }) {
      const toggle = () => onToggle(!enabled)
      return h(
        'div',
        {
          role: 'switch',
          'aria-checked': enabled,
          'aria-label': tr(feature.labelKey),
          tabIndex: 0,
          onClick: toggle,
          onKeyDown: (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              toggle()
            }
          },
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '12px 14px',
            borderTop: first ? 'none' : `1px solid ${T.border}`,
            cursor: 'pointer',
            userSelect: 'none',
          },
        },
        h(
          'span',
          { style: { flex: '1 1 auto', minWidth: 0 } },
          h('span', { style: { display: 'block', fontSize: FONT_SMALL, fontWeight: 600, color: T.text } }, tr(feature.labelKey)),
          h(
            'span',
            { style: { display: 'block', marginTop: 2, fontSize: 11, color: T.tertiary, lineHeight: 1.5 } },
            tr(feature.hintKey),
          ),
        ),
        // The switch itself: a pill track with a sliding knob. The whole row is
        // the click target, so this stays a decoration, not a nested button.
        h(
          'span',
          {
            'aria-hidden': 'true',
            style: {
              flex: '0 0 auto',
              position: 'relative',
              width: 40,
              height: 22,
              borderRadius: 11,
              background: enabled ? T.success : T.borderStrong,
              transition: 'background-color 160ms ease',
            },
          },
          h('span', {
            style: {
              position: 'absolute',
              top: 2,
              left: enabled ? 20 : 2,
              width: 18,
              height: 18,
              borderRadius: '50%',
              background: T.surface,
              boxShadow: '0 1px 2px rgba(0, 0, 0, 0.25)',
              transition: 'left 160ms ease',
            },
          }),
        ),
      )
    }

    // -----------------------------------------------------------------
    // Surface 3: the credentials page (settings.section, id credentials).
    // Migrated from the standalone @local/dsh-credentials-settings plugin.
    // The engine's credentials Remote is deliberately write-only (nothing
    // returns a secret), so revealing a stored value goes through the
    // loopback-only route the host half of this pack registers.
    // -----------------------------------------------------------------
    const CRED_REVEAL_ROUTE = '/api/credentials-plain/read'
    const CRED_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/
    const CRED_MANUAL_KEY = 'dsh.credentials.manualRefs'

    function credReadManual() {
      try {
        const raw = window.localStorage.getItem(CRED_MANUAL_KEY)
        const list = raw ? JSON.parse(raw) : []
        return Array.isArray(list) ? list.filter((n) => CRED_NAME_RE.test(String(n))) : []
      } catch (_) { return [] }
    }
    function credWriteManual(list) {
      try { window.localStorage.setItem(CRED_MANUAL_KEY, JSON.stringify(list)) } catch (_) { /* storage disabled */ }
    }

    const CRED_INPUT = { padding: '5px 8px', borderRadius: 6, border: '1px solid ' + T.border, fontSize: 13, color: T.text, background: T.base }
    const CRED_BTN = { padding: '5px 12px', borderRadius: 6, border: '1px solid ' + T.border, background: T.base, cursor: 'pointer', fontSize: 13, color: T.text }
    const CRED_ICON_BTN = { width: 28, height: 26, border: '1px solid ' + T.border, borderRadius: 6, background: T.base, color: T.success, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0, flexShrink: 0 }
    const CRED_DASH = { color: T.tertiary, fontFamily: 'ui-monospace, monospace', fontSize: 14, width: 12, textAlign: 'center', flexShrink: 0 }
    const CRED_EYE = { position: 'absolute', right: 3, top: '50%', transform: 'translateY(-50%)', width: 26, height: 24, border: 'none', background: 'transparent', color: T.secondary, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0, borderRadius: 6 }

    // Inline styles cannot express :hover/:active/:focus-visible, so the row
    // buttons (✓ × 👁 and the header refresh) get a scoped stylesheet instead.
    // Colours reuse the host alias variables, so light/dark both track the
    // active theme.
    const CRED_CSS = [
      '.dsh-cred-btn { transition: background-color .12s ease, border-color .12s ease, color .12s ease, opacity .12s ease; }',
      '.dsh-cred-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); border-color: var(--dsw-alias-border-l2); }',
      '.dsh-cred-btn:active:not(:disabled) { transform: translateY(0.5px); }',
      '.dsh-cred-btn:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #3b82f6); outline-offset: 1px; }',
      '.dsh-cred-btn-ok:hover:not(:disabled) { color: var(--dsw-alias-state-success-primary); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 14%, transparent); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 40%, transparent); }',
      // The muted 0.7 resting opacity is decorative only — lift it on hover so
      // the destructive action reads clearly; the !important is what beats the
      // inline style that carries the resting value.
      '.dsh-cred-btn-del:hover:not(:disabled) { color: var(--dsw-alias-state-warn-primary); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 45%, transparent); opacity: 1 !important; }',
      '.dsh-cred-btn-del:active:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 22%, transparent); }',
      '.dsh-cred-btn-eye:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }',
      '.dsh-cred-btn-rename:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-state-business-primary, #3b82f6); }',
    ].join('\n')
    function ensureCredStyles() {
      if (typeof document === 'undefined' || document.getElementById('dsh-cred-css')) return
      const el = document.createElement('style')
      el.id = 'dsh-cred-css'
      el.textContent = CRED_CSS
      ;(document.head || document.body).appendChild(el)
    }
    ensureCredStyles()

    function credEyeIcon(open) {
      return h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' },
        h('path', { d: 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z' }),
        h('circle', { cx: 12, cy: 12, r: 3 }),
        open ? h('line', { x1: 3, y1: 3, x2: 21, y2: 21 }) : null)
    }
    function credCheckIcon() {
      return h('svg', { width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' },
        h('path', { d: 'M20 6L9 17l-5-5' }))
    }
    function credCrossIcon() {
      return h('svg', { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' },
        h('path', { d: 'M18 6L6 18M6 6l12 12' }))
    }
    function credPencilIcon() {
      return h('svg', { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' },
        h('path', { d: 'M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z' }),
        h('path', { d: 'M15 5l4 4' }))
    }

    function credBadge(ok, text, title) {
      return h('span', {
        title: title || undefined,
        style: {
          display: 'inline-block', flexShrink: 0, fontSize: 11, lineHeight: '18px', padding: '0 7px',
          minWidth: 48, textAlign: 'center', borderRadius: 999, whiteSpace: 'nowrap',
          background: ok ? 'color-mix(in srgb, ' + T.success + ' 12%, transparent)' : 'color-mix(in srgb, ' + T.warn + ' 12%, transparent)', color: ok ? T.success : T.warnLabel,
        },
      }, text)
    }

    // Every reference name the settings text mentions as ${credential:NAME}.
    // Kept separate from credDiscover so a rename can ask whether the old name
    // is still referenced in settings after the store no longer holds it.
    async function credSettingsRefs(ctxRef) {
      const out = new Set()
      try {
        const remote = ctxRef && ctxRef.remote
        const desc = remote && remote.settings ? await remote.settings.describe() : null
        const text = JSON.stringify(desc || {})
        const re = /\$\{credential:([A-Za-z_][A-Za-z0-9_]*)\}/g
        let m
        while ((m = re.exec(text)) !== null) out.add(m[1])
      } catch (_) { /* describe is best effort */ }
      return out
    }

    async function credDiscover(tr, ctxRef) {
      const out = new Set(credReadManual())
      try {
        const resp = await fetch(CRED_REVEAL_ROUTE, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ op: 'list' }),
        })
        if (resp.ok) {
          const data = await resp.json().catch(() => ({}))
          if (Array.isArray(data.refs)) data.refs.forEach((n) => { if (CRED_NAME_RE.test(String(n))) out.add(String(n)) })
        }
      } catch (_) { /* listing is best effort */ }
      ;(await credSettingsRefs(ctxRef)).forEach((n) => out.add(n))
      return [...out].sort()
    }

    function CredentialsPage({ t }) {
      const tr = typeof t === 'function' ? t : (k) => k
      const [refs, setRefs] = useState([])
      const [infos, setInfos] = useState({})
      const [edits, setEdits] = useState({})
      // renames[ref] holds the draft name while a row is in rename mode; the
      // key stays the OLD name until the rename actually commits, so a failed
      // commit leaves the editor open on the original row.
      const [renames, setRenames] = useState({})
      const [busy, setBusy] = useState({})
      const [reveals, setReveals] = useState({})
      const [revealBusy, setRevealBusy] = useState({})
      const [msg, setMsg] = useState('')
      const [manual, setManual] = useState('')

      const describeRefs = useCallback(async (list) => {
        if (!list.length) { setInfos({}); return }
        try {
          const remote = SVC && SVC.remote
          if (!remote || !remote.credentials) return
          const res = await remote.credentials.describe(list)
          const map = (res && res.ok === true && res.value) ? res.value : (res && res.value && !res.configured ? res.value : res)
          setInfos(map || {})
        } catch (e) { setMsg(tr('cred.error') + ': ' + (e && e.message ? e.message : String(e))) }
      }, [tr])

      useEffect(() => {
        let alive = true
        ;(async () => {
          const found = await credDiscover(tr, SVC)
          if (!alive) return
          setRefs(found)
          await describeRefs(found)
        })()
        return () => { alive = false }
      }, [describeRefs, tr])

      const setBusyFor = (ref, v) => setBusy((b) => ({ ...b, [ref]: v }))

      // One describe after set is enough: the provider commits the write
      // before the await resolves, so a delayed second poll only flickers.
      const save = useCallback(async (ref) => {
        const value = edits[ref]
        if (!value) return
        setBusyFor(ref, true); setMsg('')
        try {
          await SVC.remote.credentials.set(ref, value)
          setEdits((e) => { const next = { ...e }; delete next[ref]; return next })
          setReveals((r) => { const next = { ...r }; delete next[ref]; return next })
          await describeRefs(refs)
          setMsg(tr('cred.saved') + ': ' + ref)
        } catch (e) { setMsg(tr('cred.error') + ': ' + (e && e.message ? e.message : String(e))) }
        finally { setBusyFor(ref, false) }
      }, [edits, refs, describeRefs, tr])

      // Delete the stored value, then rebuild the list: a name that still
      // comes back is one the settings text still references (kept, unconfigured);
      // one that came only from this page's manual list or the store goes away.
      const remove = useCallback(async (ref) => {
        setBusyFor(ref, true); setMsg('')
        try {
          await SVC.remote.credentials.unset(ref)
          setEdits((e) => { const next = { ...e }; delete next[ref]; return next })
          setReveals((r) => { const next = { ...r }; delete next[ref]; return next })
          credWriteManual(credReadManual().filter((n) => n !== ref))
          const next = await credDiscover(tr, SVC)
          setRefs(next)
          await describeRefs(next)
          setMsg(next.includes(ref) ? tr('cred.removedReferenced') + ': ' + ref : tr('cred.removed') + ': ' + ref)
        } catch (e) { setMsg(tr('cred.error') + ': ' + (e && e.message ? e.message : String(e))) }
        finally { setBusyFor(ref, false) }
      }, [describeRefs, tr])

      // Re-read everything on demand: after an edit elsewhere (terminal, a
      // second window) or whenever the list looks stale.
      const refreshAll = useCallback(async () => {
        setMsg('')
        try {
          const next = await credDiscover(tr, SVC)
          setRefs(next)
          await describeRefs(next)
        } catch (e) { setMsg(tr('cred.error') + ': ' + (e && e.message ? e.message : String(e))) }
      }, [describeRefs, tr])

      // Clicking into a revealed field starts an edit session seeded with the
      // plaintext — but the reveal state itself is kept, so clicking the eye
      // afterwards still toggles "hide" instead of blindly re-fetching.
      function startEdit(ref) {
        const shownValue = reveals[ref]
        if (shownValue == null) return
        setEdits((m) => (m[ref] !== undefined ? m : { ...m, [ref]: shownValue }))
      }

      // The tab lives while Settings is open: re-read when the window regains
      // focus so values changed elsewhere (terminal, another window) appear
      // without closing and reopening the tab.
      useEffect(() => {
        const onFocus = () => { refreshAll() }
        window.addEventListener('focus', onFocus)
        return () => { window.removeEventListener('focus', onFocus) }
      }, [refreshAll])

      async function reveal(ref) {
        if (reveals[ref] != null) {
          const shownValue = reveals[ref]
          setReveals((r) => { const next = { ...r }; delete next[ref]; return next })
          // "Hide" also ends the edit session the reveal started: the editor
          // was seeded with exactly this plaintext, so keeping it would leave
          // the secret on screen (type stays "text") instead of masking it.
          setEdits((m) => {
            if (m[ref] === undefined || m[ref] !== shownValue) return m
            const next = { ...m }
            delete next[ref]
            return next
          })
          return
        }
        setRevealBusy((b) => ({ ...b, [ref]: true }))
        setMsg('')
        try {
          const resp = await fetch(CRED_REVEAL_ROUTE, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ref }),
          })
          const data = await resp.json().catch(() => ({}))
          if (!resp.ok || typeof data.value !== 'string') throw new Error(data.error || tr('cred.revealError'))
          setReveals((r) => ({ ...r, [ref]: data.value }))
        } catch (e) { setMsg(tr('cred.error') + ': ' + (e && e.message ? e.message : String(e))) }
        finally { setRevealBusy((b) => { const next = { ...b }; delete next[ref]; return next }) }
      }

      // ---- Rename ----------------------------------------------------
      // A rename moves the reference, not just the label: a stored value is
      // read through the loopback reveal route, written under the new name via
      // the engine's write-only Remote, then removed from the old name. The
      // two writes are compensated on failure so a half-rename cannot leave
      // the secret duplicated under both names.
      function startRename(ref) {
        if (busy[ref]) return
        setMsg('')
        setRenames((m) => ({ ...m, [ref]: ref }))
      }

      function cancelRename(ref) {
        setRenames((m) => { const next = { ...m }; delete next[ref]; return next })
      }

      const rename = useCallback(async (oldRef) => {
        if (busy[oldRef]) return
        const raw = (renames[oldRef] || '').trim()
        if (raw === oldRef) { cancelRename(oldRef); return }
        if (!CRED_NAME_RE.test(raw)) { setMsg(tr('cred.error') + ': ' + tr('cred.badName')); return }
        if (refs.includes(raw)) { setMsg(tr('cred.error') + ': ' + tr('cred.nameExists') + ': ' + raw); return }
        const info = infos[oldRef] || {}
        if (info.configured && info.writable === false) {
          setMsg(tr('cred.error') + ': ' + tr('cred.readonly') + ': ' + oldRef)
          return
        }
        setBusyFor(oldRef, true); setMsg('')
        let migrated = false
        try {
          if (info.configured) {
            let value = reveals[oldRef]
            if (value == null) {
              const resp = await fetch(CRED_REVEAL_ROUTE, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ ref: oldRef }),
              })
              const data = await resp.json().catch(() => ({}))
              if (!resp.ok || typeof data.value !== 'string') throw new Error(data.error || tr('cred.revealError'))
              value = data.value
            }
            await SVC.remote.credentials.set(raw, value)
            migrated = true
            await SVC.remote.credentials.unset(oldRef)
          }
          // Keep a name that was only added on this page visible under its new
          // spelling; a name that came from settings stays a settings concern.
          const manualList = credReadManual().map((n) => (n === oldRef ? raw : n))
          if (!manualList.includes(raw)) manualList.push(raw)
          credWriteManual([...new Set(manualList)])
          cancelRename(oldRef)
          setEdits((e) => { const next = { ...e }; delete next[oldRef]; return next })
          setReveals((r) => { const next = { ...r }; delete next[oldRef]; return next })
          const referenced = await credSettingsRefs(SVC)
          const next = await credDiscover(tr, SVC)
          setRefs(next)
          await describeRefs(next)
          setMsg((referenced.has(oldRef) ? tr('cred.renamedReferenced') : tr('cred.renamed')) + ': ' + oldRef + ' → ' + raw)
        } catch (e) {
          // Compensate: the old value was already copied under the new name,
          // so remove the copy rather than leave the secret duplicated.
          if (migrated) { try { await SVC.remote.credentials.unset(raw) } catch (_) { /* keep the copy instead of losing both */ } }
          setMsg(tr('cred.error') + ': ' + (e && e.message ? e.message : String(e)))
        } finally { setBusyFor(oldRef, false) }
      }, [renames, refs, infos, reveals, busy, describeRefs, tr])

      function addManual() {
        const name = manual.trim()
        if (!CRED_NAME_RE.test(name)) { setMsg(tr('cred.error') + ': ' + tr('cred.badName')); return }
        if (!refs.includes(name)) {
          const next = [...refs, name].sort()
          setRefs(next)
          const list = credReadManual(); list.push(name); credWriteManual([...new Set(list)])
          describeRefs(next)
        }
        setManual(''); setMsg('')
      }

      return h('div', { style: { padding: '4px 0', color: T.text } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, margin: '0 0 6px' } },
          h('h3', { style: { margin: 0, flexShrink: 0 } }, tr('cred.title')),
          // Status text lives inside the header row (flex leftover, ellipsised)
          // so appearing or clearing it never pushes the list up and down.
          msg ? h('span', {
            style: {
              marginLeft: 'auto', fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
              color: msg.startsWith(tr('cred.error')) ? T.warnLabel : T.success,
            },
          }, msg) : null,
          h('button', { title: tr('cred.refresh'), onClick: refreshAll, className: 'dsh-cred-btn', style: { ...CRED_BTN, padding: '3px 10px', flexShrink: 0 } }, tr('cred.refresh'))),
        h('p', { style: { margin: '0 0 12px', fontSize: 13, color: T.secondary } }, tr('cred.desc')),
        !refs.length
          ? h('div', { style: { fontSize: 13, color: T.secondary, padding: '12px 0' } }, tr('cred.empty'))
          : refs.map((ref) => {
            const info = infos[ref] || {}
            const configured = !!info.configured
            const shown = reveals[ref]
            // edits[ref] being set means an edit session is open on this row;
            // keep that value readable on screen, otherwise the secret would
            // turn back into dots the moment the row entered edit mode.
            const editing = edits[ref] !== undefined
            // A save is offered only once the buffer differs from what the eye
            // shows (or no reveal is up at all), so clicking into the field to
            // select the plaintext does not light up "save" for an unchanged value.
            const dirty = editing && (edits[ref] || '').length > 0 && (shown == null || edits[ref] !== shown)
            // renames[ref] holds the draft name while this row is in rename
            // mode; the key of the draft stays the old name until commit.
            const renaming = renames[ref] !== undefined
            return h('div', {
              key: ref,
              style: { display: 'flex', alignItems: 'center', gap: 8, padding: '7px 0', borderBottom: '1px solid ' + T.border },
            },
              h('span', { style: CRED_DASH }, '-'),
              // Fixed width name column so every row's badge and value
              // columns line up. Long names ellipsize (full name in the
              // tooltip). In rename mode the code element swaps for an input
              // seeded with the old name; the pencil starts the session, ✓
              // commits, × cancels.
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 2, flex: '0 1 240px', minWidth: 150 } },
                renaming
                  ? h('input', {
                    autoFocus: true,
                    value: renames[ref],
                    placeholder: tr('cred.namePh'),
                    style: { ...CRED_INPUT, flex: 1, minWidth: 90, fontFamily: 'ui-monospace, monospace' },
                    onChange: (e) => setRenames((m) => ({ ...m, [ref]: e.target.value })),
                    onKeyDown: (e) => {
                      if (e.key === 'Enter') rename(ref)
                      else if (e.key === 'Escape') cancelRename(ref)
                    },
                  })
                  : h('code', { title: ref, style: { fontSize: 13, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: T.text } }, ref),
                h('button', {
                  title: renaming ? tr('cred.renameCancel') : tr('cred.rename'),
                  disabled: !!busy[ref],
                  onClick: () => (renaming ? cancelRename(ref) : startRename(ref)),
                  className: 'dsh-cred-btn dsh-cred-btn-rename',
                  style: { width: 24, height: 24, border: 'none', borderRadius: 6, background: 'transparent', color: renaming ? T.warnLabel : T.secondary, cursor: busy[ref] ? 'default' : 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0, flexShrink: 0, opacity: busy[ref] ? 0.4 : 1 },
                }, renaming ? credCrossIcon() : credPencilIcon()),
                renaming ? h('button', {
                  title: tr('cred.renameSave'),
                  disabled: !!busy[ref],
                  onClick: () => rename(ref),
                  className: 'dsh-cred-btn dsh-cred-btn-ok',
                  style: { ...CRED_ICON_BTN, width: 26, height: 24, border: 'none', opacity: busy[ref] ? 0.5 : 1, cursor: busy[ref] ? 'default' : 'pointer' },
                }, busy[ref] ? '...' : credCheckIcon()) : null),
              // Fixed badge text keeps the row width stable across saves; the
              // source (file / env / .env) moves into the hover tooltip.
              configured ? credBadge(true, tr('cred.configured'), info.source ? tr('cred.source') + ': ' + info.source : undefined) : credBadge(false, tr('cred.notConfigured')),
              info.writable === false ? credBadge(false, tr('cred.readonly')) : null,
              h('div', { style: { position: 'relative', flex: 1, minWidth: 150, display: 'flex' } },
                h('input', {
                  type: shown != null || editing ? 'text' : 'password',
                  autoComplete: 'new-password',
                  value: editing ? (edits[ref] || '') : (shown != null ? shown : ''),
                  placeholder: tr('cred.value'),
                  style: { ...CRED_INPUT, width: '100%', paddingRight: 32, fontFamily: shown != null || editing ? 'ui-monospace, monospace' : undefined },
                  onFocus: (e) => { if (shown != null) startEdit(ref) },
                  onChange: (e) => {
                    // Typing or pasting starts/updates the edit buffer. The
                    // reveal state stays so the eye can still hide the row.
                    setEdits((m) => ({ ...m, [ref]: e.target.value }))
                  },
                  onKeyDown: (e) => { if (e.key === 'Enter') save(ref) },
                }),
                h('button', {
                  title: shown != null ? tr('cred.hide') : tr('cred.show'),
                  disabled: !!revealBusy[ref] || !configured,
                  onClick: () => reveal(ref),
                  style: CRED_EYE,
                  className: 'dsh-cred-btn dsh-cred-btn-eye',
                }, revealBusy[ref] ? h('span', { style: { fontSize: 11 } }, '...') : credEyeIcon(shown != null))),
              h('div', { style: { display: 'flex', gap: 8, flexShrink: 0 } },
                h('button', { title: tr('cred.save'), disabled: !dirty || !!busy[ref], onClick: () => save(ref), className: 'dsh-cred-btn dsh-cred-btn-ok', style: { ...CRED_ICON_BTN, opacity: dirty && !busy[ref] ? 1 : 0.4, cursor: dirty && !busy[ref] ? 'pointer' : 'default' } }, busy[ref] ? '...' : credCheckIcon()),
                h('button', { title: tr('cred.unset'), disabled: !configured || !!busy[ref], onClick: () => remove(ref), className: 'dsh-cred-btn dsh-cred-btn-del', style: { ...CRED_ICON_BTN, color: T.warnLabel, opacity: configured && !busy[ref] ? 0.7 : 0.3, cursor: configured && !busy[ref] ? 'pointer' : 'default' } }, credCrossIcon())))
          }),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, padding: '9px 0' } },
          h('span', { style: CRED_DASH }, '+'),
          h('input', {
            value: manual, placeholder: tr('cred.manualHint'),
            style: { ...CRED_INPUT, flex: 1, minWidth: 150 },
            onChange: (e) => setManual(e.target.value),
            onKeyDown: (e) => { if (e.key === 'Enter') addManual() },
          }),
          h('button', { title: tr('cred.manual'), disabled: !(manual || '').trim(), onClick: addManual, className: 'dsh-cred-btn dsh-cred-btn-ok', style: { ...CRED_ICON_BTN, opacity: (manual || '').trim() ? 1 : 0.4, cursor: (manual || '').trim() ? 'pointer' : 'default' } }, credCheckIcon())))
    }


    try { window.__dshPlotFence = { phase: 'factory', registered: false, error: null, version: '1.1.0' } } catch (_) { /* noop */ }

    // -----------------------------------------------------------------
    // Surface 4: plot / flow chat fences (conversation.chat.markdown.fence).
    // Migrated from the standalone dsh-plot-fence plugin. The expression
    // compiler and both renderers are unchanged; only the registrations and
    // the window.__dshPlotFence debug marker namespace moved.
    // -----------------------------------------------------------------
    const PALETTE = ['#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#8b5cf6', '#06b6d4', '#ec4899'];

    /* ------------------------------------------------------------------ *
     * Expression compiler: a tiny recursive-descent parser producing
     * (x) => number closures. No eval, no Function constructor.
     * ------------------------------------------------------------------ */

    const CONSTANTS = { pi: Math.PI, e: Math.E, tau: Math.PI * 2 };

    const FUNCS = {
      sin: Math.sin, cos: Math.cos, tan: Math.tan,
      asin: Math.asin, acos: Math.acos, atan: Math.atan,
      sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
      sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs,
      ln: Math.log, log: Math.log10, log2: Math.log2, log10: Math.log10,
      exp: Math.exp, floor: Math.floor, ceil: Math.ceil, round: Math.round,
      sign: Math.sign, pow: Math.pow, atan2: Math.atan2, hypot: Math.hypot,
      min: Math.min, max: Math.max,
    };

    function tokenize(src) {
      const out = [];
      let i = 0;
      while (i < src.length) {
        const c = src[i];
        if (/\s/.test(c)) { i += 1; continue; }
        const num = /^\d*\.?\d+(?:[eE][+-]?\d+)?/.exec(src.slice(i));
        if (num) { out.push({ k: 'num', v: Number(num[0]) }); i += num[0].length; continue; }
        const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
        if (id) { out.push({ k: 'id', v: id[0] }); i += id[0].length; continue; }
        if ('+-*/^(),'.includes(c)) { out.push({ k: 'op', v: c }); i += 1; continue; }
        throw new Error('无法识别的字符 "' + c + '"');
      }
      return out;
    }

    function compile(src) {
      const toks = tokenize(src);
      let i = 0;
      const peek = () => toks[i];
      const isOp = (v) => peek() !== undefined && peek().k === 'op' && peek().v === v;
      const eat = (v) => {
        const t = peek();
        if (t === undefined || t.k !== 'op' || t.v !== v) throw new Error('期望 "' + v + '"');
        i += 1;
      };

      function expr() {
        let f = term();
        while (isOp('+') || isOp('-')) {
          const op = toks[i].v; i += 1;
          const g = term();
          const a = f;
          f = op === '+' ? (x) => a(x) + g(x) : (x) => a(x) - g(x);
        }
        return f;
      }

      function term() {
        let f = unary();
        while (isOp('*') || isOp('/')) {
          const op = toks[i].v; i += 1;
          const g = unary();
          const a = f;
          f = op === '*' ? (x) => a(x) * g(x) : (x) => a(x) / g(x);
        }
        return f;
      }

      function unary() {
        if (isOp('-')) { i += 1; const g = unary(); return (x) => -g(x); }
        if (isOp('+')) { i += 1; return unary(); }
        return power();
      }

      function power() {
        const base = primary();
        if (isOp('^')) {
          i += 1;
          const exp = unary();
          return (x) => Math.pow(base(x), exp(x));
        }
        return base;
      }

      function primary() {
        const t = peek();
        if (t === undefined) throw new Error('表达式不完整');
        if (t.k === 'num') { i += 1; const v = t.v; return () => v; }
        if (t.k === 'id') {
          const name = t.v;
          i += 1;
          if (isOp('(')) {
            eat('(');
            const args = [];
            if (!isOp(')')) {
              args.push(expr());
              while (isOp(',')) { eat(','); args.push(expr()); }
            }
            eat(')');
            const fn = FUNCS[name];
            if (fn === undefined) throw new Error('未知函数 "' + name + '"');
            return (x) => fn.apply(null, args.map((a) => a(x)));
          }
          if (Object.prototype.hasOwnProperty.call(CONSTANTS, name)) {
            const v = CONSTANTS[name];
            return () => v;
          }
          if (name === 'x' || name === 't') return (x) => x;
          if (FUNCS[name] !== undefined) return (x) => FUNCS[name](x);
          throw new Error('未知标识符 "' + name + '"');
        }
        if (t.k === 'op' && t.v === '(') { eat('('); const f = expr(); eat(')'); return f; }
        throw new Error('意外的符号 "' + t.v + '"');
      }

      const fn = expr();
      if (i < toks.length) throw new Error('多余的符号 "' + toks[i].v + '"');
      return fn;
    }

    /* ------------------------------------------------------------------ *
     * Spec parsing
     * ------------------------------------------------------------------ */

    function numPair(value, fallback) {
      if (Array.isArray(value) && value.length === 2) {
        const a = Number(value[0]);
        const b = Number(value[1]);
        if (Number.isFinite(a) && Number.isFinite(b) && a !== b) return a < b ? [a, b] : [b, a];
      }
      return fallback;
    }

    function parseSpec(code) {
      const text = String(code === undefined || code === null ? '' : code).trim();
      let raw = null;
      if (text.startsWith('{') || text.startsWith('[')) {
        try { raw = JSON.parse(text); } catch (_) { raw = null; }
      }
      const obj = {};
      if (raw === null) {
        obj.exprs = text.split('\n').map((line) => line.trim()).filter(Boolean);
      } else if (Array.isArray(raw)) {
        obj.exprs = raw;
      } else {
        Object.assign(obj, raw);
        if (obj.exprs === undefined && typeof obj.f === 'string') obj.exprs = [obj.f];
      }

      const list = Array.isArray(obj.exprs) ? obj.exprs : [];
      const entries = [];
      const errors = [];
      list.forEach((item, index) => {
        const entry = typeof item === 'string' ? { f: item } : (item || {});
        const src = typeof entry.f === 'string' ? entry.f : (typeof entry.expr === 'string' ? entry.expr : '');
        if (src === '') return;
        try {
          entries.push({
            source: src,
            fn: compile(src),
            color: typeof entry.color === 'string' ? entry.color : PALETTE[index % PALETTE.length],
            label: typeof entry.label === 'string' ? entry.label : src,
          });
        } catch (error) {
          errors.push(src + ': ' + error.message);
        }
      });

      const view = {
        x0: numPair(obj.x, [-2 * Math.PI, 2 * Math.PI])[0],
        x1: numPair(obj.x, [-2 * Math.PI, 2 * Math.PI])[1],
        y0: NaN,
        y1: NaN,
      };
      const explicitY = numPair(obj.y, null);
      if (explicitY !== null) { view.y0 = explicitY[0]; view.y1 = explicitY[1]; }

      return {
        entries,
        errors,
        view,
        grid: obj.grid !== false,
        height: Number.isFinite(Number(obj.height)) && Number(obj.height) > 0
          ? Math.min(900, Number(obj.height))
          : 0,
        title: typeof obj.title === 'string' ? obj.title : '',
        raw: text,
      };
    }

    function autoRangeY(spec) {
      const { entries, view } = spec;
      const samples = 480;
      let min = Infinity;
      let max = -Infinity;
      for (const entry of entries) {
        for (let k = 0; k <= samples; k += 1) {
          const x = view.x0 + ((view.x1 - view.x0) * k) / samples;
          let y;
          try { y = entry.fn(x); } catch (_) { y = NaN; }
          if (!Number.isFinite(y) || Math.abs(y) > 1e9) continue;
          if (y < min) min = y;
          if (y > max) max = y;
        }
      }
      if (!Number.isFinite(min) || !Number.isFinite(max)) return [-1, 1];
      if (max - min < 1e-6) { const pad = Math.max(0.5, Math.abs(max) * 0.2); return [min - pad, max + pad]; }
      const pad = (max - min) * 0.08;
      return [min - pad, max + pad];
    }

    /* ------------------------------------------------------------------ *
     * Number formatting and tick selection
     * ------------------------------------------------------------------ */

    function formatTick(value, step) {
      if (value === 0) return '0';
      const abs = Math.abs(value);
      if (abs >= 1e5 || abs < 1e-4) return value.toExponential(1).replace('e+', 'e');
      const decimals = Math.max(0, -Math.floor(Math.log10(step)));
      return value.toFixed(Math.min(6, decimals));
    }

    function niceStep(range, targetTicks) {
      if (!Number.isFinite(range) || range <= 0) return 1;
      const raw = range / Math.max(1, targetTicks);
      const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
      const normalized = raw / magnitude;
      const mult = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
      return mult * magnitude;
    }

    /* ------------------------------------------------------------------ *
     * Canvas rendering
     * ------------------------------------------------------------------ */

    function drawPlot(canvas, spec, view, hover, hidden) {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const width = canvas.clientWidth || canvas.width / dpr;
      const height = canvas.clientHeight || canvas.height / dpr;
      if (width < 2 || height < 2) return;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const style = getComputedStyle(canvas);
      const color = function (name, fallback) {
        const value = (style.getPropertyValue(name) || '').trim();
        return value ? value : fallback;
      };
      const lineColor = color('--dsw-alias-label-primary', '#1f2937');
      const gridColor = color('--dsw-alias-label-tertiary', '#9ca3af');
      const bgColor = color('--dsw-alias-markdown-code-block', '#0f172a');
      const mutedColor = color('--dsw-alias-label-secondary', '#64748b');
      const scale = Math.max(1, Math.min(2, Math.min(width / 720, height / 300)));
      const pad = { left: 40 * scale, right: 14 * scale, top: 12 * scale, bottom: 24 * scale };
      const plotW = width - pad.left - pad.right;
      const plotH = height - pad.top - pad.bottom;
      if (plotW <= 0 || plotH <= 0) return;
      const minX = view.x0;
      const maxX = view.x1;
      const minY = view.y0;
      const maxY = view.y1;
      const sx = function (x) { return pad.left + ((x - minX) / (maxX - minX)) * plotW; };
      const sy = function (y) { return pad.top + ((maxY - y) / (maxY - minY)) * plotH; };

      ctx.save();
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, width, height);
      ctx.lineWidth = 1;
      ctx.font = (10 * scale).toFixed(1) + 'px ui-sans-serif, system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      const stepX = niceStep(maxX - minX, Math.max(3, Math.round(plotW / (64 * scale))));
      const stepY = niceStep(maxY - minY, Math.max(2, Math.round(plotH / (48 * scale))));
      const decimals = stepX >= 1 ? 0 : Math.min(3, -Math.floor(Math.log10(stepX)));
      ctx.strokeStyle = gridColor;
      ctx.globalAlpha = 0.18;
      let tick = Math.ceil(minX / stepX) * stepX;
      for (let i = 0; i <= 1000 && tick <= maxX; i += 1) {
        const px = sx(tick);
        ctx.beginPath();
        ctx.moveTo(px, pad.top);
        ctx.lineTo(px, pad.top + plotH);
        ctx.stroke();
        tick += stepX;
      }
      tick = Math.ceil(minY / stepY) * stepY;
      for (let i = 0; i <= 1000 && tick <= maxY; i += 1) {
        const py = sy(tick);
        ctx.beginPath();
        ctx.moveTo(pad.left, py);
        ctx.lineTo(pad.left + plotW, py);
        ctx.stroke();
        tick += stepY;
      }
      ctx.globalAlpha = 1;
      const x0 = view.x0;
      const x1 = view.x1;
      const y0 = view.y0;
      const y1 = view.y1;
      ctx.strokeStyle = gridColor;
      ctx.setLineDash([4 * scale, 4 * scale]);
      ctx.globalAlpha = 0.5;
      if (y0 <= 0 && y1 >= 0) {
        const py = sy(0);
        ctx.beginPath();
        ctx.moveTo(pad.left, py);
        ctx.lineTo(pad.left + plotW, py);
        ctx.stroke();
      }
      if (x0 <= 0 && x1 >= 0) {
        const px = sx(0);
        ctx.beginPath();
        ctx.moveTo(px, pad.top);
        ctx.lineTo(px, pad.top + plotH);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      ctx.fillStyle = mutedColor;
      tick = Math.ceil(minX / stepX) * stepX;
      for (let i = 0; i <= 1000 && tick <= maxX; i += 1) {
        ctx.fillText(formatTick(tick, decimals), sx(tick), pad.top + plotH + 12 * scale);
        tick += stepX;
      }
      tick = Math.ceil(minY / stepY) * stepY;
      for (let i = 0; i <= 1000 && tick <= maxY; i += 1) {
        ctx.fillText(formatTick(tick, Math.min(3, stepY >= 1 ? 0 : -Math.floor(Math.log10(stepY)))), pad.left - 6 * scale, sy(tick));
        tick += stepY;
      }

      for (let index = 0; index < spec.entries.length; index += 1) {
        const entry = spec.entries[index];
        const fn = entry.fn;
        const label = entry.label;
        if (!fn) continue;
        if (hidden && hidden.has(index)) continue;
        ctx.save();
        ctx.strokeStyle = entry.color;
        ctx.lineWidth = 2 * Math.min(1.6, scale);
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        let prevY = null;
        let started = false;
        for (let px = 0; px <= plotW; px += 1) {
          const x = minX + (px / plotW) * (maxX - minX);
          const y = fn(x);
          if (!Number.isFinite(y)) {
            started = false;
            prevY = null;
            continue;
          }
          const py = sy(y);
          const offscreen = py < pad.top - 1200 || py > pad.top + plotH + 1200;
          if (offscreen) {
            started = false;
            prevY = null;
            continue;
          }
          if (prevY !== null && Math.abs(y - prevY) > (maxY - minY) * 8) started = false;
          if (!started) {
            ctx.moveTo(px, py);
            started = true;
          } else {
            ctx.lineTo(px, py);
          }
          prevY = y;
        }
        ctx.stroke();
        ctx.restore();
      }

      if (hover && hover.x >= minX && hover.x <= maxX && hover.y >= minY && hover.y <= maxY) {
        const px = sx(hover.x);
        const py = sy(hover.y);
        ctx.save();
        ctx.strokeStyle = mutedColor;
        ctx.globalAlpha = 0.6;
        ctx.setLineDash([3 * scale, 3 * scale]);
        ctx.beginPath();
        ctx.moveTo(pad.left, py);
        ctx.lineTo(pad.left + plotW, py);
        ctx.moveTo(px, pad.top);
        ctx.lineTo(px, pad.top + plotH);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
        for (let index = 0; index < spec.entries.length; index += 1) {
          const entry = spec.entries[index];
          if (!entry.fn) continue;
          if (hidden && hidden.has(index)) continue;
          const y = entry.fn(hover.x);
          if (!Number.isFinite(y)) continue;
          const cy = sy(y);
          ctx.beginPath();
          ctx.arc(px, cy, 3.2 * Math.min(1.6, scale), 0, Math.PI * 2);
          ctx.fillStyle = entry.color;
          ctx.globalAlpha = 0.75;
          ctx.fill();
          ctx.globalAlpha = 0.4;
          ctx.beginPath();
          ctx.moveTo(px, cy);
          ctx.lineTo(px, py);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
        ctx.restore();
      }
      ctx.restore();
    }

    const styles = {
      root: {
        margin: '8px 0',
        borderRadius: '10px',
        border: '1px solid var(--dsw-alias-border-l1)',
        background: 'var(--dsw-alias-markdown-code-block)',
        overflow: 'hidden',
      },
      header: {
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        padding: '8px 10px',
        borderBottom: '1px solid var(--dsw-alias-border-l1)',
        fontSize: '12px',
        color: 'var(--dsw-alias-label-secondary)',
      },
      title: {
        fontWeight: 600,
        color: 'var(--dsw-alias-label-primary)',
      },
      hint: {
        marginLeft: 'auto',
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        flex: '0 1 auto',
        minWidth: 0,
        overflow: 'hidden',
        whiteSpace: 'nowrap',
        textOverflow: 'ellipsis',
      },
      actions: {
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        flex: '0 0 auto',
      },
      reset: {
        border: '1px solid var(--dsw-alias-border-l1)',
        background: 'var(--dsw-alias-markdown-code-block)',
        color: 'var(--dsw-alias-label-secondary)',
        borderRadius: '7px',
        padding: '2px 8px',
        fontSize: '11px',
        cursor: 'pointer',
      },
      canvas: {
        display: 'block',
        width: '100%',
        height: '280px',
        touchAction: 'none',
        cursor: 'crosshair',
      },
      readout: {
        display: 'flex',
        justifyContent: 'space-between',
        gap: '8px',
        padding: '6px 10px',
        borderTop: '1px solid var(--dsw-alias-border-l1)',
        fontSize: '11px',
        color: 'var(--dsw-alias-label-tertiary)',
        minHeight: '16px',
      },
      error: {
        padding: '6px 10px',
        fontSize: '11px',
        color: 'var(--dsw-alias-state-error-primary, #ef4444)',
        borderTop: '1px solid var(--dsw-alias-border-l1)',
        whiteSpace: 'pre-wrap',
      },
    };

    const UI_CSS = `
    .dsh-pf-actions { display: flex; align-items: center; gap: 6px; flex: 0 0 auto; }
    .dsh-pf-btn, .dsh-pf-btn:visited {
      border: 1px solid var(--dsw-alias-border-l1);
      background: var(--dsw-alias-markdown-code-block);
      color: var(--dsw-alias-label-secondary);
      border-radius: 7px;
      padding: 2px 8px;
      font-size: 11px;
      line-height: 18px;
      cursor: pointer;
      white-space: nowrap;
      font-family: inherit;
    }
    .dsh-pf-btn:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(148, 163, 184, 0.16)); color: var(--dsw-alias-label-primary); }
    .dsh-pf-btn:active { transform: translateY(0.5px); }
    .dsh-pf-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #3b82f6); outline-offset: 1px; }
    .dsh-pf-btn[disabled] { opacity: 0.45; cursor: not-allowed; }
    .dsh-pf-overlay {
      position: fixed;
      inset: 0;
      z-index: 2147483000;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      background: var(--dsw-alias-bg-mask-2, rgba(2, 6, 23, 0.66));
      backdrop-filter: blur(4px);
      -webkit-backdrop-filter: blur(4px);
    }
    .dsh-pf-panel {
      display: flex;
      flex-direction: column;
      width: min(94vw, 1680px);
      height: 90vh;
      border-radius: 14px;
      overflow: hidden;
      border: 1px solid var(--dsw-alias-border-l1);
      background: var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-base));
      box-shadow: 0 30px 90px rgba(0, 0, 0, 0.5);
    }
    .dsh-pf-panel:fullscreen { width: 100vw; height: 100vh; border-radius: 0; border: none; }
    .dsh-pf-panel-head {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 14px;
      border-bottom: 1px solid var(--dsw-alias-border-l1);
      flex: 0 0 auto;
    }
    .dsh-pf-panel-title { font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }
    .dsh-pf-panel-hint { font-size: 11px; color: var(--dsw-alias-label-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .dsh-pf-panel-head .dsh-pf-actions { margin-left: auto; }
    .dsh-pf-panel-body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
    .dsh-pf-panel-body > .dsh-pf-bar-bottom { flex: 0 0 auto; border-top: 1px solid var(--dsw-alias-border-l1); }
    .dsh-pf-bar-bottom {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 12px;
      align-items: center;
      font-size: 11px;
      color: var(--dsw-alias-label-tertiary);
    }
    .dsh-pf-legend { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; }
    .dsh-pf-legend-item {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11px;
      line-height: 18px;
      padding: 0 2px;
      border-radius: 5px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--dsw-alias-label-secondary);
      cursor: pointer;
      font-family: inherit;
    }
    .dsh-pf-legend-item:hover { border-color: var(--dsw-alias-border-l1); }
    .dsh-pf-legend-item[data-off='1'] { opacity: 0.38; text-decoration: line-through; }
    .dsh-pf-legend-item:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #3b82f6); outline-offset: 1px; }
    .dsh-pf-dot { width: 8px; height: 8px; border-radius: 999px; flex: 0 0 auto; }
    .dsh-pf-dot.square { border-radius: 2px; }
    .dsh-pf-canvas {
      display: block;
      width: 100%;
      height: 100%;
      touch-action: none;
      cursor: crosshair;
    }
    .dsh-pf-canvas:focus { outline: none; }
    .dsh-pf-canvas:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #3b82f6); outline-offset: -2px; }

    `;

    function ensureUiStyles() {
      if (typeof document === 'undefined') return;
      if (document.getElementById('dsh-plot-fence-ui-css')) return;
      const el = document.createElement('style');
      el.id = 'dsh-plot-fence-ui-css';
      el.textContent = UI_CSS;
      (document.head || document.body).appendChild(el);
    }

    let reactDomRef = null;
    function getReactDom() {
      if (reactDomRef) return reactDomRef;
      const providers = ['react-dom', 'react-dom/client'];
      for (let i = 0; i < providers.length; i += 1) {
        try {
          const mod = require(providers[i]);
          if (mod) {
            reactDomRef = mod;
            return reactDomRef;
          }
        } catch (_) { /* noop */ }
      }
      return null;
    }

    const Portals = remount();
    function remount() {
      return function Portals(props) {
        const [host] = useState(function () {
          if (typeof document === 'undefined' || !document.body) return null;
          const node = document.createElement('div');
          node.setAttribute('data-dsh-plot-fence-portal', '1');
          return node;
        });
        useEffect(function () {
          if (host && host.parentNode !== document.body) document.body.appendChild(host);
          return function () { if (host && host.parentNode) host.parentNode.removeChild(host); };
        }, [host]);
        if (!host) return null;
        const reactDom = getReactDom();
        return reactDom ? reactDom.createPortal(props.children, host) : null;
      };
    }

    function toggleBrowserFullscreen(element) {
      if (typeof document === 'undefined' || !element) return;
      const doc = document;
      const target = element;
      if (!doc.fullscreenElement) {
        try {
          const request = target.requestFullscreen && target.requestFullscreen();
          if (request && request.catch) request.catch(function () { /* noop */ });
        } catch (_) { /* noop */ }
      } else if (doc.exitFullscreen) {
        try { doc.exitFullscreen(); } catch (_) { /* noop */ }
      }
    }

    function FullscreenShell({ title, hint, onClose, actions, children }) {
      const panelRef = useRef(null);
      useEffect(function () {
        ensureUiStyles();
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return function () {
          document.body.style.overflow = previousOverflow;
          if (document.fullscreenElement && document.exitFullscreen) {
            try { document.exitFullscreen(); } catch (_) { /* noop */ }
          }
        };
      }, []);
      useEffect(function () {
        function onFullscreenChange() {
          if (!document.fullscreenElement) return;
        }
        function onKeyDown(event) {
          if (event.key === 'Escape') {
            if (document.fullscreenElement) return;
            const target = event.target;
            if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
            event.preventDefault();
            event.stopPropagation();
            if (onClose) onClose();
          }
        }
        document.addEventListener('fullscreenchange', onFullscreenChange);
        document.addEventListener('keydown', onKeyDown);
        return function () {
          document.removeEventListener('fullscreenchange', onFullscreenChange);
          document.removeEventListener('keydown', onKeyDown);
        };
      });
      const more = actions
        ? (Array.isArray(actions) ? actions : [actions])
        : [];
      return Portal({
        children: h('div', {
          className: 'dsh-pf-overlay',
        },
          h('div', {
            className: 'dsh-pf-panel',
            ref: panelRef,
          },
            h('div', { className: 'dsh-pf-panel-head' },
              h('span', { className: 'dsh-pf-panel-title' }, title),
              h('span', { className: 'dsh-pf-panel-hint' }, hint || ''),
              h('div', { className: 'dsh-pf-actions' },
                more,
                h('button', {
                  type: 'button',
                  className: 'dsh-pf-btn',
                  onClick: function () { toggleBrowserFullscreen(panelRef.current); },
                  title: '切换浏览器全屏',
                }, '浏览器全屏'),
                h('button', {
                  type: 'button',
                  className: 'dsh-pf-btn',
                  onClick: onClose,
                  title: '关闭 (Esc)',
                }, '关闭'))),
            h('div', { className: 'dsh-pf-panel-body' }, children))),
      });
    }

    function Portal(props) {
      const reactDom = getReactDom();
      if (!reactDom || typeof reactDom.createPortal !== 'function') {
        return props.children || null;
      }
      return h(Portals, null, props.children);
    }

    function Legend({ entries, hidden, onToggle, clickable }) {
      if (!entries || entries.length < 2) return null;
      return h('div', { className: 'dsh-pf-legend' },
        entries.map(function (entry, index) {
          const off = hidden && hidden.has(index);
          if (clickable) {
            return h('button', {
              key: entry.label + '-' + index,
              type: 'button',
              className: 'dsh-pf-legend-item',
              'data-off': off ? '1' : '0',
              onClick: function () { if (onToggle) onToggle(index); },
              title: off ? '点击恢复显示' : '点击隐藏这条曲线',
            },
              h('span', { className: 'dsh-pf-dot', style: { background: entry.color, opacity: 0.9 } }),
              h('span', null, entry.label));
          }
          return h('div', { key: entry.label + '-' + index, className: 'dsh-pf-legend-item', style: { cursor: 'default' } },
            h('span', { className: 'dsh-pf-dot', style: { background: entry.color, opacity: 0.9 } }),
            h('span', null, entry.label));
        }));
    }

    function clamp01(value) {
      if (!Number.isFinite(value)) return 0;
      return value < 0 ? 0 : value > 1 ? 1 : value;
    }

    function zoomViewAt(view, ax, ay, factor) {
      const w = Math.max(1e-9, view.x1 - view.x0);
      const hh = Math.max(1e-9, view.y1 - view.y0);
      const fx = clamp01(ax);
      const fy = clamp01(ay);
      const cx = view.x0 + fx * w;
      const cy = view.y1 - fy * hh;
      const nextW = Math.max(1e-6, w / factor);
      const nextH = Math.max(1e-6, hh / factor);
      return {
        x0: cx - fx * nextW,
        x1: cx + (1 - fx) * nextW,
        y0: cy - (1 - fy) * nextH,
        y1: cy + fy * nextH,
      };
    }

    function sanitizeFilename(name) {
      return String(name || 'plot').replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'plot';
    }

    function downloadUrl(url, filename) {
      if (typeof document === 'undefined') return;
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
    }

    function exportCanvasPng(canvas, filename) {
      if (!canvas || !canvas.toBlob) return;
      const width = canvas.width;
      const height = canvas.height;
      if (!width || !height) return;
      const out = document.createElement('canvas');
      out.width = width;
      out.height = height;
      const ctx = out.getContext('2d');
      if (!ctx) return;
      const computed = getComputedStyle(canvas);
      const bg = (computed.getPropertyValue('--dsw-alias-markdown-code-block') || '').trim()
        || (typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? '#141414' : '#ffffff');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(canvas, 0, 0);
      out.toBlob(function (blob) {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        downloadUrl(url, sanitizeFilename(filename) + '.png');
        setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      }, 'image/png');
    }

    function PlotFenceImpl({ code, streaming, children }) {
      const spec = useMemo(function () { return parseSpec(code); }, [code]);
      const initialView = useMemo(function () {
        const base = {
          x0: spec.view.x0,
          x1: spec.view.x1,
          y0: spec.view.y0,
          y1: spec.view.y1,
        };
        if (!Number.isFinite(base.y0) || !Number.isFinite(base.y1)) {
          const range = autoRangeY(spec);
          base.y0 = range[0];
          base.y1 = range[1];
        }
        return base;
      }, [spec]);
      const [view, setView] = useState(initialView);
      const [hover, setHover] = useState(null);
      const [hidden, setHidden] = useState(function () { return new Set(); });
      const [full, setFull] = useState(false);
      const canvasRef = useRef(null);
      const dragRef = useRef(null);
      const pointersRef = useRef(new Map());
      const pinchRef = useRef(null);
      const viewRef = useRef(view);
      const hoverRef = useRef(hover);
      const specRef = useRef(spec);
      const hiddenRef = useRef(hidden);
      const frameRef = useRef(0);
      viewRef.current = view;
      hoverRef.current = hover;
      specRef.current = spec;
      hiddenRef.current = hidden;

      function redraw() {
        if (frameRef.current) return;
        frameRef.current = window.requestAnimationFrame(function () {
          frameRef.current = 0;
          const canvas = canvasRef.current;
          if (canvas) drawPlot(canvas, specRef.current, viewRef.current, hoverRef.current, hiddenRef.current);
        });
      }

      useEffect(function () {
        ensureUiStyles();
        redraw();
        return function () {
          if (frameRef.current) {
            window.cancelAnimationFrame(frameRef.current);
            frameRef.current = 0;
          }
        };
      }, [spec, view, hover, hidden, full]);

      useEffect(function () {
        setView(initialView);
        setHover(null);
      }, [initialView]);

      useEffect(function () {
        const canvas = canvasRef.current;
        if (!canvas) return undefined;
        if (typeof ResizeObserver === 'function') {
          const observer = new ResizeObserver(function () { if (!hoverRef.current) redraw(); });
          observer.observe(canvas);
          return function () { observer.disconnect(); };
        }
        const onResize = function () { redraw(); };
        window.addEventListener('resize', onResize);
        return function () { window.removeEventListener('resize', onResize); };
      }, [full]);

      useEffect(function () {
        const canvas = canvasRef.current;
        if (!canvas) return undefined;
        function onWheel(event) {
          event.preventDefault();
          const rect = canvas.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          const ax = (event.clientX - rect.left) / rect.width;
          const ay = (event.clientY - rect.top) / rect.height;
          const factor = Math.exp(-event.deltaY * 0.0016);
          setView(function (prev) { return zoomViewAt(prev, ax, ay, factor); });
        }
        canvas.addEventListener('wheel', onWheel, { passive: false });
        return function () { canvas.removeEventListener('wheel', onWheel); };
      }, [full]);

      function pointFromEvent(event) {
        const canvas = canvasRef.current;
        if (!canvas) return null;
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        const ax = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
        const ay = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
        const current = viewRef.current;
        return {
          ax: ax,
          ay: ay,
          x: current.x0 + ax * (current.x1 - current.x0),
          y: current.y1 - ay * (current.y1 - current.y0),
        };
      }

      function pinchInfo() {
        const pts = Array.from(pointersRef.current.values());
        if (pts.length < 2) return null;
        const first = pts[0];
        const second = pts[1];
        const dx = second.x - first.x;
        const dy = second.y - first.y;
        return {
          dist: Math.hypot(dx, dy) || 1,
          mid: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
        };
      }

      function onPointerDown(event) {
        const canvas = canvasRef.current;
        if (!canvas) return;
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        if (canvas.setPointerCapture) {
          try { canvas.setPointerCapture(event.pointerId); } catch (_) { /* noop */ }
        }
        const point = pointFromEvent(event);
        pointersRef.current.set(event.pointerId, point || { x: event.clientX, y: event.clientY });
        if (pointersRef.current.size === 1) {
          dragRef.current = { x: event.clientX, y: event.clientY, view: viewRef.current };
          setHover(point);
        } else if (pointersRef.current.size === 2) {
          dragRef.current = null;
          const info = pinchInfo();
          pinchRef.current = { dist: info ? info.dist : 1, view: viewRef.current };
        }
      }

      function onPointerMove(event) {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const point = pointFromEvent(event);
        if (pointersRef.current.has(event.pointerId)) {
          pointersRef.current.set(event.pointerId, point || { x: event.clientX, y: event.clientY });
        }
        if (pointersRef.current.size === 2 && pinchRef.current) {
          const info = pinchInfo();
          if (info) {
            const base = pinchRef.current.view;
            const rect = canvas.getBoundingClientRect();
            const factor = info.dist / (pinchRef.current.dist || 1);
            const ax = rect.width ? (info.mid.x - rect.left) / rect.width : 0.5;
            const ay = rect.height ? (info.mid.y - rect.top) / rect.height : 0.5;
            setView(zoomViewAt(base, ax, ay, factor));
          }
          return;
        }
        const drag = dragRef.current;
        if (drag) {
          const rect = canvas.getBoundingClientRect();
          const sxs = (drag.view.x1 - drag.view.x0) / (rect.width || 1);
          const sys = (drag.view.y1 - drag.view.y0) / (rect.height || 1);
          const dx = (event.clientX - drag.x) * sxs;
          const dy = (event.clientY - drag.y) * sys;
          setView({
            x0: drag.view.x0 - dx,
            x1: drag.view.x1 - dx,
            y0: drag.view.y0 + dy,
            y1: drag.view.y1 + dy,
          });
          return;
        }
        setHover(point);
      }

      function endPointer(event) {
        pointersRef.current.delete(event.pointerId);
        if (pointersRef.current.size < 2) pinchRef.current = null;
        if (pointersRef.current.size === 0) dragRef.current = null;
        const canvas = canvasRef.current;
        if (canvas && canvas.releasePointerCapture) {
          try { canvas.releasePointerCapture(event.pointerId); } catch (_) { /* noop */ }
        }
      }

      function onPointerLeave(event) {
        if (event.pointerType !== 'mouse') return;
        if (dragRef.current) return;
        setHover(null);
      }

      function reset() {
        setView({
          x0: initialView.x0,
          x1: initialView.x1,
          y0: initialView.y0,
          y1: initialView.y1,
        });
        setHover(null);
      }

      function zoomCenter(factor) {
        setView(function (prev) { return zoomViewAt(prev, 0.5, 0.5, factor); });
      }

      function panBy(ax, ay) {
        setView(function (prev) {
          const dx = (prev.x1 - prev.x0) * ax;
          const dy = (prev.y1 - prev.y0) * ay;
          return {
            x0: prev.x0 + dx,
            x1: prev.x1 + dx,
            y0: prev.y0 + dy,
            y1: prev.y1 + dy,
          };
        });
      }

      function toggleSeries(index) {
        setHidden(function (prev) {
          const next = new Set(prev);
          if (next.has(index)) next.delete(index);
          else next.add(index);
          return next;
        });
      }

      function exportPng() {
        if (canvasRef.current) exportCanvasPng(canvasRef.current, spec.title || 'plot');
      }

      function onKeyDown(event) {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const step = event.shiftKey ? 0.24 : 0.06;
        let handled = true;
        switch (event.key) {
          case 'ArrowLeft': panBy(step, 0); break;
          case 'ArrowRight': panBy(-step, 0); break;
          case 'ArrowUp': panBy(0, step); break;
          case 'ArrowDown': panBy(0, -step); break;
          case '+': case '=': zoomCenter(1.2); break;
          case '-': case '_': zoomCenter(1 / 1.2); break;
          case '0': reset(); break;
          default: handled = false;
        }
        if (handled) {
          event.preventDefault();
          event.stopPropagation();
        }
      }

      if (streaming) return children;

      if (spec.entries.length === 0) {
        return h('div', { style: styles.error },
          spec.errors.length > 0 ? spec.errors.join('\n') : '没有可绘制的表达式。');
      }

      const entries = spec.entries.map(function (entry) {
        return { label: entry.label, color: entry.color };
      });
      const canvasHeight = spec.height > 0 ? spec.height : 280;
      const zoomText = 'x ' + formatTick(view.x0, 0.001) + ' … ' + formatTick(view.x1, 0.001);

      function stage(fullscreen) {
        return h('div', {
          style: fullscreen ? { position: 'relative', flex: '1 1 auto', minHeight: 0 } : { position: 'relative' },
        },
          h('canvas', {
            ref: canvasRef,
            className: 'dsh-pf-canvas',
            tabIndex: 0,
            role: 'img',
            'aria-label': '函数图像：' + (spec.title || ''),
            style: fullscreen
              ? { width: '100%', height: '100%', cursor: 'crosshair' }
              : { height: canvasHeight + 'px', cursor: 'crosshair' },
            onPointerDown: onPointerDown,
            onPointerMove: onPointerMove,
            onPointerUp: endPointer,
            onPointerCancel: endPointer,
            onPointerLeave: onPointerLeave,
            onDoubleClick: reset,
            onKeyDown: onKeyDown,
          }),
          fullscreen
            ? h('div', {
              className: 'dsh-pf-actions',
              style: { position: 'absolute', top: '8px', right: '8px' },
            },
              h('button', { type: 'button', className: 'dsh-pf-btn', onClick: function () { zoomCenter(1.25); }, title: '放大 (+)' }, '放大'),
              h('button', { type: 'button', className: 'dsh-pf-btn', onClick: function () { zoomCenter(1 / 1.25); }, title: '缩小 (−)' }, '缩小'),
              h('button', { type: 'button', className: 'dsh-pf-btn', onClick: reset, title: '复位 (0)' }, '复位'))
            : null);
      }

      const readout = h('div', {
        style: full
          ? { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', padding: '6px 12px', fontSize: '11px', color: 'var(--dsw-alias-label-tertiary)', flex: '0 0 auto' }
          : { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', padding: '6px 10px', borderTop: '1px solid var(--dsw-alias-border-l1)', fontSize: '11px', color: 'var(--dsw-alias-label-tertiary)', minHeight: '16px' },
      },
        hover
          ? h('span', null, 'x = ' + hover.x.toFixed(3) + ' · y = ' + hover.y.toFixed(3))
          : h('span', null, '悬停查看读数 · 点击图例可隐藏曲线'),
        entries.length > 1
          ? h('div', { style: { marginLeft: 'auto' } },
            h(Legend, { entries: entries, hidden: hidden, onToggle: toggleSeries, clickable: true }))
          : null,
        h('span', { style: { flex: '0 0 auto' } }, zoomText));

      const errorBar = spec.errors.length > 0
        ? h('div', { style: styles.error }, spec.errors.join('\n'))
        : null;

      if (full) {
        return h(FullscreenShell, {
          title: spec.title || '函数图像',
          hint: '滚轮缩放 · 拖拽平移 · 双击复位 · 方向键平移 · +/- 缩放 · 0 复位',
          onClose: function () { setFull(false); },
          actions: [
            h('button', { key: 'export', type: 'button', className: 'dsh-pf-btn', onClick: exportPng, title: '下载 PNG' }, '导出 PNG'),
            h('button', { key: 'reset', type: 'button', className: 'dsh-pf-btn', onClick: reset }, '复位'),
          ],
        },
          stage(true),
          readout,
          errorBar);
      }

      return h('div', { className: 'dsh-pf dsh-pf-plot', style: styles.root },
        h('div', { style: styles.header },
          h('span', { style: styles.title }, spec.title || '函数图像'),
          h('span', {
            style: {
              flex: '1 1 auto',
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              fontSize: '11px',
              color: 'var(--dsw-alias-label-tertiary)',
            },
          }, '滚轮缩放 · 拖拽平移 · 双击复位 · 点击图例隐藏曲线'),
          h('div', { className: 'dsh-pf-actions', style: { marginLeft: 'auto' } },
            h('button', { type: 'button', className: 'dsh-pf-btn', onClick: exportPng, title: '下载 PNG' }, '导出'),
            h('button', { type: 'button', className: 'dsh-pf-btn', onClick: reset }, '重置'),
            h('button', { type: 'button', className: 'dsh-pf-btn', onClick: function () { setFull(true); }, title: '全屏查看' }, '全屏'))),
        stage(false),
        readout,
        errorBar);
    }

    /* ------------------------------------------------------------------ *
     * ```flow
     * {"nodes":[{"id":"a","label":"A"}],"edges":[{"from":"a","to":"b"}]}
     * ------------------------------------------------------------------ */

    const FLOW_KIND_STYLE = {
      backend: { bg: 'rgba(94, 234, 212, 0.13)', bd: 'rgba(94, 234, 212, 0.62)' },
      frontend: { bg: 'rgba(96, 165, 250, 0.13)', bd: 'rgba(96, 165, 250, 0.62)' },
      store: { bg: 'rgba(196, 181, 253, 0.16)', bd: 'rgba(196, 181, 253, 0.68)' },
      database: { bg: 'rgba(196, 181, 253, 0.16)', bd: 'rgba(196, 181, 253, 0.68)' },
      security: { bg: 'rgba(248, 113, 113, 0.13)', bd: 'rgba(248, 113, 113, 0.62)' },
      external: { bg: 'rgba(148, 163, 184, 0.12)', bd: 'rgba(148, 163, 184, 0.55)' },
      plain: { bg: 'rgba(148, 163, 184, 0.10)', bd: 'rgba(148, 163, 184, 0.45)' },
    };
    const FLOW_NODE_W = 190;
    const FLOW_NODE_H = 58;
    let flowSeq = 0;

    function parseFlowSpec(code) {
      const text = String(code || '').trim();
      const empty = { title: '', nodes: [], edges: [], errors: [] };
      if (!text) return empty;
      let data;
      try {
        data = JSON.parse(text);
      } catch (error) {
        return { title: '', nodes: [], edges: [], errors: ['JSON 解析失败：' + (error && error.message ? error.message : error)] };
      }
      if (!data || typeof data !== 'object') return empty;
      const nodes = Array.isArray(data.nodes) ? data.nodes : [];
      const edges = Array.isArray(data.edges) ? data.edges : [];
      const errors = [];
      nodes.forEach(function (n, i) {
        if (!n || typeof n.id !== 'string') errors.push('nodes[' + i + '] 缺少字符串 id');
        else if (typeof n.label !== 'string' || !n.label) errors.push('nodes[' + i + ']（' + n.id + '）缺少 label');
      });
      edges.forEach(function (e, i) {
        if (!e || typeof e.from !== 'string' || typeof e.to !== 'string') errors.push('edges[' + i + '] 需要 from 与 to');
      });
      return {
        title: typeof data.title === 'string' ? data.title : '',
        nodes: nodes,
        edges: edges,
        errors: errors,
      };
    }

    function flowLayout(spec) {
      const byId = new Map();
      (spec.nodes || []).forEach(function (n) {
        if (n && typeof n.id === 'string' && !byId.has(n.id)) byId.set(n.id, n);
      });
      const out = new Map();
      const indeg = new Map();
      byId.forEach(function (_n, id) { out.set(id, []); indeg.set(id, 0); });
      (spec.edges || []).forEach(function (e) {
        if (!e || !byId.has(e.from) || !byId.has(e.to)) return;
        out.get(e.from).push(e.to);
        indeg.set(e.to, (indeg.get(e.to) || 0) + 1);
      });
      const level = new Map();
      const queue = [];
      byId.forEach(function (_n, id) {
        if ((indeg.get(id) || 0) === 0) { level.set(id, 0); queue.push(id); }
      });
      if (queue.length === 0 && byId.size > 0) {
        const first = byId.keys().next().value;
        level.set(first, 0);
        queue.push(first);
      }
      for (let qi = 0; qi < queue.length && qi < 4000; qi++) {
        const id = queue[qi];
        const lv = level.get(id) || 0;
        (out.get(id) || []).forEach(function (nx) {
          if ((level.get(nx) || 0) < lv + 1) {
            level.set(nx, lv + 1);
            if (queue.indexOf(nx) < 0) queue.push(nx);
          }
        });
      }
      byId.forEach(function (_n, id) { if (!level.has(id)) level.set(id, 0); });
      const columns = new Map();
      byId.forEach(function (_n, id) {
        const lv = level.get(id) || 0;
        if (!columns.has(lv)) columns.set(lv, []);
        columns.get(lv).push(id);
      });
      const gapX = 82;
      const gapY = 26;
      const pad = 26;
      const levels = Array.from(columns.keys()).sort(function (a, b) { return a - b; });
      let maxColH = FLOW_NODE_H;
      levels.forEach(function (lv) {
        const count = columns.get(lv).length;
        maxColH = Math.max(maxColH, count * FLOW_NODE_H + (count - 1) * gapY);
      });
      const height = maxColH + pad * 2;
      const placed = new Map();
      let cx = pad;
      levels.forEach(function (lv) {
        const ids = columns.get(lv);
        const colH = ids.length * FLOW_NODE_H + (ids.length - 1) * gapY;
        let cy = pad + (maxColH - colH) / 2;
        ids.forEach(function (id) {
          placed.set(id, { x: cx, y: cy });
          cy += FLOW_NODE_H + gapY;
        });
        cx += FLOW_NODE_W + gapX;
      });
      const width = Math.max(cx - gapX + pad, 320);
      const nodes = [];
      byId.forEach(function (n, id) {
        const p = placed.get(id) || { x: pad, y: pad };
        nodes.push({
          id: id,
          label: n.label == null ? id : String(n.label),
          kind: n.kind == null ? 'plain' : String(n.kind),
          note: n.note == null ? '' : String(n.note),
          x: p.x,
          y: p.y,
        });
      });
      const edges = [];
      (spec.edges || []).forEach(function (e) {
        if (!e || !placed.has(e.from) || !placed.has(e.to)) return;
        const a = placed.get(e.from);
        const b = placed.get(e.to);
        const x1 = a.x + FLOW_NODE_W;
        const y1 = a.y + FLOW_NODE_H / 2;
        const x2 = b.x;
        const y2 = b.y + FLOW_NODE_H / 2;
        let d;
        let labelX;
        let labelY;
        if (x2 >= x1 + 10) {
          const mx = (x1 + x2) / 2;
          d = 'M ' + x1 + ' ' + y1 + ' C ' + mx + ' ' + y1 + ', ' + mx + ' ' + y2 + ', ' + x2 + ' ' + y2;
          labelX = mx;
          labelY = (y1 + y2) / 2 - 7;
        } else {
          const top = Math.max(12, Math.min(a.y, b.y) - 36);
          const ax = a.x + FLOW_NODE_W / 2;
          const bx = b.x + FLOW_NODE_W / 2;
          d = 'M ' + ax + ' ' + a.y + ' C ' + ax + ' ' + top + ', ' + bx + ' ' + top + ', ' + bx + ' ' + b.y;
          labelX = (ax + bx) / 2;
          labelY = top + 3;
        }
        edges.push({
          from: e.from,
          to: e.to,
          label: e.label == null ? '' : String(e.label),
          d: d,
          labelX: labelX,
          labelY: labelY,
        });
      });
      return { width: width, height: height, nodes: nodes, edges: edges };
    }

    const FLOW_KIND_LABEL = {
      backend: '后端',
      frontend: '前端',
      store: '存储',
      database: '数据库',
      security: '安全',
      external: '外部',
      plain: '其他',
    };

    function FlowFenceImpl({ code, streaming, children }) {
      const spec = useMemo(function () { return parseFlowSpec(code); }, [code]);
      const layout = useMemo(function () { return flowLayout(spec); }, [spec]);
      const [view, setView] = useState({ x: 0, y: 0, k: 1 });
      const [hover, setHover] = useState(null);
      const [selected, setSelected] = useState(null);
      const [dragging, setDragging] = useState(false);
      const [full, setFull] = useState(false);
      const [arrowId] = useState(function () {
        flowSeq += 1;
        return 'flow-arrow-' + flowSeq;
      });
      const hostRef = useRef(null);
      const dragRef = useRef(null);
      const movedRef = useRef(false);

      function computeFit() {
        const host = hostRef.current;
        const w = host && host.clientWidth ? host.clientWidth : layout.width;
        const h = host && host.clientHeight ? host.clientHeight : layout.height;
        const inset = 18;
        const k = Math.max(0.35, Math.min(1, (w - inset * 2) / layout.width, (h - inset * 2) / layout.height));
        return {
          k: k,
          x: Math.max(inset, (w - layout.width * k) / 2),
          y: Math.max(inset, (h - layout.height * k) / 2),
        };
      }

      function applyFit() {
        movedRef.current = false;
        setView(computeFit());
      }

      function zoomBy(factor) {
        const host = hostRef.current;
        const w = host ? host.clientWidth : 0;
        const h = host ? host.clientHeight : 0;
        movedRef.current = true;
        setView(function (prev) {
          const next = Math.min(3, Math.max(0.35, prev.k * factor));
          const ratio = next / prev.k;
          return {
            x: w / 2 - (w / 2 - prev.x) * ratio,
            y: h / 2 - (h / 2 - prev.y) * ratio,
            k: next,
          };
        });
      }

      function focusNode(node) {
        const host = hostRef.current;
        if (!host) return;
        const w = host.clientWidth || 0;
        const h = host.clientHeight || 0;
        const k = 1.4;
        movedRef.current = true;
        setSelected(node.id);
        setView({
          k: k,
          x: w / 2 - (node.x + FLOW_NODE_W / 2) * k,
          y: h / 2 - (node.y + FLOW_NODE_H / 2) * k,
        });
      }

      useEffect(function () {
        const host = hostRef.current;
        if (!host) return undefined;
        applyFit();
        let observer = null;
        if (typeof ResizeObserver === 'function') {
          observer = new ResizeObserver(function () { if (!movedRef.current) applyFit(); });
          observer.observe(host);
        }
        return function () { if (observer) observer.disconnect(); };
      }, [layout, full]);

      useEffect(function () {
        const host = hostRef.current;
        if (!host) return undefined;
        function onWheel(event) {
          event.preventDefault();
          movedRef.current = true;
          const rect = host.getBoundingClientRect();
          const cx = event.clientX - rect.left;
          const cy = event.clientY - rect.top;
          setView(function (prev) {
            const next = Math.min(3, Math.max(0.35, prev.k * Math.exp(-event.deltaY * 0.0012)));
            const ratio = next / prev.k;
            return { x: cx - (cx - prev.x) * ratio, y: cy - (cy - prev.y) * ratio, k: next };
          });
        }
        host.addEventListener('wheel', onWheel, { passive: false });
        return function () { host.removeEventListener('wheel', onWheel); };
      }, [full]);

      if (streaming) return children;

      if (spec.errors.length > 0 && layout.nodes.length === 0) {
        return h('div', {
          style: {
            margin: '8px 0',
            border: '1px solid var(--dsw-alias-border-l1)',
            borderRadius: '10px',
            background: 'var(--dsw-alias-markdown-code-block)',
            padding: '10px 12px',
            fontSize: '12px',
            color: 'var(--dsw-alias-label-secondary)',
            whiteSpace: 'pre-wrap',
          },
        }, spec.errors.join('\n'));
      }

      function onPointerDown(event) {
        if (event.button !== 0) return;
        dragRef.current = { px: event.clientX, py: event.clientY, x: view.x, y: view.y };
        setDragging(true);
        if (event.currentTarget && event.currentTarget.setPointerCapture) {
          try { event.currentTarget.setPointerCapture(event.pointerId); } catch (_) { /* noop */ }
        }
      }

      function onPointerMove(event) {
        const drag = dragRef.current;
        if (!drag) return;
        movedRef.current = true;
        const dx = event.clientX - drag.px;
        const dy = event.clientY - drag.py;
        setView(function (prev) { return { x: drag.x + dx, y: drag.y + dy, k: prev.k }; });
      }

      function endDrag(event) {
        dragRef.current = null;
        setDragging(false);
        if (event && event.currentTarget && event.currentTarget.releasePointerCapture) {
          try { event.currentTarget.releasePointerCapture(event.pointerId); } catch (_) { /* noop */ }
        }
      }

      function onKeyDown(event) {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const step = event.shiftKey ? 120 : 40;
        let handled = true;
        switch (event.key) {
          case 'ArrowLeft':
            movedRef.current = true;
            setView(function (v) { return { x: v.x + step, y: v.y, k: v.k }; });
            break;
          case 'ArrowRight':
            movedRef.current = true;
            setView(function (v) { return { x: v.x - step, y: v.y, k: v.k }; });
            break;
          case 'ArrowUp':
            movedRef.current = true;
            setView(function (v) { return { x: v.x, y: v.y + step, k: v.k }; });
            break;
          case 'ArrowDown':
            movedRef.current = true;
            setView(function (v) { return { x: v.x, y: v.y - step, k: v.k }; });
            break;
          case '+': case '=':
            zoomBy(1.25);
            break;
          case '-': case '_':
            zoomBy(0.8);
            break;
          case '0': case 'f': case 'F':
            applyFit();
            break;
          case 'Escape':
            setSelected(null);
            break;
          default:
            handled = false;
        }
        if (handled) {
          event.preventDefault();
          event.stopPropagation();
        }
      }

      const activeId = selected || hover;
      const related = useMemo(function () {
        if (!activeId) return null;
        const set = new Set([activeId]);
        layout.edges.forEach(function (e) {
          if (e.from === activeId) set.add(e.to);
          if (e.to === activeId) set.add(e.from);
        });
        return set;
      }, [activeId, layout]);

      const kinds = useMemo(function () {
        const seen = [];
        layout.nodes.forEach(function (n) {
          if (seen.indexOf(n.kind) < 0) seen.push(n.kind);
        });
        return seen;
      }, [layout]);

      const nodeStyleBase = {
        position: 'absolute',
        width: FLOW_NODE_W + 'px',
        height: FLOW_NODE_H + 'px',
        boxSizing: 'border-box',
        borderRadius: '10px',
        border: '1px solid',
        padding: '8px 10px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: '2px',
        fontFamily: 'inherit',
        cursor: 'pointer',
        transition: 'box-shadow 120ms ease, border-color 120ms ease, opacity 120ms ease',
      };

      const buttonStyle = {
        width: '26px',
        height: '26px',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        border: '1px solid var(--dsw-alias-border-l1)',
        borderRadius: '7px',
        background: 'var(--dsw-alias-markdown-code-block)',
        color: 'var(--dsw-alias-label-secondary)',
        cursor: 'pointer',
        fontSize: '13px',
        lineHeight: 1,
        padding: 0,
      };

      const stage = h('div', {
        ref: hostRef,
        tabIndex: 0,
        role: 'img',
        'aria-label': (spec.title || '流程图') + '：拖拽平移，滚轮缩放，方向键移动，0 适应画布',
        style: {
          position: 'relative',
          overflow: 'hidden',
          cursor: dragging ? 'grabbing' : 'grab',
          touchAction: 'none',
          height: full ? '100%' : Math.min(460, layout.height + 24) + 'px',
          outline: 'none',
          background: 'radial-gradient(circle, rgba(148, 163, 184, 0.18) 1px, transparent 1px) 0 0 / 16px 16px',
        },
        onPointerDown: onPointerDown,
        onPointerMove: onPointerMove,
        onPointerUp: endDrag,
        onPointerCancel: endDrag,
        onDoubleClick: applyFit,
        onKeyDown: onKeyDown,
      },
        h('div', {
          style: {
            position: 'absolute',
            left: 0,
            top: 0,
            width: layout.width + 'px',
            height: layout.height + 'px',
            transform: 'translate(' + view.x + 'px, ' + view.y + 'px) scale(' + view.k + ')',
            transformOrigin: '0 0',
          },
        },
          h('svg', {
            width: layout.width,
            height: layout.height,
            style: { position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' },
          },
            h('defs', null,
              h('marker', {
                id: arrowId,
                markerWidth: 9,
                markerHeight: 9,
                refX: 7,
                refY: 4.5,
                orient: 'auto',
              }, h('path', { d: 'M0,0 L9,4.5 L0,9 z', fill: '#94a3b8' }))),
            layout.edges.map(function (e, i) {
              const touches = activeId && (e.from === activeId || e.to === activeId);
              const dimmed = related && !touches;
              return h('g', { key: 'flow-e-' + i },
                h('path', {
                  d: e.d,
                  fill: 'none',
                  stroke: touches ? 'var(--dsw-alias-brand-primary, #3b82f6)' : 'var(--dsw-alias-label-tertiary)',
                  strokeWidth: touches ? 2 : 1.3,
                  markerEnd: 'url(#' + arrowId + ')',
                  opacity: dimmed ? 0.16 : touches ? 1 : 0.7,
                }),
                e.label
                  ? h('text', {
                    x: e.labelX,
                    y: e.labelY,
                    textAnchor: 'middle',
                    fontSize: 11,
                    fill: touches ? 'var(--dsw-alias-brand-primary, #3b82f6)' : 'var(--dsw-alias-label-secondary)',
                    stroke: 'var(--dsw-alias-markdown-code-block)',
                    strokeWidth: 3,
                    paintOrder: 'stroke',
                    opacity: dimmed ? 0.16 : 1,
                  }, e.label)
                  : null);
            })),
          layout.nodes.map(function (n) {
            const kind = FLOW_KIND_STYLE[n.kind] || FLOW_KIND_STYLE.plain;
            const isActive = activeId === n.id;
            const isRelated = related && related.has(n.id);
            return h('div', {
              key: 'flow-n-' + n.id,
              title: (n.note ? n.label + ' — ' + n.note : n.label) + '（双击聚焦）',
              onPointerEnter: function () { setHover(n.id); },
              onPointerLeave: function () { setHover(null); },
              onClick: function (event) {
                event.stopPropagation();
                setSelected(function (prev) { return prev === n.id ? null : n.id; });
              },
              onDoubleClick: function (event) {
                event.stopPropagation();
                focusNode(n);
              },
              style: Object.assign({}, nodeStyleBase, {
                left: n.x + 'px',
                top: n.y + 'px',
                background: kind.bg,
                borderColor: isActive ? 'var(--dsw-alias-brand-primary, #3b82f6)' : kind.bd,
                boxShadow: isActive ? '0 0 0 2px rgba(59, 130, 246, 0.25)' : 'none',
                opacity: related && !isRelated ? 0.32 : 1,
              }),
            },
              h('div', {
                style: {
                  fontSize: '13px',
                  fontWeight: 600,
                  color: 'var(--dsw-alias-label-primary)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                },
              }, n.label),
              n.note
                ? h('div', {
                  style: {
                    fontSize: '11px',
                    color: 'var(--dsw-alias-label-tertiary)',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  },
                }, n.note)
                : null);
          })),
        h('div', {
          style: { position: 'absolute', top: '8px', right: '8px', display: 'flex', gap: '4px', zIndex: 2 },
          onPointerDown: function (event) { event.stopPropagation(); },
        },
          h('button', {
            type: 'button',
            title: '缩小 (−)',
            style: buttonStyle,
            onClick: function () { zoomBy(1 / 1.25); },
          }, '−'),
          h('button', {
            type: 'button',
            title: '放大 (+)',
            style: buttonStyle,
            onClick: function () { zoomBy(1.25); },
          }, '+'),
          h('button', {
            type: 'button',
            title: '适应画布 (0)',
            style: buttonStyle,
            onClick: applyFit,
          }, '⤢'),
          full
            ? h('button', {
              type: 'button',
              title: '退出全屏 (Esc)',
              style: buttonStyle,
              onClick: function () { setFull(false); },
            }, '✕')
            : h('button', {
              type: 'button',
              title: '全屏查看',
              style: buttonStyle,
              onClick: function () { setFull(true); },
            }, '⛶')));

      const footer = h('div', {
        className: 'dsh-pf-bar-bottom',
        style: { padding: '6px 10px' },
      },
        '节点 ' + layout.nodes.length + ' · 连线 ' + layout.edges.length,
        kinds.length > 0
          ? h('span', { className: 'dsh-pf-legend' },
            kinds.map(function (kind) {
              const kindStyle = FLOW_KIND_STYLE[kind] || FLOW_KIND_STYLE.plain;
              return h('span', { key: kind, style: { display: 'inline-flex', alignItems: 'center', gap: '4px' } },
                h('span', {
                  className: 'dsh-pf-dot square',
                  style: { background: kindStyle.bd, width: '8px', height: '8px', borderRadius: '2px' },
                }),
                h('span', null, FLOW_KIND_LABEL[kind] || kind));
            }))
          : null,
        selected
          ? h('span', null, '· 已选中「' + selected + '」，再点一次取消')
          : null,
        spec.errors.length > 0
          ? h('span', null, '· ' + spec.errors.length + ' 处格式问题')
          : null);

      if (full) {
        return h(FullscreenShell, {
          title: spec.title || '流程图',
          hint: '点击节点看关联 · 双击节点聚焦 · 滚轮缩放 · 拖拽平移 · 方向键移动 · 0 适应画布',
          onClose: function () { setFull(false); },
          actions: [
            h('button', { key: 'fit', type: 'button', className: 'dsh-pf-btn', onClick: applyFit }, '适应画布'),
          ],
        },
          h('div', { style: { position: 'relative', flex: '1 1 auto', minHeight: 0 } }, stage),
          footer);
      }

      return h('div', {
        className: 'dsh-pf dsh-pf-flow',
        style: {
          margin: '8px 0',
          border: '1px solid var(--dsw-alias-border-l1)',
          borderRadius: '10px',
          background: 'var(--dsw-alias-markdown-code-block)',
          overflow: 'hidden',
        },
      },
        h('div', {
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '8px 10px',
            borderBottom: '1px solid var(--dsw-alias-border-l1)',
            fontSize: '12px',
            color: 'var(--dsw-alias-label-secondary)',
          },
        },
          h('span', { style: { fontWeight: 600, color: 'var(--dsw-alias-label-primary)' } }, spec.title || '流程图'),
          h('span', {
            style: {
              flex: '1 1 auto',
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              fontSize: '11px',
              color: 'var(--dsw-alias-label-tertiary)',
            },
          }, '点击节点看关联 · 双击聚焦 · 滚轮缩放 · 拖拽平移'),
          h('div', { className: 'dsh-pf-actions', style: { marginLeft: 'auto' } },
            h('button', {
              type: 'button',
              className: 'dsh-pf-btn',
              onClick: function () { setFull(true); },
              title: '全屏查看',
            }, '全屏'))),
        h('div', { style: { position: 'relative' } }, stage),
        footer);
    }

    function FlowFence(props) {
      const marker = typeof window !== 'undefined' ? window.__dshPlotFence : null;
      if (marker) {
        marker.flowRenders = (marker.flowRenders || 0) + 1;
        marker.flowLastProps = {
          lang: props && props.lang,
          codeLen: props && typeof props.code === 'string' ? props.code.length : -1,
          streaming: !!(props && props.streaming),
        };
      }
      try {
        return FlowFenceImpl(props);
      } catch (error) {
        if (marker) marker.flowRenderError = String((error && error.stack) || error);
        throw error;
      }
    }

    function PlotFence(props) {
      const marker = typeof window !== 'undefined' ? window.__dshPlotFence : null;
      if (marker) {
        marker.renders = (marker.renders || 0) + 1;
        marker.lastProps = {
          lang: props && props.lang,
          codeLen: props && typeof props.code === 'string' ? props.code.length : -1,
          streaming: !!(props && props.streaming),
        };
      }
      try {
        return PlotFenceImpl(props);
      } catch (error) {
        if (marker) marker.renderError = String((error && error.stack) || error);
        throw error;
      }
    }

    // -----------------------------------------------------------------
    // Surface 5: background jobs monitor (conversation.view tab + shell.overlay).
    // Migrated from the standalone dsh-jobs-monitor plugin. The component code,
    // the styles and the dictionaries are unchanged; only the registrations and
    // the locale namespace binding moved into this factory. Everything lives in
    // one IIFE so the file's module-scope helpers stay untouched.
    // -----------------------------------------------------------------
    const JobsMonitor = (() => {
      const React = require('react')
      const { useEffect, useMemo, useRef, useState } = React
      const h = React.createElement

      /** Locale namespace of every string this plugin shows. */
      const NS = 'jobs-monitor'

      /** A live job older than this is called out as long-running. */
      const LONG_RUNNING_MS = 10 * 60 * 1000

      /**
       * A live job joins the attention list once it has been running this long.
       * Deliberately separate from {@link LONG_RUNNING_MS}: the list should pick
       * up a job after about a minute, while the badge keeps meaning "this one
       * has been running for a while".
       */
      const ATTENTION_MS = 60 * 1000

      /** One roster stream per session; this only bounds a pathological list. */
      const MAX_WATCHED_SESSIONS = 120

      /** Pointer travel, in pixels, before a press on the floating entry counts as a drag. */
      const DRAG_THRESHOLD = 4

      /** Gap, in pixels, kept between the floating entry and the viewport edge. */
      const EDGE_GAP = 8

      /** Where the dragged position of the floating entry is remembered. */
      const FLOATING_OFFSET_KEY = 'jobs-monitor.floating.offset'

      /** Stable empties so a session with nothing to show keeps one reference. */
      const NO_JOBS = Object.freeze([])
      const NO_IDS = Object.freeze([])
      const NO_MAP = Object.freeze({})

      // ---------------------------------------------------------------------
      // Locales: `zh` and `en` dictionaries registered under this plugin's
      // namespace, so every string below follows the app's language setting.
      // ---------------------------------------------------------------------
      const ZH = {
        'tab.label': '后台命令',
        'view.title': '后台命令监控',
        'view.subtitle.global': '所有会话需要关注的后台命令',
        'view.count': '{count} 个需要关注',
        'view.scope.session': '只计当前会话',
        'view.readonly': '只读汇总 · 随后台作业记录自动刷新',
        'view.open': '打开后台命令监控',
        'view.close': '关闭',
        'view.dragHint': '按住可拖动位置',
        'dock.badge': '需关注 {count}',
        'view.empty.session.title': '本会话没有需要关注的后台命令',
        'view.empty.session.hint': '只列运行超过 1 分钟或命中高风险模式的作业；完整轨迹见「轨迹」标签页。',
        'view.empty.global.title': '所有会话都没有需要关注的后台命令',
        'view.empty.global.hint': '只列运行超过 1 分钟或命中高风险模式的作业；完整轨迹见「轨迹」标签页。',
        'view.running': '运行中 {count} 个 · 只列长时间运行或高风险',
        'row.started': '开始 {time}',
        'row.elapsed': '已运行 {duration}',
        'group.unowned': '未归属会话',
        'session.unknown': '会话 {id}…',
        'status.running': '运行中',
        'status.stopping': '停止中',
        'status.completed': '已完成',
        'status.killed': '已终止',
        'status.failed': '已失败',
        'badge.long': '长时间运行',
        'badge.risk': '高风险',
        'duration.hours': '{hours} 小时 {minutes} 分',
        'duration.minutes': '{minutes} 分 {seconds} 秒',
        'duration.seconds': '{seconds} 秒',
        'risk.rmRecursive': '递归删除',
        'risk.sudo': '提权执行',
        'risk.mkfs': '格式化磁盘',
        'risk.dd': '裸写块设备',
        'risk.chmod': '放开全部权限',
        'risk.gitForce': '强制推送',
        'risk.gitReset': '丢弃本地提交',
        'risk.pipeShell': '管道执行远程脚本',
        'risk.power': '关机或重启',
        'risk.kill9': '强制结束进程',
        'risk.sqlDrop': '删除数据库对象',
        'risk.publish': '发布软件包',
        'risk.docker': '批量清理容器',
      }

      const EN = {
        'tab.label': 'Jobs',
        'view.title': 'Background jobs',
        'view.subtitle.global': 'Background jobs in every session that need attention',
        'view.count': '{count} to watch',
        'view.scope.session': 'this session only',
        'view.readonly': 'Read-only summary · follows the job records',
        'view.open': 'Open the background job monitor',
        'view.close': 'Close',
        'view.dragHint': 'hold to move',
        'dock.badge': 'Needs review {count}',
        'view.empty.session.title': 'No background job in this session needs attention',
        'view.empty.session.hint': 'Only jobs running past 1 minute or matching a risk pattern are listed; the full trail stays in the Trajectory tab.',
        'view.empty.global.title': 'No background job in any session needs attention',
        'view.empty.global.hint': 'Only jobs running past 1 minute or matching a risk pattern are listed; the full trail stays in the Trajectory tab.',
        'view.running': '{count} running · long-running or high-risk only',
        'row.started': 'started {time}',
        'row.elapsed': 'elapsed {duration}',
        'group.unowned': 'Unattributed',
        'session.unknown': 'session {id}…',
        'status.running': 'running',
        'status.stopping': 'stopping',
        'status.completed': 'completed',
        'status.killed': 'killed',
        'status.failed': 'failed',
        'badge.long': 'long-running',
        'badge.risk': 'high risk',
        'duration.hours': '{hours}h {minutes}m',
        'duration.minutes': '{minutes}m {seconds}s',
        'duration.seconds': '{seconds}s',
        'risk.rmRecursive': 'recursive delete',
        'risk.sudo': 'privileged',
        'risk.mkfs': 'format disk',
        'risk.dd': 'raw device write',
        'risk.chmod': 'world-writable',
        'risk.gitForce': 'force push',
        'risk.gitReset': 'discard commits',
        'risk.pipeShell': 'remote script pipe',
        'risk.power': 'power state',
        'risk.kill9': 'force kill',
        'risk.sqlDrop': 'drop database object',
        'risk.publish': 'publish package',
        'risk.docker': 'bulk cleanup',
      }

      // ---------------------------------------------------------------------
      // Risk detection: a heuristic over the job's own label text. It never
      // blocks anything — it only adds a badge so a destructive command standing
      // in the list is easy to notice.
      // ---------------------------------------------------------------------
      const RISK_RULES = [
        { key: 'risk.rmRecursive', pattern: /\brm\s+(?:-[A-Za-z]*[rR][A-Za-z]*\s+|--recursive\s+)/u },
        { key: 'risk.sudo', pattern: /\bsudo\b/u },
        { key: 'risk.mkfs', pattern: /\bmkfs(?:\.[a-z0-9]+)?\b/u },
        { key: 'risk.dd', pattern: /\bdd\b[^\n]*\bof=\/dev\//u },
        { key: 'risk.chmod', pattern: /\bchmod\s+(?:-[A-Za-z]+\s+)*0?777\b/u },
        { key: 'risk.gitForce', pattern: /\bgit\s+push\b[^\n]*(?:--force(?:-with-lease)?\b|\s-f\b)/u },
        { key: 'risk.gitReset', pattern: /\bgit\s+reset\s+--hard\b/u },
        { key: 'risk.pipeShell', pattern: /\b(?:curl|wget)\b[^\n|;]*\|\s*(?:sudo\s+)?(?:ba|z|k)?sh\b/u },
        { key: 'risk.power', pattern: /\b(?:shutdown|reboot|halt|poweroff)\b/u },
        { key: 'risk.kill9', pattern: /\b(?:kill|pkill|killall)\s+-9\b/u },
        { key: 'risk.sqlDrop', pattern: /\b(?:DROP|TRUNCATE)\s+(?:TABLE|DATABASE|SCHEMA)\b/iu },
        { key: 'risk.publish', pattern: /\b(?:npm|pnpm|yarn)\s+publish\b/u },
        { key: 'risk.docker', pattern: /\b(?:docker|podman)\s+(?:system\s+prune|rm\s+-f)\b/u },
      ]

      // ---------------------------------------------------------------------
      // Theme tokens. Every color, radius and shadow comes from the app theme so
      // both light and dark themes work without a stylesheet.
      // ---------------------------------------------------------------------
      const T = {
        text: 'var(--dsw-alias-label-primary)',
        secondary: 'var(--dsw-alias-label-secondary)',
        tertiary: 'var(--dsw-alias-label-tertiary)',
        caption: 'var(--dsw-alias-label-caption)',
        onColor: 'var(--dsw-alias-label-on-color)',
        border: 'var(--dsw-alias-border-l1)',
        borderStrong: 'var(--dsw-alias-border-l2)',
        surface: 'var(--dsw-alias-bg-overlay)',
        menu: 'var(--dsw-specific-menu)',
        base: 'var(--dsw-alias-bg-base)',
        hover: 'var(--dsw-alias-interactive-bg-hover)',
        warn: 'var(--dsw-alias-state-warn-primary)',
        business: 'var(--dsw-alias-state-business-primary)',
        warnLabel: 'var(--dsw-alias-state-warn-label)',
        error: 'var(--dsw-alias-state-error-primary)',
        success: 'var(--dsw-alias-state-success-primary)',
        idle: 'var(--dsw-alias-state-idle-primary)',
        fill: 'var(--dsw-alias-fill-l1)',
        elevation: 'var(--dsw-elevation-prominent)',
        blur: 'var(--dsw-menu-backdrop-filter)',
        radiusSm: 'var(--dsw-radius-sm)',
        radiusMd: 'var(--dsw-radius-md)',
        radiusLg: 'var(--dsw-radius-lg)',
        fontCode: 'var(--ds-font-family-code)',
        fontText: 'var(--dsw-font-family)',
      }

      /** Primary UI text size, following the app's content font size setting. */
      const FONT = 'var(--dsh-content-font-size, 14px)'
      /** Secondary line size: one step under the primary size, never below 12px. */
      const FONT_SMALL = 'max(12px, calc(var(--dsh-content-font-size, 14px) - 2px))'

      const S = {
        view: {
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
          height: '100%',
          minHeight: 0,
          padding: '14px 18px 18px',
          boxSizing: 'border-box',
          fontFamily: T.fontText,
          color: T.text,
        },
        viewHeader: {
          display: 'flex',
          alignItems: 'baseline',
          gap: '8px',
          flexWrap: 'wrap',
          flex: '0 0 auto',
        },
        viewTitle: { fontSize: FONT, fontWeight: 600 },
        count: {
          fontSize: FONT_SMALL,
          color: T.secondary,
          fontVariantNumeric: 'tabular-nums',
        },
        scope: {
          fontSize: FONT_SMALL,
          color: T.caption,
          padding: '1px 7px',
          borderRadius: '999px',
          border: `1px solid ${T.borderStrong}`,
          background: T.fill,
        },
        spacer: { flex: '1 1 auto' },
        readonly: { fontSize: FONT_SMALL, color: T.caption },
        list: {
          listStyle: 'none',
          margin: 0,
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          overflowY: 'auto',
          minHeight: 0,
          flex: '1 1 auto',
        },
        row: {
          display: 'flex',
          alignItems: 'flex-start',
          gap: '9px',
          padding: '8px 10px',
          borderRadius: T.radiusSm,
          background: T.fill,
          border: `1px solid ${T.border}`,
        },
        rowMain: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0, flex: '1 1 auto' },
        command: {
          fontFamily: T.fontCode,
          fontSize: 'calc(var(--dsh-code-font-size, 11px) + 1px)',
          lineHeight: '18px',
          color: T.text,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        },
        meta: {
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          flexWrap: 'wrap',
          fontSize: FONT_SMALL,
          color: T.tertiary,
          lineHeight: '17px',
        },
        metaText: { whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
        kind: {
          fontFamily: T.fontCode,
          fontSize: FONT_SMALL,
          color: T.secondary,
          padding: '0 5px',
          borderRadius: '4px',
          background: T.base,
          border: `1px solid ${T.borderStrong}`,
        },
        dot: { width: '8px', height: '8px', borderRadius: '999px', marginTop: '5px', flex: '0 0 auto' },
        badge: {
          fontSize: '11px',
          lineHeight: '16px',
          padding: '0 6px',
          borderRadius: '999px',
          whiteSpace: 'nowrap',
          border: '1px solid transparent',
        },
        empty: {
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '6px',
          textAlign: 'center',
          color: T.secondary,
          padding: '18px 16px',
        },
        emptyFill: { flex: '1 1 auto', minHeight: '160px' },
        emptyIcon: { color: T.caption, opacity: 0.9, marginBottom: '2px' },
        emptyTitle: { fontSize: FONT, fontWeight: 500, color: T.secondary },
        emptyHint: { fontSize: FONT_SMALL, color: T.caption, maxWidth: '42ch' },
        floatRoot: {
          position: 'absolute',
          right: '20px',
          bottom: '16px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-end',
          gap: '8px',
          zIndex: 1,
        },
        fab: {
          position: 'relative',
          width: '42px',
          height: '42px',
          display: 'grid',
          placeItems: 'center',
          padding: 0,
          borderRadius: '14px',
          cursor: 'grab',
          touchAction: 'none',
          userSelect: 'none',
          color: T.text,
          background: T.surface,
          border: `1px solid ${T.borderStrong}`,
          boxShadow: T.elevation,
          backdropFilter: T.blur,
          transition: 'background 120ms ease, transform 120ms ease',
        },
        fabBadge: {
          position: 'absolute',
          top: '-5px',
          right: '-5px',
          minWidth: '18px',
          height: '18px',
          padding: '0 4px',
          boxSizing: 'border-box',
          display: 'grid',
          placeItems: 'center',
          borderRadius: '999px',
          background: T.warn,
          color: T.onColor,
          border: `2px solid ${T.base}`,
          fontSize: '11px',
          fontWeight: 600,
          fontVariantNumeric: 'tabular-nums',
        },
        panel: {
          width: '400px',
          maxWidth: 'calc(100vw - 48px)',
          maxHeight: 'min(60vh, 520px)',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: T.radiusMd,
          background: T.menu,
          border: `1px solid ${T.borderStrong}`,
          boxShadow: T.elevation,
          backdropFilter: T.blur,
          overflow: 'hidden',
          fontFamily: T.fontText,
          color: T.text,
        },
        panelHeader: {
          display: 'flex',
          alignItems: 'flex-start',
          gap: '8px',
          padding: '10px 10px 8px 12px',
          borderBottom: `1px solid ${T.border}`,
          flex: '0 0 auto',
        },
        panelTitleBox: { display: 'flex', flexDirection: 'column', gap: '1px', minWidth: 0, flex: '1 1 auto' },
        panelTitle: { fontSize: FONT, fontWeight: 600 },
        panelSub: { fontSize: FONT_SMALL, color: T.caption },
        iconButton: {
          flex: '0 0 auto',
          width: '24px',
          height: '24px',
          display: 'grid',
          placeItems: 'center',
          padding: 0,
          border: 'none',
          borderRadius: T.radiusSm,
          background: 'transparent',
          color: T.tertiary,
          cursor: 'pointer',
          fontSize: '15px',
          lineHeight: 1,
        },
        panelBody: {
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
          padding: '10px 12px',
          overflowY: 'auto',
          minHeight: 0,
          flex: '1 1 auto',
        },
        group: { display: 'flex', flexDirection: 'column', gap: '6px' },
        groupHeader: { display: 'flex', alignItems: 'baseline', gap: '6px' },
        groupTitle: {
          fontSize: FONT_SMALL,
          fontWeight: 600,
          color: T.secondary,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        },
        groupCount: { fontSize: FONT_SMALL, color: T.caption, fontVariantNumeric: 'tabular-nums' },
        panelFooter: {
          flex: '0 0 auto',
          padding: '6px 12px 8px',
          borderTop: `1px solid ${T.border}`,
          fontSize: FONT_SMALL,
          color: T.caption,
        },
        context: { fontSize: FONT_SMALL, color: T.caption, padding: '0 0 6px' },
      }

      // ---------------------------------------------------------------------
      // Pure helpers
      // ---------------------------------------------------------------------

      /**
       * Whether the job is still taking system resources.
       * @param job - one roster row.
       * @returns true for running and stopping.
       */
      function isLive(job) {
        return job.status === 'running' || job.status === 'stopping'
      }

      /**
       * Status dot color for one job status.
       * @param status - the registry status.
       * @returns a CSS color value.
       */
      function dotColor(status) {
        switch (status) {
          case 'running': return T.success
          case 'stopping': return T.warn
          case 'failed': return T.error
          case 'killed': return T.warn
          default: return T.idle
        }
      }

      /**
       * Locale key of one job status.
       * @param status - the registry status.
       * @returns the dictionary key.
       */
      function statusKey(status) {
        switch (status) {
          case 'running': return 'status.running'
          case 'stopping': return 'status.stopping'
          case 'failed': return 'status.failed'
          case 'killed': return 'status.killed'
          default: return 'status.completed'
        }
      }

      /**
       * Collapse a possibly multi-line label into one display line.
       * @param text - the registry label.
       * @returns the label with runs of whitespace collapsed.
       */
      function oneLine(text) {
        return String(text ?? '').replace(/\s+/gu, ' ').trim()
      }

      /**
       * Local wall clock of one instant.
       * @param ms - epoch milliseconds.
       * @returns `HH:MM:SS`, or `MM-DD HH:MM` when the instant is not today.
       */
      function formatStart(ms) {
        const date = new Date(ms)
        const pad = (value) => String(value).padStart(2, '0')
        const today = new Date()
        const sameDay = date.getFullYear() === today.getFullYear()
          && date.getMonth() === today.getMonth()
          && date.getDate() === today.getDate()
        const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`
        return sameDay ? `${clock}:${pad(date.getSeconds())}` : `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${clock}`
      }

      /**
       * Human elapsed duration in the active language.
       * @param ms - elapsed milliseconds.
       * @param t - namespace translator.
       * @returns the localized duration.
       */
      function formatDuration(ms, t) {
        const total = Math.max(0, Math.floor(ms / 1000))
        const hours = Math.floor(total / 3600)
        const minutes = Math.floor((total % 3600) / 60)
        const seconds = total % 60
        if (hours > 0) return t('duration.hours', { hours, minutes })
        if (minutes > 0) return t('duration.minutes', { minutes, seconds })
        return t('duration.seconds', { seconds })
      }

      /**
       * Clamp one number into an interval; an inverted interval collapses to its
       * lower end instead of throwing.
       * @param value - the number to clamp.
       * @param low - the smallest allowed value.
       * @param high - the largest allowed value.
       * @returns the clamped number.
       */
      function clamp(value, low, high) {
        if (high < low) return low
        return Math.min(Math.max(value, low), high)
      }

      /**
       * Keep the floating entry inside the viewport.
       *
       * The entry rests against the bottom-right corner (`right: 20px;
       * bottom: 16px`), so its 42px button must stay inside the viewport edge
       * gap once the remembered offset is applied.
       * @param offset - `dx`/`dy` translation of the entry.
       * @returns the offset pulled back inside the viewport.
       */
      function clampFloatingOffset(offset) {
        const width = typeof window === 'undefined' ? 1024 : window.innerWidth
        const height = typeof window === 'undefined' ? 768 : window.innerHeight
        return {
          dx: clamp(offset.dx, 70 - width, EDGE_GAP + 4),
          dy: clamp(offset.dy, 66 - height, EDGE_GAP),
        }
      }

      /**
       * Read the remembered floating position; unreadable storage falls back to
       * the default bottom-right corner.
       * @returns the stored, viewport-clamped offset.
       */
      function readFloatingOffset() {
        try {
          const raw = window.localStorage.getItem(FLOATING_OFFSET_KEY)
          if (raw === null) return { dx: 0, dy: 0 }
          const parsed = JSON.parse(raw)
          const dx = Number(parsed?.dx)
          const dy = Number(parsed?.dy)
          if (!Number.isFinite(dx) || !Number.isFinite(dy)) return { dx: 0, dy: 0 }
          return clampFloatingOffset({ dx, dy })
        } catch {
          return { dx: 0, dy: 0 }
        }
      }

      /**
       * Remember the floating position for the next page load.
       * @param offset - the offset to store.
       */
      function storeFloatingOffset(offset) {
        try {
          window.localStorage.setItem(FLOATING_OFFSET_KEY, JSON.stringify(offset))
        } catch {
          // A full or disabled storage only costs the remembered position.
        }
      }

      /**
       * Heuristic risk keys for one job's label text. Only shell-like producers
       * carry a command line, so other kinds report no risk.
       * @param job - one roster row.
       * @returns matched locale keys, in rule order.
       */
      function riskKeys(job) {
        if (job.kind !== 'bash' && job.kind !== 'terminal') return NO_JOBS
        const text = job.label
        const keys = []
        for (const rule of RISK_RULES) {
          if (rule.pattern.test(text)) keys.push(rule.key)
        }
        return keys
      }

      /**
       * Live jobs of the given sessions, deduplicated by job id.
       *
       * A session roster also carries every unowned job, so the same row can
       * arrive from several rosters; the first roster that delivered it wins.
       * `owner` decides the attribution, and a job the registry left unowned is
       * kept in its own group rather than credited to whichever session happened
       * to list it first.
       * @param rows - the client jobs snapshot's per-session rosters.
       * @param sessionIds - the sessions whose rosters are being mirrored.
       * @returns one `{ job, sessionId }` entry per live job, oldest first.
       */
      function collectLive(rows, sessionIds) {
        const seen = new Map()
        for (const sessionId of sessionIds) {
          const list = rows[sessionId]
          if (list === undefined) continue
          for (const job of list) {
            if (!isLive(job)) continue
            const key = String(job.id)
            if (seen.has(key)) continue
            seen.set(key, { job, sessionId: job.owner === undefined ? '' : String(job.owner) })
          }
        }
        return [...seen.values()].sort((left, right) => left.job.startedAt - right.job.startedAt)
      }

      /**
       * Whether one live job deserves a place in the attention list.
       * @param job - one roster row.
       * @param now - the current epoch milliseconds.
       * @returns true for a job past the attention mark or matching a risk rule.
       */
      function needsAttention(job, now) {
        return riskKeys(job).length > 0 || now - job.startedAt >= ATTENTION_MS
      }

      /**
       * Order the attention list: high-risk first, then longest-running first.
       * @param left - one job entry.
       * @param right - the other job entry.
       * @returns the comparator result.
       */
      function compareAttention(left, right) {
        const riskDelta = riskKeys(right.job).length - riskKeys(left.job).length
        if (riskDelta !== 0) return riskDelta
        return left.job.startedAt - right.job.startedAt
      }

      /**
       * Group collected jobs by owning session, oldest session first.
       * @param items - the output of {@link collectLive}.
       * @returns one entry per session, in start order.
       */
      function groupBySession(items) {
        const groups = new Map()
        for (const item of items) {
          const group = groups.get(item.sessionId)
          if (group === undefined) groups.set(item.sessionId, { sessionId: item.sessionId, items: [item] })
          else group.items.push(item)
        }
        return [...groups.values()].sort((left, right) => left.items[0].job.startedAt - right.items[0].job.startedAt)
      }

      /**
       * Display label of one session.
       * @param sessionId - the session's id.
       * @param byId - the session list's summary rows.
       * @param t - namespace translator.
       * @returns the session title, or a shortened id when the session is unlisted.
       */
      function sessionLabel(sessionId, byId, t) {
        const summary = byId[sessionId]
        const title = summary === undefined ? undefined : summary.displayTitle ?? summary.title
        if (typeof title === 'string' && title.trim() !== '') return title.trim()
        if (sessionId === undefined || sessionId === '') return t('group.unowned')
        return t('session.unknown', { id: String(sessionId).slice(0, 8) })
      }

      /**
       * A clock sample that only runs while something is visibly moving.
       * @param active - whether a live row is on screen.
       * @returns the current epoch milliseconds.
       */
      function useTicker(active) {
        const [now, setNow] = useState(() => Date.now())
        useEffect(() => {
          if (!active) return undefined
          setNow(Date.now())
          const timer = setInterval(() => { setNow(Date.now()) }, 1_000)
          return () => { clearInterval(timer) }
        }, [active])
        return now
      }

      /**
       * Mirror one session's roster while this component is mounted.
       * @param watchRows - the client job controller's reference-counted watcher.
       * @param sessionId - the session to mirror.
       */
      function useSessionRoster(watchRows, sessionId) {
        useEffect(() => {
          if (sessionId === undefined) return undefined
          return watchRows(sessionId)
        }, [sessionId, watchRows])
      }

      // ---------------------------------------------------------------------
      // Presentational pieces
      // ---------------------------------------------------------------------

      /**
       * The monitor glyph: a terminal window with a prompt.
       * @param props - size and extra style.
       * @returns the SVG element.
       */
      function Glyph({ size = 18, style }) {
        return h('svg', {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          style,
          'aria-hidden': true,
          focusable: false,
        },
          h('rect', { x: 3, y: 4, width: 18, height: 13, rx: 2.5 }),
          h('path', { d: 'M7 8.6l2.8 2-2.8 2' }),
          h('path', { d: 'M12.2 12.6h4.6' }),
          h('path', { d: 'M12 17v3' }),
          h('path', { d: 'M9 20h6' }),
        )
      }

      /**
       * One small status pill.
       * @param props - tone, label, and optional title.
       * @returns the badge element.
       */
      function Badge({ tone, label, title }) {
        const color = tone === 'error' ? T.error : tone === 'warn' ? T.warnLabel : T.secondary
        return h('span', {
          style: {
            ...S.badge,
            color,
            borderColor: `color-mix(in srgb, ${color} 40%, transparent)`,
            background: `color-mix(in srgb, ${color} 12%, transparent)`,
          },
          title: title ?? label,
        }, label)
      }

      /**
       * One job row: command, owning session (when asked), start time, elapsed
       * time, and the long-running / high-risk marks.
       * @param props - the job, the clock sample, and the translator.
       * @returns the list item.
       */
      function JobRow({ job, now, t, showSession, sessionLabelText }) {
        const live = isLive(job)
        const elapsed = (live ? now : (job.finishedAt ?? job.startedAt)) - job.startedAt
        const duration = formatDuration(elapsed, t)
        const longRunning = live && elapsed >= LONG_RUNNING_MS
        const risks = riskKeys(job)
        const detail = job.progress ?? job.detail
        return h('li', { style: S.row },
          h('span', {
            style: { ...S.dot, background: dotColor(job.status) },
            title: t(statusKey(job.status)),
            'aria-hidden': true,
          }),
          h('div', { style: S.rowMain },
            h('div', { style: S.command, title: job.label }, oneLine(job.label)),
            h('div', { style: S.meta },
              h('span', { style: S.kind, title: job.kind }, job.kind),
              showSession && sessionLabelText !== undefined
                ? h('span', { style: { ...S.metaText, maxWidth: '16ch', overflow: 'hidden', textOverflow: 'ellipsis' }, title: sessionLabelText },
                  sessionLabelText)
                : null,
              h('span', { style: S.metaText }, t('row.started', { time: formatStart(job.startedAt) })),
              h('span', { style: S.metaText }, t('row.elapsed', { duration })),
              detail !== undefined ? h('span', { style: S.metaText }, detail) : null,
              longRunning ? h(Badge, { tone: 'warn', label: t('badge.long') }) : null,
              risks.length > 0
                ? h(Badge, {
                  tone: 'error',
                  label: `${t('badge.risk')} · ${risks.map((key) => t(key)).join(' / ')}`,
                  title: risks.map((key) => t(key)).join(' / '),
                })
                : null,
            ),
          ),
        )
      }

      /**
       * Centered empty or informational state.
       * @param props - title, hint, and optional layout override.
       * @returns the state element.
       */
      function EmptyState({ title, hint, style }) {
        return h('div', { style: { ...S.empty, ...style } },
          h(Glyph, { size: 26, style: S.emptyIcon }),
          h('div', { style: S.emptyTitle }, title),
          h('div', { style: S.emptyHint }, hint),
        )
      }

      // ---------------------------------------------------------------------
      // Surface 1: the conversation tab (this session only)
      // ---------------------------------------------------------------------

      /**
       * `conversation.view` body: the current session's live background jobs.
       * @param props - the slot's runtime currency, the jobs hook, and the roster watcher.
       * @returns the tab body.
       */
      function SessionJobsView({ sessionId, focusSessionId, useJobs, watchRows, t }) {
        const boundSessionId = focusSessionId ?? sessionId
        useSessionRoster(watchRows, boundSessionId)
        const jobs = useJobs((state) => state.rows[boundSessionId]) ?? NO_JOBS
        // The roster also carries jobs owned by no session; this tab is scoped to
        // the session it belongs to, so those rows stay in the global panel.
        const live = useMemo(
          () => jobs
            .filter((job) => isLive(job) && String(job.owner) === String(boundSessionId))
            .sort((left, right) => left.startedAt - right.startedAt),
          [jobs, boundSessionId],
        )
        const now = useTicker(live.length > 0)
        // The attention list follows the clock as well: a job that crosses the
        // ten-minute mark joins it without any roster change.
        const attention = useMemo(
          () => live.filter((job) => needsAttention(job, now)).sort(compareAttention),
          [live, now],
        )
        if (attention.length === 0) {
          return h('div', { style: S.view },
            h(EmptyState, {
              style: S.emptyFill,
              title: t('view.empty.session.title'),
              hint: t('view.empty.session.hint'),
            }),
            h('div', { style: S.context }, t('view.running', { count: live.length })),
          )
        }
        return h('div', { style: S.view },
          h('div', { style: S.viewHeader },
            h('span', { style: S.viewTitle }, t('view.title')),
            h('span', { style: S.count }, t('view.count', { count: attention.length })),
            h('span', { style: S.scope }, t('view.scope.session')),
            h('span', { style: S.spacer }),
            h('span', { style: S.readonly }, t('view.readonly')),
          ),
          h('div', { style: S.context }, t('view.running', { count: live.length })),
          h('ul', { style: S.list }, attention.map((job) => h(JobRow, { key: String(job.id), job, now, t }))),
        )
      }

      // Plugin
      // ---------------------------------------------------------------------
      /**
       * Model behind the merged dock: every watched session's roster, the live
       * rows and the ones needing attention. It owns the roster subscriptions so
       * the dock shell stays a plain view.
       * @param props - the jobs and sessions hooks, the roster watcher, and whether
       * the panel is visible (the clock only has to run then).
       * @returns the live rows, the attention rows, their session groups, the
       * session index and the current clock.
       */
      function useJobsModel({ useJobs, useSessions, watchRows, active }) {
        const ids = useSessions((state) => state.ids) ?? NO_IDS
        const byId = useSessions((state) => state.byId) ?? NO_MAP
        const rows = useJobs((state) => state.rows) ?? NO_MAP
        const watchedIds = useMemo(() => ids.slice(0, MAX_WATCHED_SESSIONS), [ids])
        const watchKey = useMemo(() => watchedIds.join('\u0000'), [watchedIds])

        // One reference-counted roster per session; the key re-runs the effect
        // only when the watched set itself changes.
        useEffect(() => {
          const stops = watchedIds.map((id) => watchRows(id))
          return () => { for (const stop of stops) stop() }
        }, [watchKey, watchRows])

        const items = useMemo(() => collectLive(rows, watchedIds), [rows, watchedIds])
        const now = useTicker(Boolean(active) && items.length > 0)
        const attention = useMemo(
          () => items.filter(({ job }) => needsAttention(job, now)).sort(compareAttention),
          [items, now],
        )
        const groups = useMemo(() => groupBySession(attention), [attention])
        return { items, attention, groups, byId, now }
      }

      /**
       * The jobs half of the dock panel: attention rows grouped by session, or
       * the settled empty state.
       * @param props - the model slices, the session index and the translator.
       * @returns the list body.
       */
      function JobsList({ items, attention, groups, byId, now, t }) {
        if (attention.length === 0) {
          return h(React.Fragment, null,
            h('div', { style: S.context }, t('view.running', { count: items.length })),
            h(EmptyState, { title: t('view.empty.global.title'), hint: t('view.empty.global.hint') }),
          )
        }
        return h(React.Fragment, null,
          h('div', { style: S.context }, t('view.running', { count: items.length })),
          groups.map((group) => h('div', { key: group.sessionId, style: S.group },
            h('div', { style: S.groupHeader },
              h('span', { style: S.groupTitle, title: group.sessionId },
                sessionLabel(group.sessionId, byId, t)),
              h('span', { style: S.groupCount }, String(group.items.length)),
            ),
            h('ul', { style: S.list },
              group.items.map(({ job }) => h(JobRow, { key: String(job.id), job, now, t }))),
          )),
        )
      }

      return { NS, ZH, EN, SessionJobsView, JobsList, useJobsModel, Style: S }
    })()

    // -----------------------------------------------------------------
    // Surface 7: the merged dock — active sessions + background jobs.
    // One floating entry, one panel, two collapsible sections. The panel stays
    // open until its own toggle (or Escape) closes it, so a stray click on the
    // page never dismisses it.
    // -----------------------------------------------------------------
    const DOCK_ROOT_STYLE = {
      position: 'fixed',
      right: 16,
      bottom: 96,
      zIndex: 1200,
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'flex-end',
      gap: 8,
      fontFamily: T.font,
    }

    const DOCK_FAB_STYLE = Object.assign({}, JobsMonitor.Style.fab, { cursor: 'pointer' })

    const DOCK_FAB_BADGE = {
      position: 'absolute',
      top: -5,
      right: -5,
      minWidth: 18,
      height: 18,
      padding: '0 4px',
      boxSizing: 'border-box',
      display: 'grid',
      placeItems: 'center',
      borderRadius: 999,
      background: T.warn,
      color: T.warnLabel,
      border: `2px solid ${T.base}`,
      fontSize: 11,
      fontWeight: 600,
      fontVariantNumeric: 'tabular-nums',
    }

    const DOCK_RUNNING_DOT = {
      position: 'absolute',
      bottom: -2,
      left: -2,
      width: 9,
      height: 9,
      borderRadius: '50%',
      background: T.success,
      border: `2px solid ${T.surface}`,
    }

    function DockBadge({ color, text }) {
      return h(
        'span',
        {
          title: text,
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            fontSize: 11,
            color: T.secondary,
            fontFamily: T.fontCode,
            whiteSpace: 'nowrap',
          },
        },
        h('span', { style: { width: 6, height: 6, borderRadius: '50%', background: color } }),
        text,
      )
    }

    function DockSection({ title, count, collapsed, onToggle, children }) {
      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
        h(
          'button',
          {
            type: 'button',
            onClick: onToggle,
            'aria-expanded': !collapsed,
            style: {
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              width: '100%',
              padding: '4px 2px',
              border: 'none',
              borderRadius: T.radiusSm,
              background: 'transparent',
              color: T.secondary,
              fontSize: FONT_SMALL,
              fontWeight: 600,
              fontFamily: T.font,
              textAlign: 'left',
              cursor: 'pointer',
            },
          },
          h(
            'svg',
            {
              width: 12,
              height: 12,
              viewBox: '0 0 12 12',
              fill: 'none',
              'aria-hidden': 'true',
              style: {
                transition: 'transform 120ms ease',
                transform: collapsed ? 'rotate(-90deg)' : 'none',
              },
            },
            h('path', {
              d: 'M3 4.5l3 3 3-3',
              stroke: 'currentColor',
              strokeWidth: 1.4,
              strokeLinecap: 'round',
              strokeLinejoin: 'round',
            }),
          ),
          h('span', null, title),
          count > 0 && h('span', { style: { color: T.tertiary, fontVariantNumeric: 'tabular-nums' } }, String(count)),
        ),
        !collapsed && children,
      )
    }

    function ToolkitDock({ useSessions, useSessionStatus, openSession, useJobs, watchRows, t, jt, flags }) {
      const S = JobsMonitor.Style
      const tr = typeof t === 'function' ? t : (key) => key
      const jtr = typeof jt === 'function' ? jt : (key) => key
      const [open, setOpen] = useState(false)
      const [collapsed, setCollapsed] = useState({ sessions: false, jobs: false })
      const ids = useSessions((state) => state.ids) ?? EMPTY_IDS
      const byId = useSessions((state) => state.byId) ?? EMPTY_MAP
      const status = useSessionStatus ? useSessionStatus((state) => state) ?? EMPTY_STATUS : EMPTY_STATUS
      const enabled = flags ?? { sessions: true, jobs: true }
      const jobsModel = JobsMonitor.useJobsModel({ useJobs, useSessions, watchRows, active: open })

      // Same precedence as the sidebar's own status dot: a pending interaction
      // outranks live running, and completion is the leftover reminder. Colours
      // follow the sidebar too (warning / ongoing / done), never the reverse.
      const { pending, running, done } = useMemo(() => {
        const nextPending = []
        const nextRunning = []
        const nextDone = []
        for (const id of ids) {
          const sessionStatus = status.get(id)
          const summary = byId[id]
          if (!sessionStatus || !summary || summary.blank) continue
          const item = {
            id,
            title: summary.displayTitle || summary.title || id,
            where: basename(summary.cwd),
          }
          if (sessionStatus.pendingInteraction !== undefined) nextPending.push(item)
          else if (sessionStatus.running) nextRunning.push(item)
          else if (sessionStatus.completionUnread) nextDone.push(item)
        }
        return { pending: nextPending, running: nextRunning, done: nextDone }
      }, [ids, byId, status])

      // Escape is the only outside gesture that closes the panel: it is meant to
      // stay put while the page is used.
      useEffect(() => {
        if (!open) return undefined
        const onKeyDown = (event) => {
          if (event.key === 'Escape' && !event.defaultPrevented) setOpen(false)
        }
        document.addEventListener('keydown', onKeyDown)
        return () => document.removeEventListener('keydown', onKeyDown)
      }, [open])

      const openSessionById = useCallback(
        (id) => {
          setOpen(false)
          openSession?.(id)
        },
        [openSession],
      )

      const attention = jobsModel.attention
      const waiting = pending.length + done.length
      const primaryCount = waiting > 0 ? waiting : attention.length
      const toggleSection = (key) => setCollapsed((value) => ({ ...value, [key]: !value[key] }))

      const sessionBody = h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 2 } },
        pending.length === 0 &&
          running.length === 0 &&
          done.length === 0 &&
          h('div', { style: { padding: '10px 4px', fontSize: FONT_SMALL, color: T.tertiary } }, tr('dock.empty')),
        pending.map((item) =>
          h(SessionRow, { key: item.id, item, dot: T.warn, badge: tr('dock.pending'), onOpen: openSessionById, tr }),
        ),
        pending.length > 0 &&
          (running.length > 0 || done.length > 0) &&
          h('div', { style: { height: 1, background: T.border, margin: '4px 2px' } }),
        running.map((item) =>
          h(SessionRow, { key: item.id, item, dot: T.business, badge: tr('dock.running'), onOpen: openSessionById, tr }),
        ),
        running.length > 0 &&
          done.length > 0 &&
          h('div', { style: { height: 1, background: T.border, margin: '4px 2px' } }),
        done.map((item) =>
          h(SessionRow, { key: item.id, item, dot: T.success, badge: tr('dock.done'), onOpen: openSessionById, tr }),
        ),
      )

      return h(
        'div',
        { style: DOCK_ROOT_STYLE },
        open &&
          h(
            'section',
            { style: S.panel, role: 'dialog', 'aria-label': tr('dock.title') },
            h(
              'header',
              { style: S.panelHeader },
              h('div', { style: S.panelTitleBox }, h('div', { style: S.panelTitle }, tr('dock.title'))),
              h(
                'span',
                {
                  style: {
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 10,
                    flexWrap: 'wrap',
                    justifyContent: 'flex-end',
                  },
                },
                enabled.sessions &&
                  pending.length > 0 &&
                  h(DockBadge, { color: T.warn, text: `${tr('dock.pending')} ${pending.length}` }),
                enabled.sessions &&
                  running.length > 0 &&
                  h(DockBadge, { color: T.business, text: `${tr('dock.running')} ${running.length}` }),
                enabled.sessions &&
                  done.length > 0 &&
                  h(DockBadge, { color: T.success, text: `${tr('dock.done')} ${done.length}` }),
                enabled.jobs &&
                  attention.length > 0 &&
                  h(DockBadge, { color: T.warn, text: jtr('dock.badge', { count: attention.length }) }),
              ),
              h(
                'button',
                {
                  type: 'button',
                  style: S.iconButton,
                  onClick: () => setOpen(false),
                  'aria-label': tr('dock.close'),
                  title: tr('dock.close'),
                },
                '\u00d7',
              ),
            ),
            h(
              'div',
              { style: S.panelBody },
              enabled.sessions &&
                h(
                  DockSection,
                  {
                    title: tr('dock.section.sessions'),
                    count: pending.length + running.length + done.length,
                    collapsed: collapsed.sessions,
                    onToggle: () => toggleSection('sessions'),
                  },
                  sessionBody,
                ),
              enabled.jobs &&
                h(
                  DockSection,
                  {
                    title: jtr('tab.label'),
                    count: attention.length,
                    collapsed: collapsed.jobs,
                    onToggle: () => toggleSection('jobs'),
                  },
                  h(JobsMonitor.JobsList, {
                    items: jobsModel.items,
                    attention: jobsModel.attention,
                    groups: jobsModel.groups,
                    byId: jobsModel.byId,
                    now: jobsModel.now,
                    t: jtr,
                  }),
                ),
            ),
            h('footer', { style: S.panelFooter }, jtr('view.readonly')),
          ),
        h(
          'button',
          {
            type: 'button',
            onClick: () => setOpen((value) => !value),
            'aria-expanded': open,
            'aria-haspopup': 'dialog',
            style: DOCK_FAB_STYLE,
            title: tr('dock.label'),
            'aria-label': tr('dock.label'),
          },
          h(
            'svg',
            { width: 20, height: 20, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': 'true' },
            h('path', {
              d: 'M3 4.5h14v8.2h-7.6L6 16v-3.3H3z',
              stroke: 'currentColor',
              strokeWidth: 1.3,
              strokeLinejoin: 'round',
            }),
            h('path', { d: 'M6 7.4h8M6 9.9h5', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' }),
            h('circle', { cx: 15.2, cy: 15.2, r: 2.4, fill: T.base, stroke: 'currentColor', strokeWidth: 1.3 }),
          ),
          primaryCount > 0 && h('span', { style: DOCK_FAB_BADGE }, primaryCount > 99 ? '99+' : String(primaryCount)),
          running.length > 0 && h('span', { style: DOCK_RUNNING_DOT }),
        ),
      )
    }

    // -----------------------------------------------------------------
    // Surface 6: restart / stop / hot-reload actions (dsh-restart).
    // Migrated from the standalone dsh-restart plugin. It mounts its buttons by
    // observing the shell DOM, so it needs no slot; the feature switch decides
    // whether mount() ever runs. The Node half owns the loopback routes.
    // -----------------------------------------------------------------
    const RestartClient = (() => {
var module = { exports: {} }; var exports = module.exports;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client.js
var client_exports = {};
__export(client_exports, {
  apply: () => apply,
  mount: () => mount,
  inject: () => inject
});
module.exports = __toCommonJS(client_exports);
var inject = [];
var STATUS_URL = "/api/dsh-restart/status";
var RESTART_URL = "/api/dsh-restart/restart";
var STOP_URL = "/api/dsh-restart/stop";
var HOT_URL = "/api/dsh-restart/hot";
var POLL_MS = 1200;
var CONFIG_REFRESH_MS = 15e3;
var DEFAULTS = {
  unit: "dsh-web.service",
  confirmRestart: true,
  confirmStop: true,
  showMenuRestart: true,
  showMenuStop: true,
  labelRestart: "\u91CD\u542F",
  labelStop: "\u5173\u95ED",
  showHotRestart: true,
  showSidebarHard: true,
  reloadAfter: true,
  pollTimeoutMs: 9e4
};
var SIGNED_IN_LABEL = /^(退出登录|登出|注销|sign\s*out|log\s*out|logout)$/i;
var SIGNED_OUT_LABEL = /^(登录|登入|sign\s*in|log\s*in|login)$/i;
var ICON_REFRESH = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.2 8a5.2 5.2 0 1 1-1.6-3.8"/><path d="M13.2 3.1v2.6h-2.6"/></svg>';
var ICON_POWER = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.2v5"/><path d="M4.7 4.6a4.8 4.8 0 1 0 6.6 0"/></svg>';
var ICON_HARD = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 8a6 6 0 0 1 6-6 6.5 6.5 0 0 1 4.49 1.83L14 5.33"/><path d="M14 2v3.33h-3.33"/><path d="M14 8a6 6 0 0 1-6 6 6.5 6.5 0 0 1-4.49-1.83L2 10.67"/><path d="M5.33 10.67H2v3.33"/></svg>';
var ICON_BOLT = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M8.8 1.8 3.9 9h3.2l-.9 5.2L11.9 7H8.7l.1-5.2z"/></svg>';
var state = {
  settings: { ...DEFAULTS },
  hotBusy: false,
  disposed: false
};
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
async function readStatus() {
  try {
    const response = await fetch(STATUS_URL, { method: "GET", cache: "no-store" });
    if (!response.ok) return void 0;
    return await response.json();
  } catch {
    return void 0;
  }
}
async function refreshSettings() {
  const status = await readStatus();
  if (status?.settings !== void 0) {
    state.settings = { ...DEFAULTS, ...status.settings };
  }
  return status;
}
async function postJson(url) {
  let data;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}"
    });
    try {
      data = await response.json();
    } catch {
      data = void 0;
    }
    if (!response.ok) {
      throw new Error(data?.error ?? `HTTP ${response.status}`);
    }
    return data ?? { ok: true };
  } catch (error) {
    if (error instanceof TypeError) return void 0;
    throw error;
  }
}
var toastTimer = 0;
function toast(message, tone = "info") {
  let node = document.getElementById("dsh-restart-toast");
  if (node === null) {
    node = document.createElement("div");
    node.id = "dsh-restart-toast";
    node.setAttribute("role", "status");
    node.dataset.tone = tone;
    node.style.cssText = [
      "position:fixed",
      "left:50%",
      "bottom:28px",
      "transform:translateX(-50%)",
      "z-index:10000",
      "max-width:min(520px,calc(100vw - 48px))",
      "padding:10px 16px",
      "border-radius:999px",
      "background:rgba(32,32,32,.92)",
      "color:#f5f5f5",
      "font:13px/1.45 ui-sans-serif,system-ui,sans-serif",
      "box-shadow:0 6px 24px rgba(0,0,0,.35)",
      "border:1px solid rgba(255,255,255,.12)",
      "backdrop-filter:blur(8px)",
      "text-align:center",
      "pointer-events:none"
    ].join(";");
    document.body.appendChild(node);
  }
  node.dataset.tone = tone;
  if (tone === "error") node.style.borderColor = "rgba(255,120,120,.6)";
  else node.style.borderColor = "rgba(255,255,255,.12)";
  node.textContent = message;
  node.style.display = "block";
  clearTimeout(toastTimer);
  if (tone !== "error") {
    toastTimer = setTimeout(() => {
      node.style.display = "none";
    }, 6e3);
  }
}
async function waitUntilDown(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(400);
    const status = await readStatus();
    if (status === void 0) return true;
  }
  return false;
}
async function waitUntilUp(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(POLL_MS);
    const status = await readStatus();
    if (status !== void 0) return true;
  }
  return false;
}
async function restartAction() {
  const settings = state.settings;
  if (settings.confirmRestart && !window.confirm(`\u786E\u5B9A\u91CD\u542F ${settings.unit || "DSH"} \u5417\uFF1F\u670D\u52A1\u6062\u590D\u540E\u9875\u9762\u4F1A\u81EA\u52A8\u5237\u65B0\u3002`)) {
    return;
  }
  toast("\u6B63\u5728\u91CD\u542F DSH\u2026");
  try {
    await postJson(RESTART_URL);
  } catch (error) {
    toast(`\u91CD\u542F\u8BF7\u6C42\u5931\u8D25\uFF1A${error instanceof Error ? error.message : String(error)}`, "error");
    return;
  }
  const wentDown = await waitUntilDown(Math.min(2e4, settings.pollTimeoutMs));
  if (!wentDown) {
    toast("\u670D\u52A1\u6CA1\u6709\u505C\u6B62\u54CD\u5E94\uFF0C\u8BF7\u68C0\u67E5 systemd \u5355\u5143\u540D\u6216\u6743\u9650\u3002", "error");
    return;
  }
  if (!settings.reloadAfter) {
    toast("DSH \u5DF2\u91CD\u542F\u3002");
    return;
  }
  const recovered = await waitUntilUp(settings.pollTimeoutMs);
  if (!recovered) {
    toast("\u7B49\u5F85\u8D85\u65F6\uFF1A\u8BF7\u624B\u52A8\u5237\u65B0\u9875\u9762\u3002", "error");
    return;
  }
  toast("DSH \u5DF2\u6062\u590D\uFF0C\u6B63\u5728\u5237\u65B0\u2026");
  setTimeout(() => location.reload(), 400);
}
async function stopAction() {
  const settings = state.settings;
  if (settings.confirmStop && !window.confirm(`\u4EC5\u5173\u95ED ${settings.unit || "DSH"}\uFF0C\u4E0D\u81EA\u52A8\u91CD\u542F\u3002\u786E\u5B9A\u5417\uFF1F`)) {
    return;
  }
  toast("\u6B63\u5728\u5173\u95ED DSH\u2026");
  try {
    await postJson(STOP_URL);
  } catch (error) {
    toast(`\u5173\u95ED\u8BF7\u6C42\u5931\u8D25\uFF1A${error instanceof Error ? error.message : String(error)}`, "error");
    return;
  }
  const wentDown = await waitUntilDown(Math.min(2e4, settings.pollTimeoutMs));
  toast(wentDown ? "DSH \u5DF2\u5173\u95ED\uFF0C\u53EF\u4EE5\u5173\u95ED\u6B64\u9875\u9762\u4E86\u3002" : "\u5173\u95ED\u8BF7\u6C42\u5DF2\u53D1\u9001\uFF1B\u82E5\u670D\u52A1\u4ECD\u5728\u8FD0\u884C\u8BF7\u68C0\u67E5 systemd\u3002", wentDown ? "info" : "error");
}
async function hotRestartAction() {
  if (state.hotBusy) return;
  state.hotBusy = true;
  toast("\u6B63\u5728\u70ED\u91CD\u542F\uFF08\u91CD\u8F7D\u63D2\u4EF6\u4E0E\u914D\u7F6E\uFF09\u2026");
  try {
    const result = await postJson(HOT_URL);
    const warnings = Array.isArray(result?.warnings) ? result.warnings : [];
    if (warnings.length > 0) {
      toast(`\u70ED\u91CD\u542F\u5B8C\u6210\uFF0C\u6709 ${warnings.length} \u6761\u8B66\u544A\uFF0C\u8BE6\u89C1\u670D\u52A1\u7AEF\u65E5\u5FD7\u3002`, "info");
    } else if (state.settings.reloadAfter) {
      toast("\u70ED\u91CD\u542F\u5B8C\u6210\uFF0C\u6B63\u5728\u5237\u65B0\u9875\u9762\u2026");
      setTimeout(() => location.reload(), 500);
    } else {
      toast("\u70ED\u91CD\u542F\u5B8C\u6210\u3002");
    }
  } catch (error) {
    toast(`\u70ED\u91CD\u542F\u5931\u8D25\uFF1A${error instanceof Error ? error.message : String(error)}`, "error");
  } finally {
    state.hotBusy = false;
  }
}
async function hardRefreshAction() {
  toast("\u6B63\u5728\u786C\u5237\u65B0\uFF1A\u6E05\u7A7A\u7F13\u5B58\u5E76\u91CD\u65B0\u52A0\u8F7D\u2026");
  try {
    if (typeof caches !== "undefined" && typeof caches.keys === "function") {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
  } catch {
  }
  await sleep(150);
  const url = new URL(location.href);
  url.searchParams.set("_dsh_hard", String(Date.now()));
  try {
    location.replace(url.toString());
  } catch {
    location.reload();
  }
}
function closeMenu(menu) {
  try {
    menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
  } catch {
  }
}
function leafTextSpans(button) {
  return Array.from(button.querySelectorAll("span")).filter(
    (span) => span.children.length === 0 && span.textContent.trim() !== ""
  );
}
function isAuthItem(button) {
  const text = button.textContent.trim();
  if (SIGNED_IN_LABEL.test(text) || SIGNED_OUT_LABEL.test(text)) return true;
  return leafTextSpans(button).some((span) => {
    const label = span.textContent.trim();
    return SIGNED_IN_LABEL.test(label) || SIGNED_OUT_LABEL.test(label);
  });
}
function decorateItem(clone, kind, labelText, iconSvg) {
  clone.setAttribute("data-dsh-restart-item", kind);
  const button = clone.matches('button[role="menuitem"]') ? clone : clone.querySelector('button[role="menuitem"]');
  if (button === null) return void 0;
  button.removeAttribute("aria-haspopup");
  button.removeAttribute("aria-current");
  button.removeAttribute("aria-keyshortcuts");
  button.removeAttribute("aria-disabled");
  button.disabled = false;
  const spans = Array.from(button.querySelectorAll("span"));
  const textSpan = leafTextSpans(button).at(-1);
  const iconSpan = spans.find((span) => span !== textSpan);
  if (iconSpan !== void 0) iconSpan.innerHTML = iconSvg;
  if (textSpan !== void 0) textSpan.textContent = labelText;
  else button.insertAdjacentHTML("beforeend", `<span>${labelText}</span>`);
  for (const span of spans) {
    if (span !== textSpan && span !== iconSpan) span.remove();
  }
  button.setAttribute("aria-label", labelText);
  return button;
}
function dedupeByLabel(menu) {
  const seen = /* @__PURE__ */ new Set();
  for (const button of menu.querySelectorAll('button[role="menuitem"]')) {
    const label = button.textContent.trim();
    if (label === "") continue;
    if (seen.has(label)) {
      ;
      (button.closest("[data-dsh-restart-item]") ?? button.parentElement ?? button).remove();
      continue;
    }
    seen.add(label);
  }
}
function injectMenuItems(menu) {
  if (menu.querySelector("[data-dsh-restart-item]") !== null) return;
  const buttons = Array.from(menu.querySelectorAll('button[role="menuitem"]'));
  const anchor = buttons.find((button) => isAuthItem(button));
  if (anchor === void 0) return;
  const settings = state.settings;
  let previous = anchor;
  if (settings.showMenuRestart) {
    const restartItem = menuItemClone(anchor);
    if (restartItem === void 0) return;
    const button = decorateItem(restartItem.node, "restart", settings.labelRestart, ICON_REFRESH);
    if (button !== void 0) {
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        closeMenu(menu);
        void restartAction();
      });
      restartItem.reference.after(restartItem.node);
      previous = restartItem.node;
    }
  }
  if (settings.showMenuStop) {
    const stopItem = menuItemClone(anchor);
    if (stopItem === void 0) return;
    const button = decorateItem(stopItem.node, "stop", settings.labelStop, ICON_POWER);
    if (button !== void 0) {
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        closeMenu(menu);
        void stopAction();
      });
      previous.after(stopItem.node);
    }
  }
}
function menuItemClone(anchor) {
  const wrapper = anchor.parentElement;
  const wrapsSingleItem = wrapper !== null && wrapper.getAttribute("role") !== "menu" && wrapper.querySelectorAll('button[role="menuitem"]').length === 1;
  return {
    node: wrapsSingleItem ? wrapper.cloneNode(true) : anchor.cloneNode(true),
    reference: wrapsSingleItem ? wrapper : anchor
  };
}
function ensureAccountMenu(menu) {
  if (menu.querySelector("[data-dsh-restart-item]") === null) injectMenuItems(menu);
  if (!state.settings.showMenuRestart) {
    menu.querySelectorAll('[data-dsh-restart-item="restart"]').forEach((node) => node.remove());
  }
  if (!state.settings.showMenuStop) {
    menu.querySelectorAll('[data-dsh-restart-item="stop"]').forEach((node) => node.remove());
  }
  for (const kind of ["restart", "stop"]) {
    menu.querySelectorAll(`[data-dsh-restart-item="${kind}"]`).forEach((node, index) => {
      if (index > 0) node.remove();
    });
  }
  dedupeByLabel(menu);
}
function ensureMenus() {
  const menus = Array.from(document.querySelectorAll('[role="menu"]'));
  for (const menu of menus) {
    if (menu.closest("[data-dsh-restart-item]") !== null) continue;
    const buttons = Array.from(menu.querySelectorAll('button[role="menuitem"]'));
    try {
      if (buttons.some((button) => isAuthItem(button))) ensureAccountMenu(menu);
    } catch (error) {
      console.warn("[dsh-restart] menu injection failed:", error);
    }
  }
}
var hotButton;
var hardButton;
function createSidebarButton(options) {
  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute(options.attribute, "");
  button.setAttribute("aria-label", options.label);
  button.title = options.hint;
  button.innerHTML = options.icon;
  button.style.cssText = [
    "display:inline-flex",
    "align-items:center",
    "justify-content:center",
    "flex:none",
    "width:28px",
    "height:28px",
    "padding:0",
    "border:0",
    "border-radius:6px",
    "background:transparent",
    "color:inherit",
    "opacity:.72",
    "cursor:pointer"
  ].join(";");
  button.addEventListener("mouseenter", () => {
    button.style.opacity = "1";
    button.style.background = "var(--dsw-alias-interactive-bg-hover, var(--dsh-hover, rgba(128,128,128,.14)))";
  });
  button.addEventListener("mouseleave", () => {
    button.style.opacity = ".72";
    button.style.background = "transparent";
  });
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    options.onClick();
  });
  return button;
}
function hotButtonNode() {
  if (hotButton === void 0) {
    hotButton = createSidebarButton({
      attribute: "data-dsh-restart-hot",
      label: "\u70ED\u91CD\u542F DSH\uFF08\u91CD\u8F7D\u63D2\u4EF6\u4E0E\u914D\u7F6E\uFF09",
      hint: "\u70ED\u91CD\u542F\uFF1A\u8FDB\u7A0B\u5185\u91CD\u8F7D\u63D2\u4EF6\u4E0E\u914D\u7F6E\uFF0C\u4E0D\u9000\u51FA\u8FDB\u7A0B",
      icon: ICON_BOLT,
      onClick: () => void hotRestartAction()
    });
  }
  return hotButton;
}
function hardButtonNode() {
  if (hardButton === void 0) {
    hardButton = createSidebarButton({
      attribute: "data-dsh-restart-hard",
      label: "\u786C\u5237\u65B0\uFF08\u6E05\u7A7A\u7F13\u5B58\u5E76\u91CD\u65B0\u52A0\u8F7D\uFF09",
      hint: "\u786C\u5237\u65B0\uFF1A\u6E05\u7A7A\u6D4F\u89C8\u5668\u7F13\u5B58\u5E76\u91CD\u65B0\u52A0\u8F7D\u9875\u9762",
      icon: ICON_HARD,
      onClick: () => void hardRefreshAction()
    });
  }
  return hardButton;
}
function sidebarAnchor() {
  const drawer = document.querySelector("[data-sidebar-drawer]");
  if (drawer !== null && !drawer.hasAttribute("data-sidebar-collapsed")) {
    const inner = drawer.querySelector("button[data-sidebar-toggle]");
    if (inner !== null) return inner;
  }
  const opener = document.querySelector("button[data-sidebar-opener]");
  if (opener !== null) return opener;
  const toggle = document.querySelector("button[data-sidebar-toggle]");
  if (toggle === null) return void 0;
  if (toggle.closest("[data-sidebar-collapsed]") !== null) return void 0;
  return toggle;
}
function dropSidebarButton(kind) {
  document.querySelectorAll(`[data-dsh-restart-${kind}]`).forEach((node) => node.remove());
  if (kind === "hot") hotButton = void 0;
  else hardButton = void 0;
}
function ensureSidebarButtons() {
  const anchor = sidebarAnchor();
  if (anchor === void 0) {
    dropSidebarButton("hot");
    dropSidebarButton("hard");
    return;
  }
  if (!state.settings.showHotRestart) dropSidebarButton("hot");
  if (!state.settings.showSidebarHard) dropSidebarButton("hard");
  const desired = [];
  if (state.settings.showHotRestart) desired.push(hotButtonNode());
  if (state.settings.showSidebarHard) desired.push(hardButtonNode());
  let reference = anchor;
  for (let index = desired.length - 1; index >= 0; index -= 1) {
    const node = desired[index];
    if (node.nextElementSibling !== reference) reference.before(node);
    reference = node;
  }
  document.querySelectorAll("[data-dsh-restart-hot]").forEach((node) => {
    if (node !== hotButton) node.remove();
  });
  document.querySelectorAll("[data-dsh-restart-hard]").forEach((node) => {
    if (node !== hardButton) node.remove();
  });
}
function apply(ctx) {
  let dispose = () => {
  };
  try {
    dispose = mount();
  } catch (error) {
    console.warn("[dsh-restart] mount failed:", error);
  }
  ctx.effect(() => dispose, "dsh-restart: ui mount");
}
function mount() {
  const previousDispose = window.__dshRestartDispose;
  if (typeof previousDispose === "function") {
    try {
      previousDispose();
    } catch {
    }
  }
  let scheduled = false;
  let stopped = false;
  const ensureAll = () => {
    if (stopped) return;
    try {
      ensureSidebarButtons();
      ensureMenus();
    } catch (error) {
      console.warn("[dsh-restart] inject failed:", error);
    }
  };
  const schedule = () => {
    if (scheduled || stopped) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      ensureAll();
    }, 60);
  };
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-sidebar-opener", "data-sidebar-collapsed"]
  });
  const refreshTimer = setInterval(() => {
    void refreshSettings().then(() => ensureAll());
  }, CONFIG_REFRESH_MS);
  void refreshSettings().then(() => ensureAll());
  const dispose = () => {
    stopped = true;
    observer.disconnect();
    clearInterval(refreshTimer);
    if (hotButton !== void 0) {
      hotButton.remove();
      hotButton = void 0;
    }
    if (hardButton !== void 0) {
      hardButton.remove();
      hardButton = void 0;
    }
    document.querySelectorAll("[data-dsh-restart-item]").forEach((node2) => node2.remove());
    const node = document.getElementById("dsh-restart-toast");
    if (node !== null) node.remove();
    if (window.__dshRestartDispose === dispose) window.__dshRestartDispose = void 0;
  };
  window.__dshRestartDispose = dispose;
  return dispose;
}
return module.exports;
    })()

    // -----------------------------------------------------------------
    // Dictionaries. The active locale picks one; keys fall back to the key
    // itself when a translation is missing.
    // -----------------------------------------------------------------
    const ZH = {
      'section.label': '功能合集',
      'settings.intro': '这里聚合了 dsh-toolkit 承载的小功能。关闭的功能不会出现在界面里，随时可以再打开。',
      'settings.storage': '开关状态保存在本机浏览器（localStorage），不随账号同步。',
      'feature.diagnostics.label': '插件诊断',
      'feature.diagnostics.hint': '在「设置 → 插件」里增加一个「诊断」标签页：检查所有插件是否加载成功、有没有失败更新留下的空壳，以及版本警告。',
      'doctor.tab': '诊断',
      'doctor.title': '插件诊断',
      'doctor.intro': '检查运行中的 harness 上每个插件的状态，并说明哪里出了问题。',
      'doctor.run': '重新检查',
      'doctor.running': '检查中…',
      'doctor.healthy': '没有问题：所有插件均已加载且兼容。',
      'doctor.problemCount.one': '发现 {count} 个问题',
      'doctor.problemCount.other': '发现 {count} 个问题',
      'doctor.sectionFailed': '加载失败',
      'doctor.sectionRowMissing': '已声明但未运行',
      'doctor.sectionReadOnly': '无法从界面管理',
      'doctor.sectionDisabled': '已禁用',
      'doctor.sectionWarnings': '版本警告',
      'doctor.hintFailed': '插件启动时报告了错误。请看下面的消息；如果其中提到找不到模块，通常说明该包没有安装。',
      'doctor.hintRowMissing': '包声明了这一行，但没有任何运行中的条目承载它。这正是更新失败后留下的痕迹：重新安装该插件。',
      'doctor.hintReadOnly': '条目存在，但无法在这里切换，通常是因为它来自配置档自身的配置。',
      'doctor.hintDisabled': '这是有意关闭的。如果它应当运行，请在插件列表中启用。',
      'doctor.hintWarnings': '不致命，但值得在下次更新前读一读。',
      'doctor.phase': '状态',
      'doctor.moduleLabel': '模块',
      'doctor.checked': '已检查 {plugins} 个插件、{rows} 条包记录。',
      'doctor.sawNothing': '检查没有看到任何插件。这很可疑：插件列表现在可能不可用。',
      'doctor.error': '检查本身失败：{message}',
      'notify.title': '通知',
      'notify.channelBrowser': '当前通道：浏览器通知（有页面在线，Windows 通知保持静默）',
      'notify.channelToast': '当前通道：Windows 通知（目前没有页面在线）',
      'notify.channelNone': '当前没有可用通道：页面没打开，本机也不是 WSL。',
      'notify.browser': '浏览器通知',
      'notify.browserHint': '审批通知带「允许一次 / 拒绝」按钮，点按钮就直接应答；点通知正文会切到那个会话。通知只在标签页隐藏时弹出。',
      'notify.permissionGranted': '通知权限：已授权',
      'notify.permissionDefault': '通知权限：未授权，点右侧按钮授权',
      'notify.permissionDenied': '通知权限：已被浏览器拒绝，需到站点设置里恢复',
      'notify.permissionUnsupported': '通知权限：此浏览器不支持通知',
      'notify.askPermission': '授权通知',
      'notify.testBrowser': '浏览器测试通知',
      'notify.testTitle': 'DSH 通知测试',
      'notify.testBody': '这是来自 dsh-toolkit 的浏览器通知',
      'notify.testSent': '已发送；页面在前台时通知可能被折叠，切到后台可见。',
      'notify.needPermission': '请先授权通知权限。',
      'notify.prefApprove': '审批提醒',
      'notify.prefApproveHint': '关掉后页面不再弹审批通知，Windows 通知会在页面静默时接手。',
      'notify.prefDone': '完成提醒',
      'notify.prefHiddenOnly': '仅后台时提醒',
      'notify.prefHiddenOnlyHint': '页面在前台时不打扰；关掉后前台也会弹。',
      'notify.wslTitle': 'Windows（WSL）通知',
      'notify.auto': '已启用（自动）：页面没打开时由 Windows 通知提醒。审批按钮只负责打开页面处理（审批只能在页面里应答）。',
      'notify.notWsl': '当前主机不是 WSL，Windows 通知不可用。',
      'notify.test': '发送测试通知',
      'notify.testing': '发送中…',
      'notify.sent': '已发送，请查看 Windows 通知中心。',
      'notify.failed': '发送失败。',
      'feature.active-sessions.label': '活动会话',
      'feature.active-sessions.hint': '在右下角显示一个浮动图标：点开可查看所有工作区正在运行的会话，以及已完成但还没打开查看的会话。',
      'dock.label': '活动',
      'dock.title': '活动',
      'dock.close': '关闭',
      'dock.empty': '暂无活动会话',
      'dock.pending': '待处理',
      'dock.running': '运行中',
      'dock.done': '已完成',
      'dock.group.unread': '待查看',
      'dock.group.running': '进行中',
      'dock.section.sessions': '活动会话',
      'dock.section.jobs': '后台命令',
      'feature.credentials.label': '凭据设置',
      'feature.credentials.hint': '在设置页提供「凭据」页签：列出设置里引用的密钥、查看已存明文、写入、重命名与删除。',
      'feature.notifications.label': '通知（浏览器 + WSL）',
      'feature.notifications.hint': '页面在线时用浏览器通知提醒审批与完成（审批通知带「允许一次 / 拒绝」按钮），页面没打开时回落到 Windows（WSL）通知；两种通道互斥，不会同时弹。',
      'cred.nav': '凭据',
      'cred.title': '凭据',
      'cred.desc': '管理设置中 ${credential:名称} 引用的密钥值。点输入框直接编辑，小眼睛查看已存明文，行尾 ✓ 保存、× 删除、铅笔重命名；改动即时生效，标题旁可手动刷新。',
      'cred.value': '新值',
      'cred.save': '保存',
      'cred.unset': '删除',
      'cred.refresh': '刷新',
      'cred.show': '显示',
      'cred.hide': '隐藏',
      'cred.revealError': '读取值失败',
      'cred.configured': '已配置',
      'cred.notConfigured': '未配置',
      'cred.source': '来源',
      'cred.readonly': '只读',
      'cred.saved': '已保存',
      'cred.removed': '已删除',
      'cred.removedReferenced': '已删除（该名称仍被设置引用，故保留在列表中）',
      'cred.empty': '设置中未发现凭据引用，可在上方添加名称。',
      'cred.error': '错误',
      'cred.badName': '只能使用字母、数字、下划线，且以字母或下划线开头。',
      'cred.manual': '添加引用',
      'cred.manualHint': '凭据名称，例如 DS_TOKEN',
      'cred.rename': '重命名',
      'cred.renameSave': '保存名称',
      'cred.renameCancel': '取消重命名',
      'cred.renamed': '已重命名',
      'cred.renamedReferenced': '已重命名（旧名称仍被设置引用，请同步修改设置里的引用）',
      'cred.nameExists': '该名称已存在',
      'cred.namePh': '新名称',
      'feature.diagrams.label': '图与流程图',
      'feature.diagrams.hint': '对话里的 ```plot 画函数曲线（可缩放拖拽）、```flow 画流程/架构图（自动分层、点击高亮），另有 ```sequence 时序、```tree 树形、```er 实体关系、```gantt 甘特四种围栏。',
      'feature.jobs-monitor.label': '后台任务监控',
      'feature.jobs-monitor.hint': '对话页签汇总本会话运行中的后台命令；右下角浮动入口汇总所有工作区，可拖动。',
      'feature.restart.label': '重启 / 热重载',
      'feature.restart.hint': '账户菜单里的重启与关闭、侧栏热重启与硬刷新按钮。具体行为在下方「重启」配置里。',
      'feature.command-palette.label': '命令面板',
      'feature.command-palette.hint': 'Ctrl/⌘+K 唤出全局搜索：跳转会话、打开设置、开关本插件的功能。',
      'feature.patch-runner.label': '补丁状态与重放',
      'feature.patch-runner.hint': '列出 patches/ 下的脚本，一键运行。DSH 升级会覆盖 node_modules，升级后在这里重打即可。',
      'feature.code-fences.label': '代码块增强',
      'feature.code-fences.hint': '长代码折叠、语言标签与行数统计，减少聊天记录里的长代码占屏。',
      'feature.session-tags.label': '会话标签',
      'feature.session-tags.hint': '在侧栏会话上右键给会话打彩色标签，行上显示色点；设置页里统一查看与清除。',
      'feature.client-diagnostics.label': '客户端诊断',
      'feature.client-diagnostics.hint': '收集页面加载错误与本机状态，一键复制成报告，方便贴给排障的人。',
      'feature.session-export.label': '会话导出',
      'feature.session-export.hint': '在侧栏会话上右键即可把整段会话（含工具调用）存成单文件 Markdown 或 HTML。',
      'feature.resize-lock.label': '锁定面板宽度',
      'feature.resize-lock.hint': '会话内容区与侧栏的拖动手柄、以及手柄上的滚轮调宽都失效，免得误拖改布局；设置页或命令面板里开关。',
      'feature.custom-css.label': '自定义样式',
      'feature.custom-css.hint': '注入自己的 CSS，改字体、字号、间距与配色。',
      'patch.title': '补丁脚本',
      'patch.hint': '脚本本身幂等，可以重复运行。',
      'patch.run': '运行',
      'patch.refresh': '刷新',
      'patch.loading': '正在读取 patches/ …',
      'patch.empty': 'patches/ 目录里没有可运行的脚本。',
      'patch.ok': '完成',
      'patch.fail': '失败',
      'css.title': '自定义 CSS',
      'css.hint': '保存后立即生效，作用于整个界面。写错时点击「清空」即可恢复。',
      'css.apply': '保存并应用',
      'css.clear': '清空',
      'css.placeholder': ':root { --dsh-font-body: "PingFang SC", system-ui; }\n.chat-message { line-height: 1.75; }',
      'css.saved': '已应用到当前页面。',
      'diag.title': '客户端诊断',
      'diag.hint': '这段文本只在本机生成，不包含会话正文。',
      'diag.refresh': '刷新',
      'diag.copy': '复制报告',
      'diag.copied': '已复制',
      'diag.note': '用于排查「页面报错 / 插件没加载 / 样式异常」类问题。',
      'tags.title': '会话标签',
      'tags.hint': '在侧栏会话上右键即可设置标签；这里统一查看与清除。',
      'tags.empty': '还没有给任何会话打标签。',
      'tags.remove': '移除',
      'export.title': '会话导出',
      'export.hint': '在侧栏会话上右键，菜单里有「导出 Markdown / 导出 HTML」；导出内容含工具调用与结果。',
      'menu.exportMd': '导出 Markdown',
      'menu.exportHtml': '导出 HTML',
      'menu.tagSet': '设置会话标签…',
      'menu.tagEdit': '修改会话标签…',
      'menu.tagClear': '清除会话标签',
      'feature.bottom-info.label': '底部信息栏',
      'feature.bottom-info.hint': '把输入框下方那行统计换成自己的：服务商与模型、上下文占用、token 与缓存命中、本会话/今日/近 30 天/累计花费、速度与耗时。点击信息栏切换简洁/完整，本地网关的模型也显示真实模型名。',
      'bi.modelUnknown': '未知模型',
      'bi.vision': '视觉',
      'bi.field.model': '服务商与模型',
      'bi.field.sessionCost': '本会话花费',
      'bi.field.todayCost': '今日花费',
      'bi.field.monthCost': '近 30 天花费',
      'bi.field.totalCost': '累计花费',
      'bi.field.clock': '当前时间',
      'bi.short.todayCost': 'today ',
      'bi.short.monthCost': '30d ',
      'bi.short.totalCost': 'all ',
      'bi.settings.title': '底部信息栏',
      'bi.settings.intro': '这里只补 DSH 原生底栏没有的信息（供应商身份、花费、时间）；上下文、token、缓存命中、速度、轮次等原生已有，不再重复。花费按本机账本与模型挂牌价估算，未定价的模型只记 token 不计价。',
      'bi.settings.full': '默认完整模式（可换行）',
      'bi.toggle': '点击切换简洁 / 完整',
      'bi.unpriced': '含未定价 token',
    }
    const EN = {
      'section.label': 'Toolkit',
      'settings.intro': 'Every small capability packed into dsh-toolkit lives here. A disabled feature disappears from the UI and can be switched back on at any time.',
      'settings.storage': 'Switches are stored in this browser (localStorage) and are not synced across devices.',
      'feature.diagnostics.label': 'Plugin diagnostics',
      'feature.diagnostics.hint': 'Adds a Diagnostics tab to the built-in Plugins settings page: it reports plugins that failed to load, bundle rows no live entry carries (the trace of a failed update), and version warnings.',
      'doctor.tab': 'Diagnostics',
      'doctor.title': 'Plugin diagnostics',
      'doctor.intro': 'Checks every plugin against the running harness and explains anything that is not working.',
      'doctor.run': 'Check again',
      'doctor.running': 'Checking…',
      'doctor.healthy': 'No problems found. All plugins are loaded and compatible.',
      'doctor.problemCount.one': '{count} problem found',
      'doctor.problemCount.other': '{count} problems found',
      'doctor.sectionFailed': 'Failed to load',
      'doctor.sectionRowMissing': 'Declared but not running',
      'doctor.sectionReadOnly': 'Cannot be managed from the interface',
      'doctor.sectionDisabled': 'Disabled',
      'doctor.sectionWarnings': 'Version warnings',
      'doctor.hintFailed': 'The plugin reported an error while starting. Read the message below; if it mentions a missing module, the package is probably not installed.',
      'doctor.hintRowMissing': 'The bundle declares this row, but no live entry carries it. This is the shape a failed update leaves behind: reinstall the plugin.',
      'doctor.hintReadOnly': 'The entry exists but cannot be toggled from here, usually because it comes from the profile configuration itself.',
      'doctor.hintDisabled': 'Switched off on purpose. Turn it on in the plugin list if it should be running.',
      'doctor.hintWarnings': 'Not fatal, but worth reading before the next update.',
      'doctor.phase': 'State',
      'doctor.moduleLabel': 'Module',
      'doctor.checked': 'Checked {plugins} plugins and {rows} bundle rows.',
      'doctor.sawNothing': 'The check saw no plugins at all. That is suspicious: the plugin list may be unavailable right now.',
      'doctor.error': 'The check itself failed: {message}',
      'notify.title': 'Notifications',
      'notify.channelBrowser': 'Current channel: browser notifications (a page is online, so the Windows toast stays silent)',
      'notify.channelToast': 'Current channel: Windows toast (no page is online right now)',
      'notify.channelNone': 'No channel available: no page is open and this host is not WSL.',
      'notify.browser': 'Browser notifications',
      'notify.browserHint': 'Approval notifications carry inline "Allow once / Deny" buttons that answer the request; clicking the body switches to that session. Notifications only appear while the tab is in the background.',
      'notify.permissionGranted': 'Notification permission: granted',
      'notify.permissionDefault': 'Notification permission: not granted yet — use the button',
      'notify.permissionDenied': 'Notification permission: blocked by the browser — restore it in site settings',
      'notify.permissionUnsupported': 'Notification permission: this browser has no notifications',
      'notify.askPermission': 'Allow notifications',
      'notify.testBrowser': 'Browser test notification',
      'notify.testTitle': 'DSH notification test',
      'notify.testBody': 'This is a browser notification from dsh-toolkit',
      'notify.testSent': 'Sent; a foreground tab may fold it away, so switch to the background to see it.',
      'notify.needPermission': 'Grant notification permission first.',
      'notify.prefApprove': 'Approval alerts',
      'notify.prefApproveHint': 'When off, the page stops raising approval notifications and the Windows toast takes over while the page is quiet.',
      'notify.prefDone': 'Completion alerts',
      'notify.prefHiddenOnly': 'Only while in the background',
      'notify.prefHiddenOnlyHint': 'Stay quiet while the page is in front; turn it off to alert in the foreground too.',
      'notify.wslTitle': 'Windows (WSL) toast',
      'notify.auto': 'Enabled (automatic): the Windows toast alerts you when no page is open. Its approval button only opens the app — an approval can only be answered on the page.',
      'notify.notWsl': 'This host is not WSL, so Windows notifications are unavailable.',
      'notify.test': 'Send a test toast',
      'notify.testing': 'Sending…',
      'notify.sent': 'Sent — check the Windows notification center.',
      'notify.failed': 'Sending failed.',
      'feature.active-sessions.label': 'Active sessions',
      'feature.active-sessions.hint': 'A floating icon in the bottom-right corner: open it to see every workspace session that is running now, plus finished sessions you have not opened yet.',
      'dock.label': 'Activity',
      'dock.title': 'Activity',
      'dock.close': 'Close',
      'dock.empty': 'No active sessions',
      'dock.pending': 'Needs you',
      'dock.running': 'Running',
      'dock.done': 'Done',
      'dock.group.unread': 'To review',
      'dock.group.running': 'Running',
      'dock.section.sessions': 'Active sessions',
      'dock.section.jobs': 'Background jobs',
      'feature.credentials.label': 'Credentials',
      'feature.credentials.hint': 'Adds a Credentials tab to Settings: list the secret references your settings use, reveal a stored value, write, rename or remove one.',
      'feature.notifications.label': 'Notifications (browser + WSL)',
      'feature.notifications.hint': 'While a page is open, browser notifications carry approvals (with inline Allow once / Deny buttons) and finished turns; with no page open the Windows (WSL) toast takes over. The two channels never fire together.',
      'cred.nav': 'Credentials',
      'cred.title': 'Credentials',
      'cred.desc': 'Manage secret values referenced as ${credential:NAME} in settings. Click the input to edit, the eye to reveal the stored value, the check to save, the cross to remove and the pencil to rename; Refresh re-reads everything.',
      'cred.value': 'New value',
      'cred.save': 'Save',
      'cred.unset': 'Remove',
      'cred.refresh': 'Refresh',
      'cred.show': 'Show',
      'cred.hide': 'Hide',
      'cred.revealError': 'Could not read value',
      'cred.configured': 'configured',
      'cred.notConfigured': 'not configured',
      'cred.source': 'Source',
      'cred.readonly': 'read-only',
      'cred.saved': 'Saved',
      'cred.removed': 'Removed',
      'cred.removedReferenced': 'Removed (the name is still referenced by settings, so it stays listed)',
      'cred.empty': 'No credential references found in settings. Add a name above.',
      'cred.error': 'Error',
      'cred.badName': 'Use letters, digits and underscores, starting with a letter or underscore.',
      'cred.manual': 'Add reference',
      'cred.manualHint': 'Reference name, e.g. DS_TOKEN',
      'cred.rename': 'Rename',
      'cred.renameSave': 'Save name',
      'cred.renameCancel': 'Cancel rename',
      'cred.renamed': 'Renamed',
      'cred.renamedReferenced': 'Renamed (the old name is still referenced by settings — update those references)',
      'cred.nameExists': 'Name already exists',
      'cred.namePh': 'New name',
      'feature.diagrams.label': 'Charts & diagrams',
      'feature.diagrams.hint': 'Interactive ```plot charts (zoom and drag), ```flow diagrams (auto layered, click to highlight), plus ```sequence, ```tree, ```er and ```gantt fences inside chat.',
      'feature.jobs-monitor.label': 'Background jobs monitor',
      'feature.jobs-monitor.hint': 'A conversation tab for this session’s live jobs plus a draggable floating entry that aggregates every workspace.',
      'feature.restart.label': 'Restart / hot reload',
      'feature.restart.hint': 'Restart and close items in the account menu, plus the sidebar hot-reload and hard-refresh buttons. The exact commands live in the restart settings below.',
      'feature.command-palette.label': 'Command palette',
      'feature.command-palette.hint': 'Ctrl/⌘+K opens a global search over sessions, settings and this toolkit\'s switches.',
      'feature.patch-runner.label': 'Patch runner',
      'feature.patch-runner.hint': 'Lists the scripts under patches/ and runs one with a click, so a DSH upgrade does not force a terminal trip.',
      'feature.code-fences.label': 'Code block tools',
      'feature.code-fences.hint': 'Collapse long code, show the language tag and line count.',
      'feature.session-tags.label': 'Session tags',
      'feature.session-tags.hint': 'Right-click a session in the sidebar to give it a colour tag; the row shows the dot.',
      'feature.client-diagnostics.label': 'Client diagnostics',
      'feature.client-diagnostics.hint': 'Collects page load errors and local state into one copyable report.',
      'feature.session-export.label': 'Session export',
      'feature.session-export.hint': 'Right-click a session in the sidebar to save the whole conversation, tool calls included, as one Markdown or HTML file.',
      'feature.resize-lock.label': 'Lock panel widths',
      'feature.resize-lock.hint': 'The conversation and sidebar drag handles go inert, wheel resizing included, so a stray drag cannot change the layout. Toggle it here or from the command palette.',
      'feature.custom-css.label': 'Custom CSS',
      'feature.custom-css.hint': 'Inject your own CSS for fonts, sizes, spacing and colours.',
      'patch.title': 'Patch scripts',
      'patch.hint': 'Scripts are idempotent, so running them twice is safe.',
      'patch.run': 'Run',
      'patch.refresh': 'Refresh',
      'patch.loading': 'Reading patches/ …',
      'patch.empty': 'No runnable script in patches/.',
      'patch.ok': 'done',
      'patch.fail': 'failed',
      'css.title': 'Custom CSS',
      'css.hint': 'Applied immediately to the whole interface. Clear it to fall back to the shipped look.',
      'css.apply': 'Save and apply',
      'css.clear': 'Clear',
      'css.placeholder': ':root { --dsh-font-body: "PingFang SC", system-ui; }\n.chat-message { line-height: 1.75; }',
      'css.saved': 'Applied to this page.',
      'diag.title': 'Client diagnostics',
      'diag.hint': 'Built in this browser only; it carries no conversation content.',
      'diag.refresh': 'Refresh',
      'diag.copy': 'Copy report',
      'diag.copied': 'Copied',
      'diag.note': 'Useful when the page throws, a plugin never loads, or the styling looks wrong.',
      'tags.title': 'Session tags',
      'tags.hint': 'Right-click a session in the sidebar and pick the tag entry; review or clear them here.',
      'tags.empty': 'No session has a tag yet.',
      'tags.remove': 'Remove',
      'export.title': 'Session export',
      'export.hint': 'Right-click a session in the sidebar: the menu offers Export as Markdown / HTML, tool calls and results included.',
      'menu.exportMd': 'Export as Markdown',
      'menu.exportHtml': 'Export as HTML',
      'menu.tagSet': 'Set session tag…',
      'menu.tagEdit': 'Edit session tag…',
      'menu.tagClear': 'Clear session tag',
      'feature.bottom-info.label': 'Bottom info bar',
      'feature.bottom-info.hint': 'Replaces the stats row under the composer with provider/model, context usage, tokens and cache hits, session/today/last-30-days/all-time spend, speed and timings. Click the bar to toggle compact/full; a local gateway route shows its real model name.',
      'bi.modelUnknown': 'unknown model',
      'bi.vision': 'vision',
      'bi.field.model': 'Provider and model',
      'bi.field.sessionCost': 'Session spend',
      'bi.field.todayCost': 'Today spend',
      'bi.field.monthCost': 'Last 30 days spend',
      'bi.field.totalCost': 'All-time spend',
      'bi.field.clock': 'Clock',
      'bi.short.todayCost': 'today ',
      'bi.short.monthCost': '30d ',
      'bi.short.totalCost': 'all ',
      'bi.settings.title': 'Bottom info bar',
      'bi.settings.intro': 'Pick the fields to show; full mode shows them all, compact keeps the first six. Spend is estimated from this machine ledger and list prices, and an unpriced model records tokens without a price.',
      'bi.settings.full': 'Full mode by default (wraps)',
      'bi.toggle': 'Click to toggle compact / full',
      'bi.unpriced': 'includes unpriced tokens',
    }

    // -----------------------------------------------------------------
    // Extra diagram fences: sequence / tree / er / gantt.
    //
    // Each one stays a plain HTML/CSS drawing: no canvas, no dependency, so it
    // renders crisp at any zoom and streams in without a redraw.
    // -----------------------------------------------------------------
    function DiagramFrame({ children, extra }) {
      return h(
        'div',
        {
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            padding: '14px 16px',
            border: `1px solid ${T.border}`,
            borderRadius: T.radiusMd,
            background: T.base,
            overflowX: 'auto',
          },
        },
        extra || null,
        children,
      )
    }

    function DiagramError({ message }) {
      return h(
        'div',
        { style: { fontSize: 12, lineHeight: 1.6, color: '#ef4444', fontFamily: T.fontCode } },
        message,
      )
    }

    function diagramCaption(text) {
      return h(
        'div',
        { style: { fontSize: 10.5, color: T.caption, fontFamily: T.fontCode, letterSpacing: 0.3 } },
        text,
      )
    }

    function parseTreeSpec(source) {
      const roots = []
      const stack = [{ indent: -1, node: null }]
      for (const raw of String(source || '').split('\n')) {
        const expanded = raw.replace(/\t/g, '  ')
        if (!expanded.trim()) continue
        const indent = expanded.length - expanded.replace(/^ +/, '').length
        const label = expanded.trim().replace(/^[-*+]\s*/, '')
        const node = { label, children: [] }
        while (stack.length > 1 && stack[stack.length - 1].indent >= indent) stack.pop()
        const parent = stack[stack.length - 1].node
        if (parent) parent.children.push(node)
        else roots.push(node)
        stack.push({ indent, node })
      }
      return roots
    }

    function TreeNode({ node }) {
      return h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: 12 } },
        h(
          'div',
          {
            style: {
              padding: '4px 10px',
              border: `1px solid ${T.border}`,
              borderRadius: 7,
              background: T.surface,
              color: T.text,
              fontSize: 12,
              whiteSpace: 'nowrap',
            },
          },
          node.label,
        ),
        node.children.length
          ? h(
              'div',
              {
                style: {
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  paddingLeft: 14,
                  borderLeft: `1px solid ${T.border}`,
                },
              },
              node.children.map((child, index) => h(TreeNode, { key: index, node: child })),
            )
          : null,
      )
    }

    function TreeFence({ code }) {
      const roots = parseTreeSpec(code)
      if (!roots.length) return h(DiagramFrame, null, h(DiagramError, { message: 'tree: 至少写一行节点，缩进表示层级' }))
      return h(
        DiagramFrame,
        { extra: diagramCaption('tree · 缩进表示层级') },
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } }, roots.map((node, index) => h(TreeNode, { key: index, node }))),
      )
    }

    function parseSequenceSpec(source) {
      const actors = []
      const messages = []
      const addActor = (name) => {
        if (name && actors.indexOf(name) < 0) actors.push(name)
      }
      for (const raw of String(source || '').split('\n')) {
        const line = raw.trim()
        if (!line || line.startsWith('#') || line.startsWith('//')) continue
        const match = /^(.*?)\s*(-->|->)\s*(.*?)(?:\s*:\s*(.*))?$/.exec(line)
        if (!match) return { error: `sequence: 看不懂这一行 → ${line}` }
        const from = match[1].trim()
        const to = match[3].trim()
        if (!from || !to) return { error: `sequence: 缺少参与者 → ${line}` }
        addActor(from)
        addActor(to)
        messages.push({ from, to, dashed: match[2] === '-->', label: (match[4] || '').trim() })
      }
      if (!messages.length) return { error: 'sequence: 至少写一行「A -> B : 文本」' }
      return { actors, messages }
    }

    function SequenceFence({ code }) {
      const parsed = parseSequenceSpec(code)
      if (parsed.error) return h(DiagramFrame, null, h(DiagramError, { message: parsed.error }))
      return h(
        DiagramFrame,
        { extra: diagramCaption('sequence · 自上而下按顺序') },
        h(
          'div',
          { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
          parsed.actors.map((actor) =>
            h(
              'span',
              {
                key: actor,
                style: {
                  padding: '3px 9px',
                  borderRadius: 99,
                  border: `1px solid ${T.border}`,
                  background: T.surface,
                  color: T.text,
                  fontSize: 11.5,
                  fontFamily: T.fontCode,
                },
              },
              actor,
            ),
          ),
        ),
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 7, marginTop: 2 } },
          parsed.messages.map((message, index) =>
            h(
              'div',
              { key: index, style: { display: 'flex', alignItems: 'center', gap: 10, fontSize: 12 } },
              h(
                'span',
                { style: { fontFamily: T.fontCode, color: T.text, minWidth: 56, textAlign: 'right' } },
                message.from,
              ),
              h(
                'span',
                { style: { flex: '0 0 120px', display: 'flex', alignItems: 'center', gap: 4, color: T.tertiary } },
                h('span', {
                  style: {
                    flex: '1 1 auto',
                    borderTop: `1px ${message.dashed ? 'dashed' : 'solid'} ${T.border}`,
                  },
                }),
                h('span', { style: { fontSize: 9 } }, '▶'),
              ),
              h('span', { style: { fontFamily: T.fontCode, color: T.text, minWidth: 56 } }, message.to),
              message.label ? h('span', { style: { color: T.secondary } }, message.label) : null,
            ),
          ),
        ),
      )
    }

    function parseErSpec(source) {
      const entities = []
      const relations = []
      const addEntity = (name) => {
        if (name && entities.indexOf(name) < 0) entities.push(name)
      }
      for (const raw of String(source || '').split('\n')) {
        const line = raw.trim()
        if (!line || line.startsWith('#') || line.startsWith('//')) continue
        const match = /^(\S+)\s*([|o{}<>.\-]+)\s*(\S+)\s*(?::\s*(.*))?$/.exec(line)
        if (!match) return { error: `er: 看不懂这一行 → ${line}` }
        addEntity(match[1])
        addEntity(match[3])
        relations.push({ left: match[1], card: match[2], right: match[3], label: (match[4] || '').trim() })
      }
      if (!relations.length) return { error: 'er: 至少写一行「A ||--o{ B : 关系」' }
      return { entities, relations }
    }

    function entityChip(name) {
      return h(
        'span',
        {
          style: {
            padding: '4px 10px',
            border: `1px solid ${T.border}`,
            borderRadius: 7,
            background: T.surface,
            color: T.text,
            fontSize: 12,
            fontFamily: T.fontCode,
            whiteSpace: 'nowrap',
          },
        },
        name,
      )
    }

    function ErFence({ code }) {
      const parsed = parseErSpec(code)
      if (parsed.error) return h(DiagramFrame, null, h(DiagramError, { message: parsed.error }))
      return h(
        DiagramFrame,
        { extra: diagramCaption(`er · ${parsed.entities.length} 个实体 / ${parsed.relations.length} 条关系`) },
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
          parsed.relations.map((relation, index) =>
            h(
              'div',
              { key: index, style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              entityChip(relation.left),
              h(
                'span',
                {
                  style: {
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    color: T.tertiary,
                    fontSize: 11,
                    fontFamily: T.fontCode,
                  },
                },
                h('span', null, relation.card),
                relation.label ? h('span', { style: { color: T.secondary } }, relation.label) : null,
                h('span', { style: { fontSize: 9 } }, '▶'),
              ),
              entityChip(relation.right),
            ),
          ),
        ),
      )
    }

    function parseGanttSpec(source) {
      const rows = []
      let cursor = 0
      for (const raw of String(source || '').split('\n')) {
        const line = raw.trim()
        if (!line || line.startsWith('#') || line.startsWith('//')) continue
        const split = line.split(':')
        const name = split[0].trim()
        const rest = split.slice(1).join(':').trim()
        const parts = rest.split(',').map((part) => part.trim()).filter(Boolean)
        const leading = (text) => {
          const match = /^(\d+(?:\.\d+)?)\s*(?:d|天)?$/i.exec(text || '')
          return match ? Number(match[1]) : null
        }
        let start = cursor
        let days = 1
        if (parts.length >= 2) {
          const parsedStart = leading(parts[0])
          const parsedDays = leading(parts[1])
          if (parsedStart === null || parsedDays === null) {
            return { error: `gantt: 「${line}」要写成「名称 : 起始天, 天数」` }
          }
          start = parsedStart
          days = Math.max(0.5, parsedDays)
        } else if (parts.length === 1) {
          const parsedDays = leading(parts[0])
          if (parsedDays === null) return { error: `gantt: 「${line}」要写成「名称 : 天数」` }
          start = cursor
          days = Math.max(0.5, parsedDays)
        }
        rows.push({ name, start, days })
        cursor = Math.max(cursor, start + days)
      }
      if (!rows.length) return { error: 'gantt: 至少写一行「名称 : 3d」' }
      return { rows }
    }

    function GanttFence({ code }) {
      const parsed = parseGanttSpec(code)
      if (parsed.error) return h(DiagramFrame, null, h(DiagramError, { message: parsed.error }))
      const rows = parsed.rows
      const min = Math.min(...rows.map((row) => row.start))
      const max = Math.max(...rows.map((row) => row.start + row.days))
      const span = Math.max(1, max - min)
      const palette = ['#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#14b8a6', '#ef4444', '#ec4899', '#6b7280']
      return h(
        DiagramFrame,
        { extra: diagramCaption(`gantt · ${rows.length} 项 / ${span} 天`) },
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 7 } },
          rows.map((row, index) =>
            h(
              'div',
              {
                key: index,
                style: { display: 'grid', gridTemplateColumns: '132px 1fr 52px', alignItems: 'center', gap: 10 },
              },
              h(
                'span',
                {
                  style: {
                    fontSize: 12,
                    color: T.text,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  },
                },
                row.name,
              ),
              h(
                'div',
                { style: { position: 'relative', height: 16, background: T.surface, borderRadius: 4 } },
                h('div', {
                  style: {
                    position: 'absolute',
                    left: `${((row.start - min) / span) * 100}%`,
                    width: `${Math.max(1.5, (row.days / span) * 100)}%`,
                    top: 0,
                    bottom: 0,
                    borderRadius: 4,
                    background: palette[index % palette.length],
                    opacity: 0.85,
                  },
                }),
              ),
              h(
                'span',
                { style: { fontSize: 10.5, color: T.caption, fontFamily: T.fontCode } },
                `${row.days}d`,
              ),
            ),
          ),
        ),
      )
    }

    // -----------------------------------------------------------------
    // Session export: two buttons beside the session title.
    // -----------------------------------------------------------------
    function sessionIdFromLocation() {
      try {
        const url = new URL(window.location.href)
        const query = url.searchParams.get('session') || url.searchParams.get('sessionId')
        if (query) return query
        const match = url.pathname.match(/\/(?:s|session)\/([A-Za-z0-9._:-]+)/)
        return match ? match[1] : ''
      } catch {
        return ''
      }
    }

    async function downloadSessionExport(sessionId, format) {
      const res = await fetch(
        `${SESSION_EXPORT_ROUTE}?id=${encodeURIComponent(sessionId)}&format=${format}`,
        { credentials: 'same-origin' },
      )
      if (!res.ok) {
        let detail = `HTTP ${res.status}`
        try {
          const body = await res.json()
          if (body && body.error) detail = String(body.error)
        } catch {
          /* keep the status text */
        }
        throw new Error(detail)
      }
      const blob = await res.blob()
      const disposition = res.headers.get('content-disposition') || ''
      const match = /filename\*=UTF-8''([^;]+)/i.exec(disposition)
      const name = match ? decodeURIComponent(match[1]) : `session.${format}`
      const href = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = href
      anchor.download = name
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(href), 4000)
    }

    // Session tags: a colour dot in the sidebar row; the editor itself is
    // reached from the session context menu (nothing sits on the title bar).

    // -----------------------------------------------------------------
    function readTagOf(sessionId) {
      if (!sessionId) return undefined
      const tags = readSessionTags()
      return tags[sessionId]
    }

    function SessionTagDot({ sessionId }) {
      const [tag, setTag] = useState(() => readTagOf(sessionId))
      useEffect(() => {
        setTag(readTagOf(sessionId))
        return subscribeSessionTags(() => setTag(readTagOf(sessionId)))
      }, [sessionId])
      if (!tag) return null
      return h('span', {
        title: tag.tag || '',
        style: {
          display: 'inline-block',
          width: 7,
          height: 7,
          borderRadius: '50%',
          background: tag.color || TAG_COLORS[0],
          marginRight: 5,
          flex: '0 0 auto',
        },
      })
    }

    // Tag editor: a store so the context menu can open it, plus one overlay
    // host that renders the popup for whichever session was picked.
    let tagEditorSession = null
    const tagEditorWatchers = new Set()

    function readTagEditor() {
      return tagEditorSession
    }

    function openTagEditor(sessionId) {
      tagEditorSession = sessionId || null
      for (const watcher of tagEditorWatchers) watcher()
    }

    function closeTagEditor() {
      tagEditorSession = null
      for (const watcher of tagEditorWatchers) watcher()
    }

    function subscribeTagEditor(watcher) {
      tagEditorWatchers.add(watcher)
      return () => tagEditorWatchers.delete(watcher)
    }

    function TagEditorPopup({ sessionId, onClose }) {
      const current = readTagOf(sessionId)
      const [text, setText] = useState(current ? current.tag || '' : '')
      const [color, setColor] = useState(current ? current.color || TAG_COLORS[0] : TAG_COLORS[0])
      const save = () => {
        const next = readSessionTags()
        if (!text.trim()) delete next[sessionId]
        else next[sessionId] = { tag: text.trim().slice(0, 40), color }
        writeSessionTags(next)
        onClose()
      }
      const clear = () => {
        const next = readSessionTags()
        delete next[sessionId]
        writeSessionTags(next)
        onClose()
      }
      return h(
        'div',
        {
          onMouseDown: (event) => {
            if (event.target === event.currentTarget) onClose()
          },
          style: {
            position: 'fixed',
            inset: 0,
            zIndex: 62,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(0, 0, 0, 0.32)',
          },
        },
        h(
          'div',
          {
            style: {
              width: 300,
              padding: 16,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              border: `1px solid ${T.border}`,
              borderRadius: T.radiusMd,
              background: T.base,
              boxShadow: '0 20px 48px rgba(0, 0, 0, 0.32)',
            },
          },
          h('div', { style: { fontSize: 13, fontWeight: 600, color: T.text } }, '会话标签'),
          h('input', {
            autoFocus: true,
            value: text,
            maxLength: 40,
            placeholder: '例如：客户问题 / 实验 / 待跟进',
            onChange: (event) => setText(event.target.value),
            onKeyDown: (event) => {
              if (event.key === 'Enter') save()
              if (event.key === 'Escape') onClose()
            },
            style: {
              boxSizing: 'border-box',
              width: '100%',
              padding: '7px 9px',
              fontSize: 13,
              color: T.text,
              background: T.panel || 'transparent',
              border: `1px solid ${T.border}`,
              borderRadius: T.radiusSm || 6,
              outline: 'none',
            },
          }),
          h(
            'div',
            { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
            TAG_COLORS.map((entry) =>
              h('button', {
                key: entry,
                type: 'button',
                title: entry,
                onClick: () => setColor(entry),
                style: {
                  width: 22,
                  height: 22,
                  padding: 0,
                  borderRadius: '50%',
                  cursor: 'pointer',
                  background: entry,
                  border: color === entry ? `2px solid ${T.text}` : '1px solid rgba(0, 0, 0, 0.18)',
                },
              }),
            ),
          ),
          h(
            'div',
            { style: { display: 'flex', gap: 8, justifyContent: 'flex-end' } },
            h(SmallButton, { label: '清除', onClick: clear, disabled: !current }),
            h(SmallButton, { label: '取消', onClick: onClose }),
            h(SmallButton, { label: '保存', onClick: save, primary: true }),
          ),
        ),
      )
    }

    function TagEditorHost() {
      const [sessionId, setSessionId] = useState(readTagEditor)
      useEffect(() => {
        setSessionId(readTagEditor())
        return subscribeTagEditor(() => setSessionId(readTagEditor()))
      }, [])
      if (!sessionId) return null
      return h(TagEditorPopup, { sessionId, onClose: closeTagEditor })
    }

    function CommandPaletteHost(props) {
      const tr = props.t || ((key) => key)
      const sessionSelector = props.useSessions || (() => ({}))
      const ids = sessionSelector((state) => (state && state.ids) || [])
      const byId = sessionSelector((state) => (state && state.byId) || {})
      const [open, setOpen] = useState(false)
      const [query, setQuery] = useState('')
      const [cursor, setCursor] = useState(0)

      useEffect(() => {
        const onKey = (event) => {
          const mod = event.metaKey || event.ctrlKey
          if (mod && !event.altKey && (event.key === 'k' || event.key === 'K')) {
            event.preventDefault()
            event.stopPropagation()
            setOpen((prev) => !prev)
            setQuery('')
            setCursor(0)
            return
          }
          if (event.key === 'Escape' && open) {
            event.preventDefault()
            setOpen(false)
          }
        }
        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
      }, [open])

      const sessionCommands = []
      for (const id of ids) {
        const summary = byId[id]
        if (!summary) continue
        const title = summary.displayTitle || summary.title || id
        sessionCommands.push({
          kind: 'session',
          key: `session:${id}`,
          label: title,
          hint: summary.cwd ? basename(summary.cwd) : '会话',
          run: () => {
            setOpen(false)
            if (props.openSession) props.openSession(id)
          },
        })
      }
      const featureCommands = FEATURES.map((feature) => {
        const enabled = isFeatureEnabled(feature.id)
        return {
          kind: 'feature',
          key: `feature:${feature.id}`,
          label: tr(feature.labelKey),
          hint: enabled ? '已开启 · 回车关闭' : '已关闭 · 回车开启',
          run: () => {
            setFeatureEnabled(feature.id, !enabled)
            setOpen(false)
          },
        }
      })
      const all = sessionCommands.concat(featureCommands)
      const needle = query.trim().toLowerCase()
      const matches = needle
        ? all.filter(
            (entry) =>
              entry.label.toLowerCase().includes(needle) || entry.hint.toLowerCase().includes(needle),
          )
        : all
      const visible = matches.slice(0, 40)
      const activeIndex = Math.min(cursor, Math.max(0, visible.length - 1))

      if (!open) return null

      return h(
        'div',
        {
          onMouseDown: (event) => {
            if (event.target === event.currentTarget) setOpen(false)
          },
          style: {
            position: 'fixed',
            inset: 0,
            zIndex: 60,
            background: 'rgba(0, 0, 0, 0.34)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'center',
            paddingTop: '14vh',
          },
        },
        h(
          'div',
          {
            style: {
              width: 'min(640px, 92vw)',
              maxHeight: '66vh',
              display: 'flex',
              flexDirection: 'column',
              border: `1px solid ${T.border}`,
              borderRadius: 12,
              background: T.base,
              boxShadow: '0 20px 60px rgba(0, 0, 0, 0.35)',
              overflow: 'hidden',
            },
          },
          h('input', {
            value: query,
            autoFocus: true,
            placeholder: '搜索会话或功能开关…',
            onChange: (event) => {
              setQuery(event.target.value)
              setCursor(0)
            },
            onKeyDown: (event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                setCursor((activeIndex + 1) % Math.max(1, visible.length))
              } else if (event.key === 'ArrowUp') {
                event.preventDefault()
                setCursor((activeIndex - 1 + visible.length) % Math.max(1, visible.length))
              } else if (event.key === 'Enter') {
                event.preventDefault()
                const target = visible[activeIndex]
                if (target) target.run()
              } else if (event.key === 'Escape') {
                setOpen(false)
              }
            },
            style: {
              padding: '13px 16px',
              border: 'none',
              borderBottom: `1px solid ${T.border}`,
              background: 'transparent',
              color: T.text,
              fontSize: 14,
              outline: 'none',
            },
          }),
          h(
            'div',
            { style: { overflowY: 'auto', padding: 6 } },
            visible.length === 0
              ? h('div', { style: { padding: '14px 12px', fontSize: 12, color: T.tertiary } }, '没有匹配项')
              : visible.map((entry, index) =>
                  h(
                    'div',
                    {
                      key: entry.key,
                      onMouseEnter: () => setCursor(index),
                      onClick: entry.run,
                      style: {
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '8px 10px',
                        borderRadius: 8,
                        cursor: 'pointer',
                        background: index === activeIndex ? T.surface : 'transparent',
                      },
                    },
                    h(
                      'span',
                      {
                        style: {
                          flex: '0 0 auto',
                          fontSize: 9.5,
                          fontWeight: 700,
                          letterSpacing: 0.4,
                          padding: '2px 6px',
                          borderRadius: 5,
                          color: entry.kind === 'session' ? '#3b82f6' : '#a855f7',
                          background: entry.kind === 'session' ? 'rgba(59,130,246,0.14)' : 'rgba(168,85,247,0.14)',
                        },
                      },
                      entry.kind === 'session' ? '会话' : '功能',
                    ),
                    h(
                      'span',
                      {
                        style: {
                          flex: '1 1 auto',
                          minWidth: 0,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          fontSize: 13,
                          color: T.text,
                        },
                      },
                      entry.label,
                    ),
                    h('span', { style: { flex: '0 0 auto', fontSize: 10.5, color: T.caption } }, entry.hint),
                  ),
                ),
          ),
          h(
            'div',
            {
              style: {
                padding: '7px 14px',
                borderTop: `1px solid ${T.border}`,
                fontSize: 10.5,
                color: T.caption,
                fontFamily: T.fontCode,
              },
            },
            '↑↓ 选择 · ↵ 执行 · esc 关闭 · ctrl/⌘+K 唤出',
          ),
        ),
      )
    }

    // -----------------------------------------------------------------
    // Code block tools: language tag, line count, collapse.
    // -----------------------------------------------------------------
    const CODE_TOOL_SKIP = new Set(['plot', 'flow', 'sequence', 'tree', 'er', 'gantt', 'math', 'diff', 'patch'])

    function CodeFenceTools({ lang, code, streaming, children }) {
      const [collapsed, setCollapsed] = useState(false)
      const language = String(lang || '').toLowerCase()
      const lineCount = String(code || '').split('\n').length
      if (CODE_TOOL_SKIP.has(language)) return children
      if (!children) return null
      const collapsible = !streaming && lineCount > 24
      return h(
        'div',
        { style: { position: 'relative' } },
        h(
          'div',
          {
            style: {
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '0 2px 4px',
              fontSize: 10.5,
              color: T.caption,
              fontFamily: T.fontCode,
            },
          },
          h('span', null, language || 'text'),
          h('span', { style: { opacity: 0.6 } }, `${lineCount} 行`),
          collapsible
            ? h(
                'button',
                {
                  type: 'button',
                  onClick: () => setCollapsed((prev) => !prev),
                  style: {
                    appearance: 'none',
                    border: 'none',
                    background: 'transparent',
                    color: T.caption,
                    fontFamily: T.fontCode,
                    fontSize: 10.5,
                    cursor: 'pointer',
                    padding: '0 2px',
                    textDecoration: 'underline',
                  },
                },
                collapsed ? '展开' : '折叠',
              )
            : null,
        ),
        h(
          'div',
          {
            style: collapsed
              ? {
                  maxHeight: 120,
                  overflow: 'hidden',
                  WebkitMaskImage: 'linear-gradient(#000 55%, transparent)',
                  maskImage: 'linear-gradient(#000 55%, transparent)',
                }
              : null,
          },
          children,
        ),
      )
    }

    // -----------------------------------------------------------------
    // Bottom info bar — the composer dock row.
    //
    // Complements the engine's native dock instead of repeating it: context
    // usage, token counts, cache hit, speed, TTFT and turns/steps already live
    // in the native ContextMeter / ActivityPill / UsagePill, so this row only
    // adds what the engine has no account data for — the provider identity of a
    // gateway route and its spend. Spend comes from the host-side ledger
    // (/api/dsh-toolkit/usage), so a local gateway route shows its real model
    // name and its list-price cost instead of "unsupported".
    // -----------------------------------------------------------------
    const BOTTOM_INFO_DENSITY_KEY = 'dsh-toolkit.bottom-info.density.v1'
    const BOTTOM_INFO_FIELDS_KEY = 'dsh-toolkit.bottom-info.fields.v1'
    const BOTTOM_INFO_USAGE_ROUTE = '/api/dsh-toolkit/usage'

    const BOTTOM_INFO_FIELDS = [
      { id: 'model', labelKey: 'bi.field.model' },
      { id: 'sessionCost', labelKey: 'bi.field.sessionCost' },
      { id: 'clock', labelKey: 'bi.field.clock' },
      { id: 'todayCost', labelKey: 'bi.field.todayCost' },
      { id: 'monthCost', labelKey: 'bi.field.monthCost' },
      { id: 'totalCost', labelKey: 'bi.field.totalCost' },
    ]

    // Compact mode keeps the row short: only the first few enabled fields show.
    const BOTTOM_INFO_COMPACT_LIMIT = 3

    const BOTTOM_INFO_DEFAULT_FIELDS = Object.freeze({
      model: true,
      sessionCost: true,
      clock: true,
      todayCost: false,
      monthCost: false,
      totalCost: false,
    })

    const bottomInfoWatchers = new Set()

    function readBottomDensity() {
      const raw = readStore(BOTTOM_INFO_DENSITY_KEY, 'compact')
      return raw === 'full' ? 'full' : 'compact'
    }

    function writeBottomDensity(next) {
      writeStore(BOTTOM_INFO_DENSITY_KEY, next === 'full' ? 'full' : 'compact')
      for (const watcher of [...bottomInfoWatchers]) {
        try {
          watcher()
        } catch {
          // One dead watcher must not block the writer.
        }
      }
    }

    function readBottomFields() {
      const stored = readStore(BOTTOM_INFO_FIELDS_KEY, null)
      const out = {}
      for (const field of BOTTOM_INFO_FIELDS) {
        out[field.id] =
          stored && typeof stored[field.id] === 'boolean'
            ? stored[field.id]
            : Boolean(BOTTOM_INFO_DEFAULT_FIELDS[field.id])
      }
      return out
    }

    function writeBottomFields(next) {
      writeStore(BOTTOM_INFO_FIELDS_KEY, next)
      for (const watcher of [...bottomInfoWatchers]) {
        try {
          watcher()
        } catch {
          // One dead watcher must not block the writer.
        }
      }
    }

    function bottomInfoCount(value) {
      const n = Number(value)
      return Number.isFinite(n) && n > 0 ? n : 0
    }

    function compactTokens(value) {
      const n = bottomInfoCount(value)
      if (n < 1000) return String(Math.round(n))
      if (n < 1e6) return `${(n / 1000).toFixed(n < 1e4 ? 1 : 0)}k`
      return `${(n / 1e6).toFixed(2)}M`
    }

    function moneyText(cost, currency) {
      if (typeof cost !== 'number' || !Number.isFinite(cost)) return ''
      const symbol = currency === 'USD' ? '$' : '￥'
      if (cost === 0) return `${symbol}0`
      if (cost < 0.0001) return `<${symbol}0.0001`
      if (cost < 0.01) return `${symbol}${cost.toFixed(4)}`
      if (cost < 1) return `${symbol}${cost.toFixed(3)}`
      if (cost < 100) return `${symbol}${cost.toFixed(2)}`
      return `${symbol}${cost.toFixed(1)}`
    }

    function clockText(now) {
      const d = new Date(now)
      const pad = (n) => String(n).padStart(2, '0')
      return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
    }

    // modlens wraps a text-only model in a vision bridge: it registers a
    // `modlens-<upstream>` (or `deepseek-modlens`) provider whose display names
    // carry a " (modlens vision)" suffix, while the billed model stays the
    // upstream one. The bar shows the underlying model and keeps a compact
    // "vision" marker for the extra layer.
    const MODLENS_NAME_SUFFIX = /\s*\(modlens vision\)\s*$/i
    function bottomInfoName(value) {
      return typeof value === 'string' ? value.replace(MODLENS_NAME_SUFFIX, '') : ''
    }
    function bottomInfoVision(rawProvider, rawModelName) {
      if (typeof rawProvider === 'string' && (/^modlens-/.test(rawProvider) || rawProvider === 'deepseek-modlens')) return true
      return typeof rawModelName === 'string' && MODLENS_NAME_SUFFIX.test(rawModelName)
    }

    // Model resolution mirrors the native stats row: the provider's display
    // name and the model's display name from the model directory, with both
    // raw ids as the fallback so a gateway route still shows something real.
    function bottomInfoModel(ctx, sessionId) {
      try {
        if (!ctx || typeof ctx.get !== 'function' || !sessionId) return null
        const service = ctx.get('modelDirectories')
        if (!service || typeof service.directoryFor !== 'function') return null
        const directory = service.directoryFor(sessionId)
        const snapshot = directory && directory.store && directory.store.getSnapshot()
        if (!snapshot || !snapshot.current) return null
        const provider = snapshot.current.provider
        const model = snapshot.current.model
        const group = Array.isArray(snapshot.groups) ? snapshot.groups.find((entry) => entry.id === provider) : undefined
        const modelEntry = group && Array.isArray(group.models) ? group.models.find((entry) => entry.id === model) : undefined
        const rawProviderName = (group && group.name) || provider || ''
        const rawModelName = (modelEntry && modelEntry.name) || model || ''
        return {
          provider,
          model,
          providerDisplay: bottomInfoName(rawProviderName),
          modelDisplay: bottomInfoName(rawModelName),
          vision: bottomInfoVision(provider, rawModelName),
        }
      } catch {
        return null
      }
    }

    // Spend is the one figure the projections cannot supply: ask the host ledger
    // once per turn (debounced) and keep the last answer while the next lands.
    function useSessionUsage(sessionId, revision) {
      const [usage, setUsage] = useState(null)
      useEffect(() => {
        if (!sessionId) {
          setUsage(null)
          return undefined
        }
        let cancelled = false
        const controller = typeof AbortController === 'function' ? new AbortController() : null
        const timer = setTimeout(() => {
          fetch(`${BOTTOM_INFO_USAGE_ROUTE}?session=${encodeURIComponent(sessionId)}`, {
            credentials: 'same-origin',
            signal: controller ? controller.signal : undefined,
          })
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
              if (!cancelled && data && data.ok) setUsage(data)
            })
            .catch(() => {
              // Ledger unavailable: the other fields keep the row useful.
            })
        }, 350)
        return () => {
          cancelled = true
          clearTimeout(timer)
          if (controller) controller.abort()
        }
      }, [sessionId, revision])
      return usage
    }

    function BottomInfoBar(props) {
      const tr = typeof props.t === 'function' ? props.t : (key) => key
      const stats = props.useProjection ? props.useProjection('sessionStats') : undefined
      const [density, setDensity] = useState(readBottomDensity)
      const [fields, setFields] = useState(readBottomFields)
      const [now, setNow] = useState(() => Date.now())

      useEffect(() => {
        const sync = () => {
          setDensity(readBottomDensity())
          setFields(readBottomFields())
        }
        bottomInfoWatchers.add(sync)
        return () => {
          bottomInfoWatchers.delete(sync)
        }
      }, [])

      useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 1000)
        return () => clearInterval(timer)
      }, [])

      const sessionId =
        props.sessionId ||
        (props.session && props.session.sessionId) ||
        (() => {
          try {
            return SVC && SVC.sessions && SVC.sessions.list.getSnapshot().current
          } catch {
            return undefined
          }
        })()

      const revision = stats ? `${bottomInfoCount(stats.turns)}:${bottomInfoCount(stats.steps)}` : ''
      const remote = useSessionUsage(sessionId, revision)
      const models = bottomInfoModel(SVC, sessionId)
      const currency = (remote && remote.currency) || 'CNY'
      const sessionCost = remote && remote.session ? remote.session.cost : null
      const unpriced = remote && remote.session ? bottomInfoCount(remote.session.unpricedTokens) : 0

      const show = (id) => fields[id] !== false
      const nodes = []
      const push = (key, node) => nodes.push(h('span', { key, style: { whiteSpace: 'nowrap' } }, node))

      if (show('model')) {
        push(
          'model',
          models && (models.providerDisplay || models.modelDisplay)
            ? h(
                'span',
                null,
                models.providerDisplay
                  ? h('span', { style: { color: T.tertiary } }, `${models.providerDisplay} · `)
                  : null,
                models.modelDisplay || models.model || '',
                models.vision
                  ? h('span', { style: { color: T.caption, marginLeft: 4, fontSize: FONT_SMALL } }, tr('bi.vision'))
                  : null,
              )
            : h('span', { style: { color: T.caption } }, tr('bi.modelUnknown')),
        )
      }
      if (show('sessionCost') && sessionCost != null) {
        push(
          'sessionCost',
          h(
            'span',
            { title: unpriced > 0 ? `${tr('bi.unpriced')}: ${compactTokens(unpriced)} tok` : undefined },
            h('span', { style: { color: T.caption } }, 'cost '),
            moneyText(sessionCost, currency),
            unpriced > 0 ? h('span', { style: { color: T.caption } }, ' +') : null,
          ),
        )
      }
      const rollups = [
        ['todayCost', remote && remote.today],
        ['monthCost', remote && remote.month],
        ['totalCost', remote && remote.total],
      ]
      for (const [key, bucket] of rollups) {
        if (!show(key) || !bucket) continue
        push(
          key,
          h(
            'span',
            null,
            h('span', { style: { color: T.caption } }, tr(`bi.short.${key}`)),
            moneyText(bucket.cost, currency),
          ),
        )
      }
      if (show('clock')) {
        push('clock', h('span', { style: { color: T.caption } }, clockText(now)))
      }

      const visible = density === 'full' ? nodes : nodes.slice(0, BOTTOM_INFO_COMPACT_LIMIT)

      return h(
        'div',
        {
          'data-dsh-toolkit': 'bottom-info',
          title: tr('bi.toggle'),
          onClick: () => writeBottomDensity(density === 'full' ? 'compact' : 'full'),
          style: {
            display: 'flex',
            flexWrap: density === 'full' ? 'wrap' : 'nowrap',
            alignItems: 'center',
            gap: density === 'full' ? '4px 12px' : 10,
            padding: '2px 4px 0',
            minHeight: 18,
            overflow: 'hidden',
            fontSize: 11,
            lineHeight: 1.5,
            color: T.secondary,
            fontFamily: T.fontCode,
            cursor: 'pointer',
            userSelect: 'none',
          },
        },
        visible,
      )
    }

    function BottomInfoSection({ tr }) {
      const [density, setDensity] = useState(readBottomDensity)
      const [fields, setFields] = useState(readBottomFields)

      useEffect(() => {
        const sync = () => {
          setDensity(readBottomDensity())
          setFields(readBottomFields())
        }
        bottomInfoWatchers.add(sync)
        return () => {
          bottomInfoWatchers.delete(sync)
        }
      }, [])

      return h(
        'div',
        {
          style: {
            display: 'flex',
            flexDirection: 'column',
            border: `1px solid ${T.border}`,
            borderRadius: T.radiusMd,
            background: T.base,
            overflow: 'hidden',
          },
        },
        h('div', { style: { padding: '10px 12px', fontSize: FONT_SMALL, fontWeight: 600, color: T.text, borderBottom: `1px solid ${T.border}` } }, tr('bi.settings.title')),
        h('div', { style: { padding: '8px 12px 0', fontSize: FONT_SMALL, color: T.secondary, lineHeight: 1.6 } }, tr('bi.settings.intro')),
        h(
          'label',
          { style: { display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px 4px', fontSize: FONT_SMALL, color: T.secondary, cursor: 'pointer' } },
          h('input', {
            type: 'checkbox',
            checked: density === 'full',
            onChange: (event) => writeBottomDensity(event.target.checked ? 'full' : 'compact'),
          }),
          tr('bi.settings.full'),
        ),
        h(
          'div',
          {
            style: {
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              gap: '4px 12px',
              padding: '6px 12px 12px',
            },
          },
          BOTTOM_INFO_FIELDS.map((field) =>
            h(
              'label',
              {
                key: field.id,
                style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: FONT_SMALL, color: T.secondary, cursor: 'pointer' },
              },
              h('input', {
                type: 'checkbox',
                checked: fields[field.id] !== false,
                onChange: (event) => writeBottomFields({ ...readBottomFields(), [field.id]: event.target.checked }),
              }),
              tr(field.labelKey),
            ),
          ),
        ),
      )
    }

    // -----------------------------------------------------------------
    // Plugin body.
    // -----------------------------------------------------------------
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'dsh-toolkit: dictionaries')
      const t = ctx.locale.bind(NS)
      // Registered up front: the merged dock shows jobs wording whether or not
      // the jobs feature itself is switched on.
      ctx.effect(
        () => ctx.locale.register(JobsMonitor.NS, { zh: JobsMonitor.ZH, en: JobsMonitor.EN }),
        'dsh-toolkit: jobs dictionaries',
      )
      const jobsT = ctx.locale.bind(JobsMonitor.NS)
      SVC = ctx

      // Browser notifications — mounted up front because the presence beat is
      // what tells the host whether its Windows toast would be a duplicate.
      ctx.effect(() => {
        let dispose = null
        const sync = () => {
          if (dispose) {
            dispose()
            dispose = null
          }
          if (!isFeatureEnabled('notifications')) return
          dispose = startBrowserNotify(ctx)
        }
        sync()
        const unsubscribe = subscribeFeatureChanges(sync)
        return () => {
          unsubscribe()
          if (dispose) dispose()
          dispose = null
        }
      }, 'dsh-toolkit: browser notifications')

      // Settings panel: keep the wheel/trackpad scroll inside the panel's own
      // scroller. Without `overscroll-behavior: contain` the scroll chains past
      // the boundary into the page and Chromium replays its overscroll bounce on
      // every further tick — the "sticky / rubber-band" feel at the top and
      // bottom of a long section. Scoped to the settings dialog only.
      if (typeof document !== 'undefined' && !document.getElementById('dsh-toolkit-scroll-css')) {
        const el = document.createElement('style')
        el.id = 'dsh-toolkit-scroll-css'
        el.textContent = '[data-shortcut-modal="settings"] > [class*="_options"] { overscroll-behavior: contain; transform: translateZ(0); }'
        ;(document.head || document.body).appendChild(el)
      }

      // Settings page: the feature switches.
      ctx.slots.inject('settings.section', () =>
        ctx.slots.register(
          {
            name: 'settings.section',
            id: 'dsh-toolkit',
            order: 55,
            locale: NS,
            label: () => t('section.label'),
          },
          ToolkitSettings,
        ),
      )

      // Composer dock — registered at priority -1000 so this row shadows the
      // engine's own stats row (priority 0) while the feature is on; turning the
      // feature off restores the native row.
      ctx.effect(() => {
        let disposeBar = null
        const sync = () => {
          if (disposeBar) {
            disposeBar()
            disposeBar = null
          }
          if (!isFeatureEnabled('bottom-info')) return
          disposeBar = ctx.slots.inject('conversation.composer.dock', () =>
            ctx.slots.register(
              { name: 'conversation.composer.dock', id: 'dsh-toolkit/bottom-info', priority: -1000 },
              (slotProps) => h(BottomInfoBar, { ...slotProps, t }),
            ),
          )
        }
        sync()
        const unsubscribe = subscribeFeatureChanges(sync)
        return () => {
          unsubscribe()
          if (disposeBar) disposeBar()
          disposeBar = null
        }
      }, 'dsh-toolkit: bottom info bar')

      // Merged dock — active sessions and background jobs share one floating entry
      // and one panel with two collapsible sections. Mounted while either feature
      // is on; the panel stays open until its own toggle closes it.
      ctx.effect(() => {
        let disposeDock = null
        const sync = () => {
          const sessionsOn = isFeatureEnabled('active-sessions')
          const jobsService = ctx.jobs
          const jobsOn = isFeatureEnabled('jobs-monitor') && Boolean(jobsService)
          if (disposeDock) {
            disposeDock()
            disposeDock = null
          }
          if (!sessionsOn && !jobsOn) return
          disposeDock = ctx.slots.inject('shell.overlay', () =>
            ctx.slots.register(
              {
                name: 'shell.overlay',
                id: 'dsh-toolkit/dock',
                order: 50,
                locale: NS,
                inject: () => ({
                  openSession: (id) => ctx.uiWorkspace.openSession(id),
                  watchRows: (id) => jobsService.watchRows(id),
                  jt: jobsT,
                  hooks: { jobs: jobsService.state, sessions: ctx.sessions.list },
                  flags: { sessions: sessionsOn, jobs: jobsOn },
                }),
              },
              ToolkitDock,
            ),
          )
        }
        sync()
        const unsubscribe = subscribeFeatureChanges(sync)
        return () => {
          unsubscribe()
          if (disposeDock) disposeDock()
          disposeDock = null
        }
      }, 'dsh-toolkit: merged dock')

      // Credentials page — migrated from the standalone @local plugin. It takes
      // over the 'credentials' settings section while its switch is on.
      // Padlock nav glyph for the credentials section. The host renders
      // 'settings.section.icon' with {only: <section id>} and falls back to
      // its gear when the id is unregistered, so registering this id swaps
      // only the credentials row — every other section keeps its glyph.
      const CredSectionIcon = ({ size, active }) => h('svg', {
        viewBox: '0 0 24 24',
        width: size,
        height: size,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
      },
        h('rect', { x: 5, y: 10.5, width: 14, height: 9.5, rx: 2 }),
        h('path', { d: 'M8 10.5V7a4 4 0 0 1 8 0v3.5' }),
        h('circle', { cx: 12, cy: 15.2, r: 1.3 }))

      ctx.effect(() => {
        let disposePage = null
        const syncPage = () => {
          if (disposePage) {
            disposePage()
            disposePage = null
          }
          if (!isFeatureEnabled('credentials')) return
          const offSection = ctx.slots.inject('settings.section', () =>
            ctx.slots.register(
              {
                name: 'settings.section',
                id: 'credentials',
                order: 25,
                locale: NS,
                label: () => t('cred.nav'),
              },
              CredentialsPage,
            ),
          )
          const offIcon = ctx.slots.inject('settings.section.icon', () =>
            ctx.slots.register(
              {
                name: 'settings.section.icon',
                id: 'credentials',
              },
              CredSectionIcon,
            ),
          )
          disposePage = () => {
            offSection()
            offIcon()
          }
        }
        syncPage()
        const unsubscribe = subscribeFeatureChanges(syncPage)
        return () => {
          unsubscribe()
          if (disposePage) disposePage()
          disposePage = null
        }
      }, 'dsh-toolkit: credentials page')

      // Plugin diagnostics — migrated from @ragnoryok1/dsh-plugin-doctor: a
      // 「诊断」tab added to the built-in Plugins settings page.
      ctx.effect(() => {
        let disposeTab = null
        const sync = () => {
          if (disposeTab) {
            disposeTab()
            disposeTab = null
          }
          if (!isFeatureEnabled('diagnostics')) return
          disposeTab = ctx.slots.inject('settings.plugins.tab', () =>
            ctx.slots.register(
              {
                name: 'settings.plugins.tab',
                id: 'dsh-toolkit/diagnostics',
                order: 20,
                locale: NS,
                label: () => t('doctor.tab'),
                inject: () => ({ t, check: () => diagnosePlugins(ctx, t) }),
              },
              DoctorTab,
            ),
          )
        }
        sync()
        const unsubscribe = subscribeFeatureChanges(sync)
        return () => {
          unsubscribe()
          if (disposeTab) disposeTab()
          disposeTab = null
        }
      }, 'dsh-toolkit: plugin diagnostics')

      // Diagram fences — plot / flow plus the extra kinds (sequence / tree /
      // ER / Gantt) share one switch and one registration round.
      ctx.effect(() => {
        let disposeFence = null
        const syncFence = () => {
          if (disposeFence) {
            disposeFence()
            disposeFence = null
          }
          if (!isFeatureEnabled('diagrams')) return
          const offs = []
          const offPlot = ctx.slots.inject('conversation.chat.markdown.fence', () =>
            ctx.slots.register(
              { name: 'conversation.chat.markdown.fence', key: 'plot', id: 'dsh-toolkit/fence/plot' },
              PlotFence,
            ),
          )
          const offFlow = ctx.slots.inject('conversation.chat.markdown.fence', () =>
            ctx.slots.register(
              { name: 'conversation.chat.markdown.fence', key: 'flow', id: 'dsh-toolkit/fence/flow' },
              FlowFence,
            ),
          )
          if (typeof offPlot === 'function') offs.push(offPlot)
          if (typeof offFlow === 'function') offs.push(offFlow)
          const extras = {
            sequence: SequenceFence,
            tree: TreeFence,
            er: ErFence,
            gantt: GanttFence,
          }
          for (const [key, component] of Object.entries(extras)) {
            try {
              offs.push(ctx.slots.register({
                name: 'conversation.chat.markdown.fence',
                id: 'dsh-toolkit/fence/' + key,
                key,
                order: -100,
                component,
              }))
            } catch (error) {
              // A hot reload can leave the previous fiber registered; the slot
              // already renders this fence, so skipping it is correct.
              console.warn('[dsh-toolkit] ' + key + ' fence already registered:', error)
            }
          }
          disposeFence = () => { for (const off of offs) off() }
        }
        syncFence()
        const unsubscribe = subscribeFeatureChanges(syncFence)
        return () => {
          unsubscribe()
          if (disposeFence) disposeFence()
          disposeFence = null
        }
      }, 'dsh-toolkit: diagram fences')

      // background jobs — the conversation tab. The global view lives in the
      // merged dock above.
      ctx.effect(() => {
        let disposeTab = null
        const syncJobs = () => {
          if (disposeTab) {
            disposeTab()
            disposeTab = null
          }
          if (!isFeatureEnabled('jobs-monitor')) return
          const jobs = ctx.jobs
          if (!jobs) return
          disposeTab = ctx.slots.inject('conversation.view', () =>
            ctx.slots.register({
              name: 'conversation.view',
              id: 'dsh-toolkit/jobs/tab',
              order: 20,
              locale: JobsMonitor.NS,
              label: () => jobsT('tab.label'),
              inject: (sessionId) => ({
                focusSessionId: sessionId,
                watchRows: (id) => jobs.watchRows(id),
                hooks: { jobs: jobs.state },
              }),
            }, JobsMonitor.SessionJobsView),
          )
        }
        syncJobs()
        const unsubscribe = subscribeFeatureChanges(syncJobs)
        return () => {
          unsubscribe()
          if (disposeTab) disposeTab()
          disposeTab = null
        }
      }, 'dsh-toolkit: jobs conversation tab')

      // Session actions: export and tags live in the session context menu, so
      // nothing is added to the title bar. The trailing dot still shows a tag
      // at a glance while the row is idle.
      ctx.effect(() => {
        const owned = { menu: null, dot: null }
        const sync = () => {
          if (owned.menu) {
            owned.menu()
            owned.menu = null
          }
          if (owned.dot) {
            owned.dot()
            owned.dot = null
          }
          const exportOn = isFeatureEnabled('session-export')
          const tagsOn = isFeatureEnabled('session-tags')
          if (!exportOn && !tagsOn) return
          owned.menu = ctx.contextMenus.register({
            id: 'dsh-toolkit/session-actions',
            target: 'session',
            order: 400,
            observe: () => [ctx.locale],
            resolve: ({ sessionId }) => {
              const items = []
              if (isFeatureEnabled('session-export')) {
                items.push({
                  id: 'export-md',
                  label: t('menu.exportMd'),
                  run: () => {
                    downloadSessionExport(sessionId, 'md').catch((error) =>
                      console.warn('[dsh-toolkit] session export failed:', error),
                    )
                  },
                })
                items.push({
                  id: 'export-html',
                  label: t('menu.exportHtml'),
                  run: () => {
                    downloadSessionExport(sessionId, 'html').catch((error) =>
                      console.warn('[dsh-toolkit] session export failed:', error),
                    )
                  },
                })
              }
              if (isFeatureEnabled('session-tags')) {
                const tagged = readTagOf(sessionId)
                items.push({
                  id: 'tag-set',
                  label: tagged ? t('menu.tagEdit') : t('menu.tagSet'),
                  separatorBefore: items.length > 0,
                  run: () => openTagEditor(sessionId),
                })
                if (tagged) {
                  items.push({
                    id: 'tag-clear',
                    label: t('menu.tagClear'),
                    run: () => {
                      const next = readSessionTags()
                      delete next[sessionId]
                      writeSessionTags(next)
                    },
                  })
                }
              }
              return items
            },
          })
          owned.dot = ctx.slots.inject('sidebar.session.row.trailing', () =>
            ctx.slots.register(
              { name: 'sidebar.session.row.trailing', id: 'dsh-toolkit/session-tag-dot' },
              SessionTagDot,
            ),
          )
        }
        sync()
        const unsubscribe = subscribeFeatureChanges(sync)
        return () => {
          unsubscribe()
          if (owned.menu) owned.menu()
          if (owned.dot) owned.dot()
        }
      }, 'dsh-toolkit: session actions')

      // Tag editor overlay: the context menu opens it, one host renders it.
      ctx.effect(() => {
        let dispose = null
        const sync = () => {
          if (dispose) {
            dispose()
            dispose = null
          }
          if (!isFeatureEnabled('session-tags')) return
          dispose = ctx.slots.inject('shell.overlay', () =>
            ctx.slots.register({ name: 'shell.overlay', id: 'dsh-toolkit/tag-editor' }, TagEditorHost),
          )
        }
        sync()
        const unsubscribe = subscribeFeatureChanges(sync)
        return () => {
          unsubscribe()
          if (dispose) dispose()
          dispose = null
        }
      }, 'dsh-toolkit: tag editor')

      // Command palette: a global Ctrl/⌘+K over sessions and feature switches.
      ctx.effect(() => {
        let dispose = null
        const sync = () => {
          if (dispose) {
            dispose()
            dispose = null
          }
          if (!isFeatureEnabled('command-palette')) return
          const openSession = (id) => ctx.uiWorkspace.openSession(id)
          dispose = ctx.slots.inject('shell.overlay', () =>
            ctx.slots.register(
              {
                name: 'shell.overlay',
                id: 'dsh-toolkit/command-palette',
                inject: () => ({ t: (key) => t(key), openSession }),
              },
              CommandPaletteHost,
            ),
          )
        }
        sync()
        const unsubscribe = subscribeFeatureChanges(sync)
        return () => {
          unsubscribe()
          if (dispose) dispose()
          dispose = null
        }
      }, 'dsh-toolkit: command palette')

      // Code block tools: a wildcard fence layer that decorates the shipped
      // code block with a language tag, line count and a collapse toggle. A
      // replacement layer (plot/flow/…) never renders children, so this one
      // stays out of the way; the skip set also covers our own diagrams.
      ctx.effect(() => {
        let dispose = null
        const sync = () => {
          if (dispose) {
            dispose()
            dispose = null
          }
          if (!isFeatureEnabled('code-fences')) return
          dispose = ctx.slots.inject('conversation.chat.markdown.fence', () =>
            ctx.slots.register(
              { name: 'conversation.chat.markdown.fence', id: 'dsh-toolkit/fence/code-tools', order: -100 },
              CodeFenceTools,
            ),
          )
        }
        sync()
        const unsubscribe = subscribeFeatureChanges(sync)
        return () => {
          unsubscribe()
          if (dispose) dispose()
          dispose = null
        }
      }, 'dsh-toolkit: code block tools')

      // Custom CSS: applied on load and whenever the switch or the text changes.
      ctx.effect(() => {
        const applyNow = () => {
          applyCustomCss(isFeatureEnabled('custom-css') ? readCustomCss() : '')
        }
        applyNow()
        const unsubscribe = subscribeFeatureChanges(applyNow)
        return () => {
          unsubscribe()
          applyCustomCss('')
        }
      }, 'dsh-toolkit: custom css')

      // Resize lock: one html flag plus its own stylesheet turn every layout
      // handle inert, so the switch (settings page or command palette) takes
      // effect immediately. The rules live here, not in UI_CSS: that sheet is
      // injected lazily by the fence renderers.
      ctx.effect(() => {
        const STYLE_ID = 'dsh-toolkit-resize-lock-css'
        const LOCK_CSS = [
          "html[data-dsh-toolkit-resize-lock] [data-side='left'],",
          "html[data-dsh-toolkit-resize-lock] [data-side='right'],",
          "html[data-dsh-toolkit-resize-lock] [data-side='sidebar'],",
          "html[data-dsh-toolkit-resize-lock] [data-side='rightbar'] {",
          '  pointer-events: none !important;',
          '}',
        ].join('\n')
        const dropStyle = () => {
          document.getElementById(STYLE_ID)?.remove()
        }
        const sync = () => {
          const on = isFeatureEnabled('resize-lock')
          const root = document.documentElement
          root.toggleAttribute('data-dsh-toolkit-resize-lock', on)
          if (!on) {
            dropStyle()
            return
          }
          if (document.getElementById(STYLE_ID)) return
          const el = document.createElement('style')
          el.id = STYLE_ID
          el.textContent = LOCK_CSS
          ;(document.head || document.body).appendChild(el)
        }
        sync()
        const unsubscribe = subscribeFeatureChanges(sync)
        return () => {
          unsubscribe()
          document.documentElement.removeAttribute('data-dsh-toolkit-resize-lock')
          dropStyle()
        }
      }, 'dsh-toolkit: resize lock')

      // restart / stop / hot reload — the client half mounts its own DOM.
      ctx.effect(() => {
        let dispose = null
        const mountRestart = () => {
          try {
            dispose = RestartClient.mount()
          } catch (error) {
            console.warn('[dsh-toolkit] restart mount failed:', error)
          }
        }
        const syncRestart = () => {
          if (!isFeatureEnabled('restart')) {
            if (dispose) {
              dispose()
              dispose = null
            }
            return
          }
          if (!dispose) mountRestart()
        }
        syncRestart()
        const unsubscribe = subscribeFeatureChanges(syncRestart)
        return () => {
          unsubscribe()
          if (dispose) dispose()
          dispose = null
        }
      }, 'dsh-toolkit: restart actions')
    }

    return {
      name: NS,
      inject: ['slots', 'locale', 'uiWorkspace', 'remote', 'remote.settings', 'remote.credentials', 'jobs', 'sessions', 'contextMenus'],
      apply,
    }
  },
})
