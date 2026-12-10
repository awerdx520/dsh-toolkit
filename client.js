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
        id: 'plot-flow',
        labelKey: 'feature.plot-flow.label',
        hintKey: 'feature.plot-flow.hint',
        defaultEnabled: true,
      },
    ]

    // -----------------------------------------------------------------
    // Feature switches: a tiny observable map persisted in localStorage.
    // -----------------------------------------------------------------
    function readEnabled() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY)
        const parsed = raw ? JSON.parse(raw) : null
        if (parsed && typeof parsed === 'object') return parsed
      } catch {
        // A corrupt or blocked store just means "nothing saved yet".
      }
      return {}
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
    // Surface 1: the active-sessions dock (shell.overlay).
    // -----------------------------------------------------------------
    const DOCK_STYLE = {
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

    const BUTTON_STYLE = {
      position: 'relative',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: 40,
      height: 40,
      padding: 0,
      border: `1px solid ${T.border}`,
      borderRadius: '50%',
      background: T.surface,
      color: T.text,
      boxShadow: T.elevation,
      cursor: 'pointer',
    }

    const PANEL_STYLE = {
      width: 340,
      maxHeight: '60vh',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
      border: `1px solid ${T.border}`,
      borderRadius: 14,
      background: T.surface,
      color: T.text,
      boxShadow: T.elevation,
      backdropFilter: T.blur,
    }

    function ActiveSessionsDock({ useSessions, useSessionStatus, openSession, t }) {
      const tr = typeof t === 'function' ? t : (key) => key
      const [open, setOpen] = useState(false)
      const rootRef = useRef(null)
      const ids = useSessions((state) => state.ids) ?? EMPTY_IDS
      const byId = useSessions((state) => state.byId) ?? EMPTY_MAP
      const status = useSessionStatus ? useSessionStatus((state) => state) ?? EMPTY_STATUS : EMPTY_STATUS

      const { unread, running } = useMemo(() => {
        const nextUnread = []
        const nextRunning = []
        for (const id of ids) {
          const sessionStatus = status.get(id)
          const summary = byId[id]
          if (!sessionStatus || !summary || summary.blank) continue
          const item = {
            id,
            title: summary.displayTitle || summary.title || id,
            where: basename(summary.cwd),
          }
          if (sessionStatus.completionUnread) nextUnread.push(item)
          else if (sessionStatus.running) nextRunning.push(item)
        }
        return { unread: nextUnread, running: nextRunning }
      }, [ids, byId, status])

      useEffect(() => {
        if (!open) return undefined
        const onPointerDown = (event) => {
          const root = rootRef.current
          if (root && !root.contains(event.target)) setOpen(false)
        }
        const onKeyDown = (event) => {
          if (event.key === 'Escape') setOpen(false)
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown)
        }
      }, [open])

      const total = unread.length + running.length
      const openSessionById = useCallback(
        (id) => {
          setOpen(false)
          openSession?.(id)
        },
        [openSession],
      )

      return h(
        'div',
        { ref: rootRef, style: DOCK_STYLE },
        open &&
          h(
            'div',
            { style: PANEL_STYLE, role: 'dialog', 'aria-label': tr('dock.title') },
            h(
              'div',
              {
                style: {
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '10px 12px',
                  borderBottom: `1px solid ${T.border}`,
                },
              },
              h('span', { style: { fontSize: FONT_SMALL, fontWeight: 600 } }, tr('dock.title')),
              h(
                'span',
                { style: { display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 } },
                running.length > 0 &&
                  h(
                    'span',
                    {
                      title: tr('dock.group.running'),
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
                    h('span', { style: { width: 6, height: 6, borderRadius: '50%', background: T.success } }),
                    `${tr('dock.group.running')} ${running.length}`,
                  ),
                h(
                  'button',
                  {
                    type: 'button',
                    onClick: () => setOpen(false),
                    'aria-label': tr('dock.close'),
                    style: {
                      border: 'none',
                      background: 'transparent',
                      color: T.secondary,
                      cursor: 'pointer',
                      fontSize: 16,
                      lineHeight: 1,
                      padding: 2,
                    },
                  },
                  '\u00d7',
                ),
              ),
            ),
            h(
              'div',
              { style: { overflowY: 'auto', padding: '6px 6px 10px' } },
              total === 0 && h('div', { style: { padding: '18px 8px', fontSize: FONT_SMALL, color: T.tertiary } }, tr('dock.empty')),
              unread.length > 0 &&
                h(
                  'div',
                  { style: { marginBottom: 4 } },
                  h(SectionTitle, { color: T.warn, text: `${tr('dock.group.unread')} ${unread.length}` }),
                  unread.map((item) => h(SessionRow, { key: item.id, item, dot: T.warn, onOpen: openSessionById, tr })),
                ),
              unread.length > 0 &&
                running.length > 0 &&
                h('div', { style: { height: 1, background: T.border, margin: '4px 8px 2px' } }),
              running.map((item) => h(SessionRow, { key: item.id, item, dot: T.success, onOpen: openSessionById, tr })),
            ),
          ),
        h(
          'button',
          {
            type: 'button',
            onClick: () => setOpen((value) => !value),
            title: tr('dock.label'),
            'aria-label': tr('dock.label'),
            style: BUTTON_STYLE,
          },
          h(
            'svg',
            { width: 18, height: 18, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
            h('path', {
              d: 'M2.5 3.5h11v6.6h-6.1L5 12.4V10.1H2.5z',
              stroke: 'currentColor',
              strokeWidth: 1.2,
              strokeLinejoin: 'round',
            }),
            h('path', { d: 'M5 6.1h6M5 8.2h4', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' }),
          ),
          unread.length > 0 &&
            h(
              'span',
              {
                style: {
                  position: 'absolute',
                  top: -3,
                  right: -3,
                  minWidth: 16,
                  height: 16,
                  padding: '0 4px',
                  borderRadius: 8,
                  background: T.warn,
                  color: T.warnLabel,
                  fontSize: 10,
                  fontWeight: 700,
                  lineHeight: '16px',
                  textAlign: 'center',
                  fontFamily: T.fontCode,
                },
              },
              String(unread.length),
            ),
          running.length > 0 &&
            h('span', {
              style: {
                position: 'absolute',
                bottom: -2,
                left: -2,
                width: 9,
                height: 9,
                borderRadius: '50%',
                background: T.success,
                border: `2px solid ${T.surface}`,
              },
            }),
        ),
      )
    }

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

    function SessionRow({ item, dot, onOpen, tr }) {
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
          h('span', { style: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, item.title),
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
        h('div', { style: { fontSize: 11, color: T.caption, fontFamily: T.fontCode } }, tr('settings.storage')),
      )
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
    const CRED_EYE = { position: 'absolute', right: 3, top: '50%', transform: 'translateY(-50%)', width: 26, height: 24, border: 'none', background: 'transparent', color: T.secondary, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0 }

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
      try {
        const remote = ctxRef && ctxRef.remote
        const desc = remote && remote.settings ? await remote.settings.describe() : null
        const text = JSON.stringify(desc || {})
        const re = /\$\{credential:([A-Za-z_][A-Za-z0-9_]*)\}/g
        let m
        while ((m = re.exec(text)) !== null) out.add(m[1])
      } catch (_) { /* describe is best effort */ }
      return [...out].sort()
    }

    function CredentialsPage({ t }) {
      const tr = typeof t === 'function' ? t : (k) => k
      const [refs, setRefs] = useState([])
      const [infos, setInfos] = useState({})
      const [edits, setEdits] = useState({})
      const [busy, setBusy] = useState({})
      const [reveals, setReveals] = useState({})
      const [hover, setHover] = useState(null)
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

      async function save(ref) {
        const value = edits[ref]
        if (!value) return
        setBusyFor(ref, true); setMsg('')
        try {
          await SVC.remote.credentials.set(ref, value)
          setEdits((e) => ({ ...e, [ref]: '' }))
          await describeRefs(refs)
          window.setTimeout(() => { describeRefs(refs) }, 900)
          setMsg(tr('cred.saved') + ': ' + ref)
        } catch (e) { setMsg(tr('cred.error') + ': ' + (e && e.message ? e.message : String(e))) }
        finally { setBusyFor(ref, false) }
      }

      async function remove(ref) {
        setBusyFor(ref, true); setMsg('')
        try {
          await SVC.remote.credentials.unset(ref)
          await describeRefs(refs)
          setMsg(tr('cred.removed') + ': ' + ref)
        } catch (e) { setMsg(tr('cred.error') + ': ' + (e && e.message ? e.message : String(e))) }
        finally { setBusyFor(ref, false) }
      }

      async function reveal(ref) {
        if (reveals[ref] != null) {
          setReveals((r) => { const next = { ...r }; delete next[ref]; return next })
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
        h('h3', { style: { margin: '0 0 6px' } }, tr('cred.title')),
        h('p', { style: { margin: '0 0 12px', fontSize: 13, color: T.secondary } }, tr('cred.desc')),
        msg ? h('div', { style: { marginBottom: 10, fontSize: 13, color: T.warnLabel } }, msg) : null,
        !refs.length
          ? h('div', { style: { fontSize: 13, color: T.secondary, padding: '12px 0' } }, tr('cred.empty'))
          : refs.map((ref) => {
            const info = infos[ref] || {}
            const configured = !!info.configured
            const shown = reveals[ref]
            const dirty = shown == null && (edits[ref] || '').length > 0
            const hovering = hover === ref
            return h('div', {
              key: ref,
              onMouseEnter: () => setHover(ref),
              onMouseLeave: () => setHover(null),
              style: { display: 'flex', alignItems: 'center', gap: 8, padding: '7px 0', borderBottom: '1px solid ' + T.border },
            },
              h('span', { style: CRED_DASH }, '-'),
              h('code', { title: ref, style: { fontSize: 13, minWidth: 120, maxWidth: 210, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: T.text } }, ref),
              configured ? credBadge(true, tr('cred.configured'), info.source ? tr('cred.source') + ': ' + info.source : undefined) : credBadge(false, tr('cred.notConfigured')),
              info.writable === false ? credBadge(false, tr('cred.readonly')) : null,
              h('div', { style: { position: 'relative', flex: 1, minWidth: 150, display: 'flex' } },
                h('input', {
                  type: shown != null ? 'text' : 'password',
                  readOnly: shown != null,
                  autoComplete: 'new-password',
                  value: shown != null ? shown : (edits[ref] || ''),
                  placeholder: tr('cred.value'),
                  style: { ...CRED_INPUT, width: '100%', paddingRight: 32, fontFamily: shown != null ? 'ui-monospace, monospace' : undefined },
                  onChange: (e) => { if (shown != null) return; setEdits((m) => ({ ...m, [ref]: e.target.value })) },
                  onKeyDown: (e) => { if (e.key === 'Enter' && shown == null) save(ref) },
                }),
                h('button', {
                  title: shown != null ? tr('cred.hide') : tr('cred.show'),
                  disabled: !!revealBusy[ref] || !configured,
                  onClick: () => reveal(ref),
                  style: CRED_EYE,
                }, revealBusy[ref] ? h('span', { style: { fontSize: 11 } }, '...') : credEyeIcon(shown != null))),
              h('div', { style: { display: 'flex', gap: 8, flexShrink: 0 } },
                h('button', { title: tr('cred.save'), disabled: !dirty || !!busy[ref], onClick: () => save(ref), style: { ...CRED_ICON_BTN, opacity: dirty && !busy[ref] ? 1 : 0.4, cursor: dirty && !busy[ref] ? 'pointer' : 'default' } }, busy[ref] ? '...' : credCheckIcon()),
                h('button', { title: tr('cred.unset'), disabled: !configured || !!busy[ref], onClick: () => remove(ref), style: { ...CRED_ICON_BTN, color: T.warnLabel, visibility: hovering && configured ? 'visible' : 'hidden' } }, credCrossIcon())))
          }),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, padding: '9px 0' } },
          h('span', { style: CRED_DASH }, '+'),
          h('input', {
            value: manual, placeholder: tr('cred.manualHint'),
            style: { ...CRED_INPUT, flex: 1, minWidth: 150 },
            onChange: (e) => setManual(e.target.value),
            onKeyDown: (e) => { if (e.key === 'Enter') addManual() },
          }),
          h('button', { title: tr('cred.manual'), disabled: !(manual || '').trim(), onClick: addManual, style: { ...CRED_ICON_BTN, opacity: (manual || '').trim() ? 1 : 0.4, cursor: (manual || '').trim() ? 'pointer' : 'default' } }, credCheckIcon())))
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
    // Dictionaries. The active locale picks one; keys fall back to the key
    // itself when a translation is missing.
    // -----------------------------------------------------------------
    const ZH = {
      'section.label': '功能合集',
      'settings.intro': '这里聚合了 dsh-toolkit 承载的小功能。关闭的功能不会出现在界面里，随时可以再打开。',
      'settings.storage': '开关状态保存在本机浏览器（localStorage），不随账号同步。',
      'feature.active-sessions.label': '活动会话',
      'feature.active-sessions.hint': '在右下角显示一个浮动图标：点开可查看所有工作区正在运行的会话，以及已完成但还没打开查看的会话。',
      'dock.label': '活动会话',
      'dock.title': '活动会话',
      'dock.close': '关闭',
      'dock.empty': '暂无活动会话',
      'dock.group.unread': '待查看',
      'dock.group.running': '进行中',
      'feature.credentials.label': '凭据设置',
      'feature.credentials.hint': '在设置页提供「凭据」页签：列出设置里引用的密钥、查看已存明文、写入与删除。',
      'cred.nav': '凭据',
      'cred.title': '凭据',
      'cred.desc': '管理设置中 ${credential:名称} 引用的密钥值。点输入框内的小眼睛显示或隐藏已保存的值，改动后点行尾的 ✓ 保存。',
      'cred.value': '新值',
      'cred.save': '保存',
      'cred.unset': '删除',
      'cred.show': '显示',
      'cred.hide': '隐藏',
      'cred.revealError': '读取值失败',
      'cred.configured': '已配置',
      'cred.notConfigured': '未配置',
      'cred.source': '来源',
      'cred.readonly': '只读',
      'cred.saved': '已保存',
      'cred.removed': '已删除',
      'cred.empty': '设置中未发现凭据引用，可在上方添加名称。',
      'cred.error': '错误',
      'cred.badName': '只能使用字母、数字、下划线，且以字母或下划线开头。',
      'cred.manual': '添加引用',
      'cred.manualHint': '凭据名称，例如 DS_TOKEN',
      'feature.plot-flow.label': 'plot / flow 图',
      'feature.plot-flow.hint': '对话里的 ```plot 画函数曲线（可缩放拖拽）、```flow 画流程/架构图（自动分层、点击高亮）。',
    }
    const EN = {
      'section.label': 'Toolkit',
      'settings.intro': 'Every small capability packed into dsh-toolkit lives here. A disabled feature disappears from the UI and can be switched back on at any time.',
      'settings.storage': 'Switches are stored in this browser (localStorage) and are not synced across devices.',
      'feature.active-sessions.label': 'Active sessions',
      'feature.active-sessions.hint': 'A floating icon in the bottom-right corner: open it to see every workspace session that is running now, plus finished sessions you have not opened yet.',
      'dock.label': 'Active sessions',
      'dock.title': 'Active sessions',
      'dock.close': 'Close',
      'dock.empty': 'No active sessions',
      'dock.group.unread': 'To review',
      'dock.group.running': 'Running',
      'feature.credentials.label': 'Credentials',
      'feature.credentials.hint': 'Adds a Credentials tab to Settings: list the secret references your settings use, reveal a stored value, write or remove one.',
      'cred.nav': 'Credentials',
      'cred.title': 'Credentials',
      'cred.desc': 'Manage secret values referenced as ${credential:NAME} in settings. Click the eye to reveal a stored value, then save with the check.',
      'cred.value': 'New value',
      'cred.save': 'Save',
      'cred.unset': 'Remove',
      'cred.show': 'Show',
      'cred.hide': 'Hide',
      'cred.revealError': 'Could not read value',
      'cred.configured': 'configured',
      'cred.notConfigured': 'not configured',
      'cred.source': 'Source',
      'cred.readonly': 'read-only',
      'cred.saved': 'Saved',
      'cred.removed': 'Removed',
      'cred.empty': 'No credential references found in settings. Add a name above.',
      'cred.error': 'Error',
      'cred.badName': 'Use letters, digits and underscores, starting with a letter or underscore.',
      'cred.manual': 'Add reference',
      'cred.manualHint': 'Reference name, e.g. DS_TOKEN',
      'feature.plot-flow.label': 'plot / flow fences',
      'feature.plot-flow.hint': 'Interactive ```plot function charts (zoom and drag) and ```flow diagrams (auto layered, click to highlight) inside chat.',
    }

    // -----------------------------------------------------------------
    // Plugin body.
    // -----------------------------------------------------------------
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'dsh-toolkit: dictionaries')
      const t = ctx.locale.bind(NS)
      SVC = ctx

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

      // Active sessions dock — mounted only while its feature switch is on.
      ctx.effect(() => {
        let disposeDock = null
        const sync = () => {
          if (disposeDock) {
            disposeDock()
            disposeDock = null
          }
          if (!isFeatureEnabled('active-sessions')) return
          disposeDock = ctx.slots.inject('shell.overlay', () =>
            ctx.slots.register(
              {
                name: 'shell.overlay',
                id: 'dsh-toolkit.active-sessions',
                order: 50,
                locale: NS,
                inject: () => ({ openSession: (id) => ctx.uiWorkspace.openSession(id) }),
              },
              ActiveSessionsDock,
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
      }, 'dsh-toolkit: active-sessions dock')

      // Credentials page — migrated from the standalone @local plugin. It takes
      // over the 'credentials' settings section while its switch is on.
      ctx.effect(() => {
        let disposePage = null
        const syncPage = () => {
          if (disposePage) {
            disposePage()
            disposePage = null
          }
          if (!isFeatureEnabled('credentials')) return
          disposePage = ctx.slots.inject('settings.section', () =>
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
        }
        syncPage()
        const unsubscribe = subscribeFeatureChanges(syncPage)
        return () => {
          unsubscribe()
          if (disposePage) disposePage()
          disposePage = null
        }
      }, 'dsh-toolkit: credentials page')

      // plot / flow fences — registered only while their switch is on.
      ctx.effect(() => {
        let disposeFence = null
        const syncFence = () => {
          if (disposeFence) {
            disposeFence()
            disposeFence = null
          }
          if (!isFeatureEnabled('plot-flow')) return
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
          disposeFence = () => {
            if (typeof offPlot === 'function') offPlot()
            if (typeof offFlow === 'function') offFlow()
          }
        }
        syncFence()
        const unsubscribe = subscribeFeatureChanges(syncFence)
        return () => {
          unsubscribe()
          if (disposeFence) disposeFence()
          disposeFence = null
        }
      }, 'dsh-toolkit: plot and flow fences')
    }

    return {
      name: NS,
      inject: ['slots', 'locale', 'uiWorkspace', 'remote', 'remote.settings', 'remote.credentials'],
      apply,
    }
  },
})
