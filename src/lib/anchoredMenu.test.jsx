/**
 * @vitest-environment jsdom
 */
import { createElement as h, act, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useCloseAnchoredMenuOnScroll } from './anchoredMenu'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

function Menu({ graceMs = 0, closeOnViewportChange = true }) {
  const [open, setOpen] = useState(true)
  const panelRef = useRef(null)
  useCloseAnchoredMenuOnScroll(open, () => setOpen(false), panelRef, { graceMs, closeOnViewportChange })
  return h('div', null,
    h('div', { id: 'page' }, 'page'),
    open ? h('ul', { ref: panelRef, id: 'menu' }, h('li', { id: 'menu-item' }, '17:00')) : null)
}

let root
let container
function render(props) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => root.render(h(Menu, props)))
}
const scrollOn = (el) => act(() => { el.dispatchEvent(new Event('scroll', { bubbles: true })) })

afterEach(() => { act(() => root?.unmount()); container?.remove(); vi.useRealTimers() })

describe('anchored menus close instead of detaching (Platon 2026-12-30)', () => {
  it('page scroll closes the menu', () => {
    render()
    scrollOn(document.getElementById('page'))
    expect(document.getElementById('menu')).toBeNull()
  })

  it('scrolling inside the menu keeps it open', () => {
    render()
    scrollOn(document.getElementById('menu'))
    scrollOn(document.getElementById('menu-item'))
    expect(document.getElementById('menu')).not.toBeNull()
  })

  it('grace period ignores the opening scroll, later scroll closes', () => {
    vi.useFakeTimers()
    vi.setSystemTime(1000)
    render({ graceMs: 700 })
    scrollOn(document.getElementById('page'))
    expect(document.getElementById('menu')).not.toBeNull()
    vi.setSystemTime(2000)
    scrollOn(document.getElementById('page'))
    expect(document.getElementById('menu')).toBeNull()
  })

  it('every anchored menu in the app uses the shared rule', () => {
    const files = [
      'src/components/TimeSelect.jsx',
      'src/components/auth/UserMenu.jsx',
      'src/components/reservations/ReservationDateField.jsx',
      'src/components/reservations/PhoneCountryPicker.jsx',
      'src/components/workspace/WorkspaceTimezonePicker.jsx',
      'src/components/stock/StockItemMoreMenu.jsx',
      'src/components/mobile/reservations/HostQueueToolbar.jsx',
      'src/components/mobile/reservations/MobileHostReservationStatusMenu.jsx',
      'src/components/floor/FloorSeatingSelector.jsx',
      'src/App.jsx',
    ]
    for (const file of files) {
      expect(readFileSync(file, 'utf8'), file).toContain('useCloseAnchoredMenuOnScroll')
    }
    // No anchored menu repositions on page scroll any more — that is what
    // left lists floating away from their field on iOS.
    for (const file of files) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/window\.addEventListener\('scroll', (placeMenu|updatePosition|updatePlacement|handleReposition|scheduleReposition)/)
    }
  })

  it('touch screens do not select app text, fields and chat stay copyable', () => {
    const css = readFileSync('src/index.css', 'utf8')
    expect(css).toMatch(/@media \(pointer: coarse\) \{[^}]*body \{[^}]*-webkit-user-select: none;/s)
    expect(css).toContain('-webkit-touch-callout: none')
    expect(css).toMatch(/input,\s*textarea,\s*\[contenteditable="true"\],\s*\.chat-messages,\s*\.legal-page,\s*\[data-selectable="true"\] \{[^}]*user-select: text;/s)
    const overlay = readFileSync('src/safeOverlay.css', 'utf8')
    // No auto-scroll while typing: page scroller scroll-padding is a
    // constant, never keyboard-sized (that made iOS re-reveal the
    // focused field on keystrokes and the page jumped).
    expect(overlay).toContain('scroll-padding-bottom: 24px;')
    expect(overlay).not.toContain('scroll-padding-bottom: calc(var(--kb-height')
    expect(overlay).toMatch(/\.time-select-menu,[^{]*\{[^}]*overscroll-behavior: contain;/s)
  })
})
