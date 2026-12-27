// Instagram behavior (Platon 2026-12-27): scrolling down the page hides
// the top chat/?/bell circles and the bottom bar; scrolling up or
// reaching the top brings them back. Works for the main scroller and
// nested full-height scrollers (stock included).
export const CHROME_HIDDEN_CLASS = 'one-chrome-hidden'

const IGNORED = '[role="dialog"], .mobile-sheet-backdrop, .chat-sheet-backdrop, .employee-modal-backdrop, .notification-drawer, .help-mode-popover, .mobile-stock-detail-sheet'

export function nextChromeHidden({ hidden, lastY, y }) {
  if (y <= 24) return false
  const delta = y - lastY
  if (delta > 24 && y > 64) return true
  if (delta < -24) return false
  return hidden
}

function isPageScroller(target, win) {
  if (target === win.document || target === win) return true
  if (!(target instanceof win.Element)) return false
  if (target.closest(IGNORED)) return false
  // Any tall vertical scroller counts, including stock's nested one.
  // Small dropdowns / horizontal tab rows do not.
  return target.clientHeight >= 200 && target.scrollHeight > target.clientHeight + 60
}

export function installChromeScrollVisibility(win = window) {
  const doc = win.document
  const lastY = new WeakMap()
  let hidden = false
  const apply = (next) => {
    if (next === hidden) return
    hidden = next
    doc.body?.classList.toggle(CHROME_HIDDEN_CLASS, hidden)
  }
  const onScroll = (event) => {
    const target = event.target
    if (!isPageScroller(target, win)) return
    const key = target === doc ? win : target
    const y = target === doc || target === win ? (win.scrollY || 0) : (target.scrollTop || 0)
    const previous = lastY.get(key)
    if (previous === undefined) { lastY.set(key, y); if (y <= 24) apply(false); return }
    // Anchor only moves after 24px, so many small iOS scroll events
    // accumulate instead of each being too small to count.
    if (Math.abs(y - previous) > 24 || y <= 24) {
      apply(nextChromeHidden({ hidden, lastY: previous, y }))
      lastY.set(key, y)
    }
  }
  const onClick = (event) => {
    if (event.target?.closest?.('.mobile-bottom-nav, .nav-links, .mobile-back-btn, .new-stock-tabs')) apply(false)
  }
  doc.addEventListener('scroll', onScroll, { capture: true, passive: true })
  doc.addEventListener('click', onClick, { capture: true })
  return () => {
    doc.removeEventListener('scroll', onScroll, { capture: true })
    doc.removeEventListener('click', onClick, { capture: true })
    doc.body?.classList.remove(CHROME_HIDDEN_CLASS)
  }
}
