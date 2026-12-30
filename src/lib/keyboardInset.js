import { useEffect, useState } from 'react'

const COUNT_SELECTOR = '.inventory-count-session, .is-inventory-count-session-lock'
const FIELD_SELECTOR = 'input, textarea, select, [contenteditable="true"]'
const SHEET_FIELD_SELECTOR = '.chat-composer, .chat-sheet, .mobile-sheet, .mobile-host-reservation-inline-panel, .employee-modal, .stock-item-more-menu-panel, .notification-drawer, .supply-draft-preview'

/**
 * Keyboard overlap from the visual viewport.
 * iOS Safari and installed PWAs do not shrink the layout viewport.
 * Two different numbers, and mixing them up made typing jump
 * (Platon 2026-12-30, second video):
 * - `height`: the keyboard itself, innerHeight - visualViewport.height.
 *   Stable while typing, however far iOS pans the visual viewport.
 * - `kb`: the band still covered below the visible area,
 *   height - offsetTop. When iOS pans down to the focused field this
 *   falls to ~0 even though the keyboard is wide open, so anything
 *   keyed off it (is-keyboard-open, scroll-padding, reveal/restore
 *   scheduling) toggled off mid-typing and the page oscillated
 *   between the field and the page top. Sheets still lift by `kb`,
 *   because their geometry is relative to the visible band.
 */
export function keyboardOverlap(viewport, innerHeight) {
  const layoutHeight = Number(innerHeight) || 0
  if (!viewport) return { kb: 0, height: 0, vvh: layoutHeight, top: 0 }
  const height = Number(viewport.height) || 0
  const top = Number(viewport.offsetTop) || 0
  const keyboardHeight = Math.max(0, Math.round(layoutHeight - height))
  const kb = Math.max(0, Math.round(keyboardHeight - top))
  return {
    kb,
    height: keyboardHeight,
    vvh: Math.round(height || layoutHeight),
    top: Math.round(top),
  }
}

let subscribers = 0
let cleanups = []

export function publishKeyboardInset() {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { kb: 0, height: 0, vvh: 0, top: 0 }
  }
  const metrics = keyboardOverlap(window.visualViewport, window.innerHeight)
  const active = document.activeElement
  const inCount = Boolean(active?.closest?.(COUNT_SELECTOR))
  const root = document.documentElement
  root.style.setProperty('--kb', inCount ? '0px' : `${metrics.kb}px`)
  // Stable keyboard height for scroll-padding: the covered band (--kb)
  // shrinks as iOS pans, and a scroll-padding that changes under the
  // focused field makes iOS re-reveal it on the next keystroke.
  root.style.setProperty('--kb-height', inCount ? '0px' : `${metrics.height}px`)
  root.style.setProperty('--vvh', `${metrics.vvh || window.innerHeight}px`)
  root.style.setProperty('--vv-top', `${metrics.top}px`)
  const field = Boolean(active?.matches?.(FIELD_SELECTOR))
  const sheetField = Boolean(field && active.closest?.(SHEET_FIELD_SELECTOR))
  // Open is the keyboard's own height, never the covered band: panning
  // to the field must not read as "keyboard closed" mid-typing.
  document.body.classList.toggle('is-keyboard-open', !inCount && metrics.height >= 60)
  document.body.classList.toggle('is-composer-focused', !inCount && sheetField)
  return inCount ? { kb: 0, height: 0, vvh: metrics.vvh, top: metrics.top } : metrics
}

let chatPinGeneration = 0

/** Keep a pinned chat on the newest message after the iOS keyboard moves the viewport. */
export function keepChatPinned(win = typeof window === 'undefined' ? undefined : window) {
  if (!win?.document) return undefined
  // Only an open, pinned chat thread may reset the page scroll. Doing it on
  // every screen fought iOS while it scrolled a focused field (e.g. the
  // booking sheet) into view: each visualViewport scroll snapped back to 0,
  // so typing froze in the home-screen app.
  const node = win.document.querySelector('.app-shell.is-chat-thread .chat-messages')
  if (!node || node.dataset.chatStick !== '1') return undefined
  win.scrollTo?.(0, 0)
  const generation = ++chatPinGeneration
  node.dataset.chatHold = '1'
  const pin = () => {
    if (generation !== chatPinGeneration) return
    win.scrollTo?.(0, 0)
    node.scrollTop = node.scrollHeight
  }
  pin()
  const frame = win.requestAnimationFrame?.(pin)
  const timer = win.setTimeout(() => {
    if (generation !== chatPinGeneration) return
    pin()
    delete node.dataset.chatHold
  }, 300)
  return () => {
    if (frame != null) win.cancelAnimationFrame?.(frame)
    win.clearTimeout?.(timer)
    if (generation === chatPinGeneration) delete node.dataset.chatHold
  }
}

