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
    }

    // -----------------------------------------------------------------
    // Plugin body.
    // -----------------------------------------------------------------
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'dsh-toolkit: dictionaries')
      const t = ctx.locale.bind(NS)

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
    }

    return {
      name: NS,
      inject: ['slots', 'locale', 'uiWorkspace'],
      apply,
    }
  },
})
