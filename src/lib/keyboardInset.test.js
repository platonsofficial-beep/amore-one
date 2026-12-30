import { describe, expect, it } from 'vitest'
import { keyboardOverlap, keepChatPinned, pinPageX, revealFocusedField, revealFocusedSheetField } from './keyboardInset'
import { clampOverlayLeft } from './safeInline'

describe('keyboardOverlap', () => {
  it('treats a shorter visual viewport as the keyboard', () => {
    expect(keyboardOverlap({ height: 500, offsetTop: 0 }, 844)).toEqual({
      kb: 344,
      height: 344,
      vvh: 500,
      top: 0,
    })
  })

  it('subtracts a scrolled visual viewport offset from the covered band only', () => {
    expect(keyboardOverlap({ height: 520, offsetTop: 40 }, 844)).toEqual({
      kb: 284,
      height: 324,
      vvh: 520,
      top: 40,
    })
  })

  it('keeps the keyboard height stable when iOS pans to the field (Platon 2026-12-30)', () => {
    // Fully panned: covered band is 0, but the keyboard is still open.
    // Keying is-keyboard-open / scroll-padding off kb toggled them off
    // mid-typing and the page oscillated field <-> top.
    expect(keyboardOverlap({ height: 500, offsetTop: 344 }, 844)).toEqual({
      kb: 0,
      height: 344,
      vvh: 500,
      top: 344,
    })
  })

  it('stays at zero when the visual viewport fills the layout viewport', () => {
    expect(keyboardOverlap({ height: 844, offsetTop: 0 }, 844).kb).toBe(0)
  })

  it('falls back to the layout height without a visual viewport', () => {
    expect(keyboardOverlap(null, 844)).toEqual({ kb: 0, height: 0, vvh: 844, top: 0 })
  })

  it('pins a stuck chat after the viewport moves, and leaves history alone', () => {
    const pins = []
    const node = {
      dataset: { chatStick: '1' },
      scrollHeight: 2000,
      scrollTop: 400,
    }
    const win = {
      document: { querySelector: () => node },
      scrollTo: () => pins.push('window'),
      requestAnimationFrame: (fn) => { fn(); return 1 },
      setTimeout: (fn) => { fn(); return 2 },
      clearTimeout() {},
      cancelAnimationFrame() {},
    }
    keepChatPinned(win)
    expect(node.scrollTop).toBe(2000)
    expect(pins.length).toBeGreaterThan(0)
    expect(node.dataset.chatHold).toBeUndefined()

    node.dataset = { chatStick: '0' }
    node.scrollTop = 100
    keepChatPinned(win)
    expect(node.scrollTop).toBe(100)
  })

  it('does not touch the page scroll outside a pinned chat', () => {
    const pins = []
    const win = { document: { querySelector: () => null }, scrollTo: () => pins.push('window') }
    expect(keepChatPinned(win)).toBeUndefined()
    expect(pins).toEqual([])
  })

  it('never snaps the visual viewport back while typing (Platon 2026-12-30)', () => {
    const scrolls = []
    const field = { matches: () => true }
    const win = {
      document: {
        activeElement: field,
        body: { classList: { contains: () => false } },
        scrollingElement: { scrollLeft: 40 },
      },
      scrollX: 40,
      scrollY: 0,
      innerHeight: 852,
      visualViewport: { height: 500, offsetTop: 300 },
      scrollTo: (...args) => scrolls.push(args),
    }
    // Focused field + keyboard open: iOS panned to the field, leave it.
    expect(pinPageX(win)).toBe(false)
    expect(scrolls).toEqual([])
    // Keyboard closed, no field: a leftover sideways offset is pinned.
    win.document.activeElement = { matches: () => false }
    win.visualViewport = { height: 852, offsetTop: 0 }
    expect(pinPageX(win)).toBe(true)
    expect(scrolls).toEqual([[0, 0]])
  })

  it('reveals an inline field by the smallest scroll, only when hidden', () => {
    const scroller = {
      scrollTop: 600,
      scrollHeight: 2400,
      clientHeight: 852,
      parentElement: null,
      getBoundingClientRect: () => ({ top: 0, bottom: 852 }),
    }
    const field = {
      matches: () => true,
      closest: () => null,
      parentElement: scroller,
      getBoundingClientRect: () => ({ top: 560, bottom: 604 }),
    }
    const win = {
      document: { activeElement: field, body: {}, documentElement: {} },
      innerHeight: 852,
      visualViewport: { height: 500, offsetTop: 0 },
      getComputedStyle: () => ({ overflowY: 'auto', overflow: '' }),
    }
    scroller.parentElement = win.document.body
    // Field bottom 604, visible band ends 500: scroll just enough (+116).
    expect(revealFocusedField(win)).toBe(true)
    expect(scroller.scrollTop).toBe(716)
    // Already visible: no movement, no jump while typing.
    field.getBoundingClientRect = () => ({ top: 200, bottom: 244 })
    expect(revealFocusedField(win)).toBe(false)
    expect(scroller.scrollTop).toBe(716)
    // Keyboard closed: never scroll.
    win.visualViewport = { height: 852, offsetTop: 0 }
    field.getBoundingClientRect = () => ({ top: 900, bottom: 944 })
    expect(revealFocusedField(win)).toBe(false)
    // iOS already panned to the field: never fight the pan, even though
    // the covered band (kb) now reads 0 with the keyboard wide open.
    win.visualViewport = { height: 500, offsetTop: 352 }
    field.getBoundingClientRect = () => ({ top: 560, bottom: 604 })
    expect(revealFocusedField(win)).toBe(false)
    expect(scroller.scrollTop).toBe(716)
  })

  it('centres the focused field of a bottom sheet', () => {
    const calls = []
    const field = {
      matches: () => true,
      closest: (sel) => (sel === '.chat-composer' ? null : {}),
      scrollIntoView: (opts) => calls.push(opts),
    }
    expect(revealFocusedSheetField({ document: { activeElement: field } })).toBe(true)
    expect(calls[0]).toMatchObject({ block: 'center' })
    expect(revealFocusedSheetField({ document: { activeElement: { matches: () => false } } })).toBe(false)
  })
})

describe('clampOverlayLeft', () => {
  it('keeps a menu inside an explicit minimum when no safe var is set', () => {
    expect(clampOverlayLeft(0, 180, 390, 12)).toBe(12)
    expect(clampOverlayLeft(400, 180, 390, 12)).toBe(198)
  })
})
