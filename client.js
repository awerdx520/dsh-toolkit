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
    }

    return {
      name: NS,
      inject: ['slots', 'locale', 'uiWorkspace', 'remote', 'remote.settings', 'remote.credentials'],
      apply,
    }
  },
})
