// Platon 2026-12-25: the chat / ? / bell circles must not float over
// scrolled content behind a solid rectangle. They hide while scrolling
// down and come back on scroll up or at the top of a screen.
export const TOP_CHROME_HIDDEN_CLASS = 'one-top-chrome-hidden'

const MAIN_SCROLLER_SELECTOR = [
  '.mobile-app-content',
  '.mobile-expanded-scroll',
  '.mobile-host-mode-screen',
  '.main-panel',
].join(', ')

// Sheets, menus and dialogs scroll on their own; the top circles are
// already hidden behind those, so their scrolling must not toggle them.
const IGNORED_SCROLLER_SELECTOR = [
  '[role="dialog"]',
  '.mobile-sheet-backdrop',
  '.chat-sheet-backdrop',
  '.employee-modal-backdrop',
  '.notification-drawer',
  '.help-mode-popover',
].join(', ')

export function nextTopChromeHidden({ hidden, lastY, y }) {
  if (y <= 24) return false
  const delta = y - lastY
  if (delta > 6 && y > 72) return true
  if (delta < -6) return false
  return hidden
}

function scrollTopOf(target, win) {
  if (target === win.document || target === win) return win.scrollY || 0
  return target?.scrollTop || 0
}

function isMainScroller(target, win) {
  if (target === win.document || target === win) return true
  if (!(target instanceof win.Element)) return false
  if (target.closest(IGNORED_SCROLLER_SELECTOR)) return false
  if (target.matches(MAIN_SCROLLER_SELECTOR)) return true
  // Inner full-height scrollers (stock, schedule, chat list, ...) count
  // too: the circles float over those screens just the same. Small
  // dropdowns and tab rows do not.
  return target.clientHeight >= 300 && target.scrollHeight > target.clientHeight + 40
}

export function installTopChromeScrollVisibility(win = window) {
  const doc = win.document
  const lastY = new WeakMap()
  let hidden = false

  const apply = (next) => {
    hidden = next
    doc.body?.classList.toggle(TOP_CHROME_HIDDEN_CLASS, hidden)
  }

  const onScroll = (event) => {
    const target = event.target
    if (!isMainScroller(target, win)) return
    const key = target === doc ? win : target
    const y = scrollTopOf(target, win)
    const previous = lastY.get(key)
    lastY.set(key, y)
    if (previous === undefined) {
      if (y <= 24) apply(false)
      return
    }
    apply(nextTopChromeHidden({ hidden, lastY: previous, y }))
  }

  // A screen change can land at the top of a fresh scroller with no
  // scroll event. Only a NEW main scroller counts: an existing one
  // sitting at 0 (e.g. .main-panel around .mobile-app-content) must
  // not undo hiding while the inner scroller is moving down.
  const knownScrollers = new WeakSet()
  const rememberScrollers = () => {
    let freshAtTop = false
    for (const scroller of doc.querySelectorAll(MAIN_SCROLLER_SELECTOR)) {
      if (!knownScrollers.has(scroller)) {
        knownScrollers.add(scroller)
        if (scroller.clientHeight > 0 && scroller.scrollTop <= 24) freshAtTop = true
      }
    }
    return freshAtTop
  }
  rememberScrollers()
  let frame = 0
  const checkFreshScroller = () => {
    frame = 0
    if (rememberScrollers() && hidden) apply(false)
  }
  const observer = typeof win.MutationObserver === 'function'
    ? new win.MutationObserver(() => {
      if (!frame) frame = win.requestAnimationFrame(checkFreshScroller)
    })
    : null
  observer?.observe(doc.body, { childList: true, subtree: true })

  // Bottom-nav / sidebar / back navigation lands on a new screen top
  // inside the same scroller element.
  const onNavigate = (event) => {
    if (event.target?.closest?.('.mobile-bottom-nav, .nav-links, .mobile-back-btn, [data-help-nav]')) {
      apply(false)
    }
  }

  const onFocusIn = (event) => {
    if (event.target?.closest?.('.mobile-shell-chat, .mobile-shell-bell, .help-mode-fallback')) {
      apply(false)
    }
  }

  doc.addEventListener('scroll', onScroll, { capture: true, passive: true })
  doc.addEventListener('focusin', onFocusIn)
  doc.addEventListener('click', onNavigate, { capture: true })
  return () => {
    doc.removeEventListener('scroll', onScroll, { capture: true })
    doc.removeEventListener('focusin', onFocusIn)
    doc.removeEventListener('click', onNavigate, { capture: true })
    observer?.disconnect()
    if (frame) win.cancelAnimationFrame(frame)
    apply(false)
  }
}