/**
 * Keep the focused field of a bottom sheet in view while the iOS keyboard is
 * open. The sheet is the scroller, so centre the field inside it.
 */
export function revealFocusedSheetField(win = typeof window === 'undefined' ? undefined : window) {
  const active = win?.document?.activeElement
  if (!active?.matches?.(FIELD_SELECTOR)) return false
  if (!active.closest?.(SHEET_FIELD_SELECTOR)) return false
  if (active.closest?.('.chat-composer')) return false
  active.scrollIntoView?.({ block: 'center', inline: 'nearest' })
  return true
}

function findFieldScroller(field, win) {
  let node = field?.parentElement
  while (node && node !== win.document.body && node !== win.document.documentElement) {
    const style = typeof win.getComputedStyle === 'function' ? win.getComputedStyle(node) : null
    if (style && /auto|scroll|overlay/.test(`${style.overflowY} ${style.overflow}`) && node.scrollHeight > node.clientHeight + 1) {
      return node
    }
    node = node.parentElement
  }
  return null
}

/**
 * Inline page fields (settings forms and the like) are not in a sheet, so
 * nothing revealed them: iOS panned the visual viewport, and any layout
 * change while typing left the field under the keyboard. After the keyboard
 * settles, scroll the field's own scroller by the smallest amount that puts
 * the field inside the visible band — never centre it, never move it when
 * it is already visible, so the page does not jump while typing.
 */
export function revealFocusedField(win = typeof window === 'undefined' ? undefined : window) {
  const active = win?.document?.activeElement
  if (!active?.matches?.(FIELD_SELECTOR)) return false
  if (active.closest?.('.chat-composer')) return false
  if (active.closest?.(COUNT_SELECTOR)) return false
  if (revealFocusedSheetField(win)) return true
  const viewport = win.visualViewport
  const { height: keyboardHeight, top: panTop } = keyboardOverlap(viewport, win.innerHeight)
  if (keyboardHeight < 60) return false
  // iOS already panned the visual viewport to the field: it is visible,
  // and scrolling the inner scroller now only fights that pan (the page
  // jumped between the field and the top while typing). Only reveal
  // when there is no pan and the field really is under the keyboard.
  if (panTop >= 60) return false
  const scroller = findFieldScroller(active, win)
  if (!scroller || typeof active.getBoundingClientRect !== 'function') return false
  const fieldBox = active.getBoundingClientRect()
  const portBox = scroller.getBoundingClientRect()
  const bandTop = Math.max(portBox.top, Number(viewport.offsetTop) || 0)
  const bandBottom = Math.min(portBox.bottom, (Number(viewport.offsetTop) || 0) + (Number(viewport.height) || 0))
  if (bandBottom - bandTop < 80) return false
  let delta = 0
  if (fieldBox.bottom > bandBottom - 12) delta = fieldBox.bottom - (bandBottom - 12)
  else if (fieldBox.top < bandTop + 12) delta = fieldBox.top - (bandTop + 12)
  if (Math.abs(delta) < 2) return false
  scroller.scrollTop = Math.max(0, (scroller.scrollTop || 0) + delta)
  return true
}

/** A real page or panel, not an iOS leftover offset on a shell that does not scroll. */
export function contentScrolls(node) {
  if (!node) return false
  const height = Number(node.scrollHeight) || 0
  const visible = Number(node.clientHeight) || 0
  return height > visible + 8
}

/**
 * iOS scrolls the whole page (window, not a scroller) to show a focused field.
 * Once the keyboard is gone, a leftover offset on a shell that does not scroll
 * shifts the layout (Platon t398u). Clear that offset. A settings page that
 * actually scrolls must stay where the reader left it.
 */
export function restorePageScroll(win = typeof window === 'undefined' ? undefined : window) {
  if (!win) return false
  const active = win.document?.activeElement
  if (active?.matches?.(FIELD_SELECTOR)) return false
  const x = Number(win.scrollX ?? win.pageXOffset) || 0
  const y = Number(win.scrollY ?? win.pageYOffset) || 0
  const root = win.document?.scrollingElement
  const pageScrolls = contentScrolls(root)
  const frames = [root, ...(win.document?.querySelectorAll?.('#root, .app-shell, .main-panel') || [])]
    .filter((node) => node && (node.scrollLeft || node.scrollTop || contentScrolls(node)))
  if (!x && !y && !frames.length) return false
  const keepY = pageScrolls ? y : 0
  if (x || y !== keepY) win.scrollTo?.(0, keepY)
  frames.forEach((node) => {
    const keepTop = contentScrolls(node) ? node.scrollTop : 0
    node.scrollLeft = 0
    if (node.scrollTop !== keepTop) node.scrollTop = keepTop
  })
  return true
}

/**
 * The app never scrolls sideways. iOS still pans the page left while it
 * reveals a focused field (t404u: layout moved ~75px under the island and
 * stayed there). Keep x at 0 on every keyboard event, without waiting for blur.
 */
export function pinPageX(win = typeof window === 'undefined' ? undefined : window) {
  if (!win) return false
  // While the keyboard is open iOS pans the visual viewport to the focused
  // field; window.scrollTo(0, y) here snapped that pan back to the top of
  // the page, so typing in a form far down the settings page jumped to the
  // page top with the field hidden under the keyboard (Platon 2026-12-30).
  // A sideways offset left after the keyboard closes is cleared by
  // restorePageScroll on blur instead.
  const active = win.document?.activeElement
  if (active?.matches?.(FIELD_SELECTOR)) return false
  if (win.document?.body?.classList?.contains('is-keyboard-open')) return false
  const viewport = win.visualViewport
  if (viewport && (Number(win.innerHeight) || 0) - (Number(viewport.height) || 0) >= 60) return false
  const x = Number(win.scrollX ?? win.pageXOffset) || 0
  const root = win.document?.scrollingElement
  const rootX = root ? Number(root.scrollLeft) || 0 : 0
  if (!x && !rootX) return false
  win.scrollTo?.(0, Number(win.scrollY ?? win.pageYOffset) || 0)
  if (root) root.scrollLeft = 0
  return true
}

let restoreTimer = 0
function scheduleScrollRestore() {
  window.clearTimeout(restoreTimer)
  // After the keyboard close animation, and again once it has settled.
  restoreTimer = window.setTimeout(() => {
    restorePageScroll()
    restoreTimer = window.setTimeout(() => restorePageScroll(), 250)
  }, 120)
}

let revealTimer = 0
function scheduleSheetReveal() {
  window.clearTimeout(revealTimer)
  // Wait for the keyboard animation, which resizes the visual viewport.
  revealTimer = window.setTimeout(() => revealFocusedField(), 280)
}

function bindKeyboardViewport() {
  const viewport = window.visualViewport
  let lastKeyboardHeight = 0
  const onViewport = () => {
    const { height: keyboardHeight } = publishKeyboardInset()
    pinPageX()
    keepChatPinned()
    // Act only on the keyboard opening or closing, never on pan or
    // suggestion-bar height changes while typing: re-arming reveal /
    // restore on every visual-viewport step is what oscillated the
    // page between the field and the top (Platon 2026-12-30).
    if (keyboardHeight >= 60 && lastKeyboardHeight < 60) scheduleSheetReveal()
    if (lastKeyboardHeight >= 60 && keyboardHeight < 60) scheduleScrollRestore()
    lastKeyboardHeight = keyboardHeight
  }
  const onFocus = () => {
    publishKeyboardInset()
    pinPageX()
    window.setTimeout(pinPageX, 300)
    keepChatPinned()
    scheduleSheetReveal()
  }
  const onBlur = () => window.setTimeout(() => {
    publishKeyboardInset()
    pinPageX()
    scheduleScrollRestore()
  }, 60)
  viewport?.addEventListener('resize', onViewport)
  viewport?.addEventListener('scroll', onViewport)
  window.addEventListener('focusin', onFocus)
  window.addEventListener('focusout', onBlur)
  publishKeyboardInset()
  cleanups = [
    () => viewport?.removeEventListener('resize', onViewport),
    () => viewport?.removeEventListener('scroll', onViewport),
    () => window.removeEventListener('focusin', onFocus),
    () => window.removeEventListener('focusout', onBlur),
  ]
}

function unbindKeyboardViewport() {
  window.clearTimeout(revealTimer)
  cleanups.forEach((fn) => fn())
  cleanups = []
  const root = document.documentElement
  root.style.removeProperty('--kb')
  root.style.removeProperty('--kb-height')
  root.style.removeProperty('--vvh')
  root.style.removeProperty('--vv-top')
  document.body.classList.remove('is-keyboard-open', 'is-composer-focused')
}

export function retainKeyboardInset() {
  subscribers += 1
  if (subscribers === 1) bindKeyboardViewport()
  return () => {
    subscribers = Math.max(0, subscribers - 1)
    if (subscribers === 0) unbindKeyboardViewport()
  }
}

export function useKeyboardInset(enabled = true) {
  const [metrics, setMetrics] = useState(() => ({ kb: 0, height: 0, vvh: 0, top: 0 }))

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return undefined
    const release = retainKeyboardInset()
    const sync = () => setMetrics(publishKeyboardInset())
    const viewport = window.visualViewport
    viewport?.addEventListener('resize', sync)
    viewport?.addEventListener('scroll', sync)
    window.addEventListener('focusin', sync)
    sync()
    return () => {
      viewport?.removeEventListener('resize', sync)
      viewport?.removeEventListener('scroll', sync)
      window.removeEventListener('focusin', sync)
      release()
    }
  }, [enabled])

  return metrics
}
