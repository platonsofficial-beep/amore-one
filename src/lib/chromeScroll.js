// Instagram behavior (Platon 2026-12-27): scrolling down the page hides
// the top chat/?/bell circles and the bottom bar; scrolling up or
// reaching the top brings them back. Works for the main scroller and
// nested full-height scrollers (stock included).
export const CHROME_HIDDEN_CLASS = 'one-chrome-hidden'

const IGNORED = '[role="dialog"], .mobile-sheet-backdrop, .chat-sheet-backdrop, .employee-modal-backdrop, .notification-drawer, .help-mode-popover, .mobile-stock-detail-sheet, .schedule-templates-panel'

export function nextChromeHidden({ hidden, lastY, y, maxY }) {
  if (y <= 24) return false
  const delta = y - lastY
  // Hysteresis (Platon 2026-12-30): 16/24px thresholds flipped the
  // chrome back and forth during one scroll — guide card, circles and
  // nav slid over the page again and again, a ghost trail, and every
  // flip resized the scroller reserves under his finger. A deliberate
  // 40px run in one direction toggles it once. Short pages (little
  // scroll room) keep the early hide so the card still leaves.
  const shortPage = Number.isFinite(maxY) && maxY > 0 && maxY < 120
  if (delta > (shortPage ? 16 : 40) && y > 32) return true
  // At the very bottom the iPhone bounce sends small upward deltas;
  // chrome must not reappear there and cover the last row. Only a
  // deliberate scroll up (Platon 2026-12-27) brings it back.
  const atBottom = Number.isFinite(maxY) && maxY > 0 && (y >= maxY - 2 || lastY >= maxY - 2)
  if (delta < (atBottom ? -80 : -40)) return false
  return hidden
}

function isPageScroller(target, win) {
  if (target === win.document || target === win) return true
  if (!(target instanceof win.Element)) return false
  if (target.closest(IGNORED)) return false
  // Any tall vertical scroller counts, including stock's nested one.
  // Small dropdowns / horizontal tab rows do not. In landscape the
  // schedule week scrolls inside a short inner grid (~150px tall on an
  // iPhone), so the portrait 200px floor never fired there and the
  // Platon guide bar stayed over the schedule buttons while scrolling
  // (Platon 2026-12-28). Landscape uses a lower floor, same behaviour.
  const landscape = (win.innerWidth || 0) > (win.innerHeight || 0)
  const minHeight = landscape ? 110 : 200
  // Portrait schedule with a few shifts overflows by only a few dozen
  // px behind the guide card; +60 meant it never counted as a page
  // scroller and the card never left (Platon 2026-12-28).
  return target.clientHeight >= minHeight && target.scrollHeight > target.clientHeight + 8
}

const FIELD_SELECTOR = 'input, textarea, select, [contenteditable="true"]'

/**
 * Hiding/showing chrome changes layout reserves (guide-bar padding on the
 * shell, bottom inset on the scroller). Doing that while the keyboard is
 * open — iOS scrolls the page to reveal the focused field, which read as a
 * scroll down — shifted the form under the user's fingers and the page
 * jumped (Platon 2026-12-30). Chrome state is frozen while typing; the
 * scroll anchor keeps tracking so closing the keyboard does not toggle it
 * either.
 */
export function keyboardIsOpen(win) {
  const doc = win?.document
  if (!doc) return false
  if (doc.body?.classList?.contains('is-keyboard-open')) return true
  const active = doc.activeElement
  if (!active?.matches?.(FIELD_SELECTOR)) return false
  const viewport = win.visualViewport
  if (!viewport) return false
  return (Number(win.innerHeight) || 0) - (Number(viewport.height) || 0) >= 60
}

export function installChromeScrollVisibility(win = window) {
  const doc = win.document
  const lastY = new WeakMap()
  let hidden = false
  const apply = (next) => {
    hidden = next
    doc.body?.classList.toggle(CHROME_HIDDEN_CLASS, hidden)
  }
  const onScroll = (event) => {
    const target = event.target
    if (!isPageScroller(target, win)) return
    const key = target === doc ? win : target
    const rawY = target === doc || target === win ? (win.scrollY || 0) : (target.scrollTop || 0)
    const maxY = target === doc || target === win
      ? Math.max(0, (doc.documentElement?.scrollHeight || 0) - (win.innerHeight || 0))
      : Math.max(0, (target.scrollHeight || 0) - (target.clientHeight || 0))
    const y = Math.min(Math.max(0, rawY), maxY || rawY)
    if (keyboardIsOpen(win)) { lastY.set(key, y); return }
    const previous = lastY.get(key)
    if (previous === undefined) { lastY.set(key, y); if (y <= 24) apply(false); return }
    // The anchor is the extreme of the current run, not the last
    // event: resetting it every 16px meant a smooth scroll's delta
    // never reached the 40px hysteresis threshold, so the chrome
    // never hid and the guide card/nav stayed ghosted over the list
    // (Platon 2026-12-30). Small events now accumulate against the
    // extreme until a deliberate 40px run toggles once.
    const next = nextChromeHidden({ hidden, lastY: previous, y, maxY })
    if (next !== hidden || y <= 24) {
      apply(next)
      lastY.set(key, y)
    } else if ((!hidden && y < previous) || (hidden && y > previous)) {
      lastY.set(key, y)
    }
  }
  const onClick = (event) => {
    if (event.target?.closest?.('.new-stock-tabs')) { apply(false); return }
    // Section tabs too: switching Counts -> Dashboard kept the old
    // scroll offset, so the new screen opened mid-page and then
    // snapped to the top (Platon 2026-12-30). Every screen change
    // starts at the top with chrome visible.
    const nav = event.target?.closest?.('.mobile-bottom-nav-item, .nav-links a, .nav-links button, .mobile-back-btn, .manager-more-item, .module-section-tab, .stock-section-more-item')
    if (!nav || nav.dataset?.help === 'nav.more') return
    // Opening the stock More menu is not a screen change.
    if (nav.classList?.contains('stock-section-more-btn')) return
    apply(false)
    // Module switch reuses the same .mobile-app-content scroller, so a
    // deep Stock scroll survived into Reservations: only its sticky
    // date bar showed over blank space (Platon 2026-12-27). After the
    // new screen renders, start it at the top with chrome visible.
    const reset = () => {
      apply(false)
      doc.querySelectorAll('.mobile-app-content, .mobile-expanded-scroll, .mobile-host-mode-screen').forEach((el) => {
        el.scrollTop = 0
        lastY.set(el, 0)
      })
      win.scrollTo?.(0, 0)
      lastY.set(win, 0)
    }
    if (typeof win.requestAnimationFrame === 'function') {
      win.requestAnimationFrame(() => win.requestAnimationFrame(reset))
    } else reset()
  }
  // Rotating into the schedule's landscape week kept the portrait scroll
  // offset, so the header buttons sat half-clipped under the Platon guide
  // bar and the screen felt stuck (Platon 2026-12-28). On an orientation
  // flip with the schedule open, start at the top with chrome visible.
  let wasLandscape = (win.innerWidth || 0) > (win.innerHeight || 0)
  const onResize = () => {
    const isLandscape = (win.innerWidth || 0) > (win.innerHeight || 0)
    if (isLandscape === wasLandscape) return
    wasLandscape = isLandscape
    if (!doc.querySelector('.schedule-focus-workspace, .manager-portrait-schedule')) return
    const reset = () => {
      apply(false)
      doc.querySelectorAll('.main-panel-schedule, .mobile-app-content, .mobile-expanded-scroll, .blend-grid-scroll').forEach((el) => {
        el.scrollTop = 0
        lastY.set(el, 0)
      })
      win.scrollTo?.(0, 0)
      lastY.set(win, 0)
    }
    if (typeof win.requestAnimationFrame === 'function') {
      win.requestAnimationFrame(() => win.requestAnimationFrame(reset))
    } else reset()
  }
  // A short portrait page may have almost nowhere to scroll, so no
  // scroll event ever fires and the guide card stays over the last
  // rows. The swipe itself is the intent: finger up hides the card,
  // finger down brings it back (Platon 2026-12-28).
  let touchY = null
  const hasScrollableAncestor = (node) => {
    let el = node instanceof win.Element ? node : null
    while (el && el !== doc.body) {
      if (el.clientHeight >= 110 && el.scrollHeight > el.clientHeight + 8) return true
      el = el.parentElement
    }
    return false
  }
  const onTouchStart = (event) => {
    // Swipe fallback is ONLY for pages with nowhere to scroll. On a
    // scrollable page it fired alongside the scroll handler and the
    // two toggled chrome against each other mid-scroll — the ghost
    // guide/nav sliding over the stock list (Platon 2026-12-30).
    touchY = event.target?.closest?.(`${IGNORED}, .setup-guide-dock, .mobile-bottom-nav, .venue-wizard-bar`) || hasScrollableAncestor(event.target)
      ? null
      : (event.touches?.[0]?.clientY ?? null)
  }
  const onTouchMove = (event) => {
    if (touchY === null) return
    if (keyboardIsOpen(win)) { touchY = event.touches?.[0]?.clientY ?? null; return }
    const y = event.touches?.[0]?.clientY
    if (typeof y !== 'number') return
    if (touchY - y > 48) { apply(true); touchY = y }
    else if (y - touchY > 48) { apply(false); touchY = y }
  }
  const onTouchEnd = () => { touchY = null }
  doc.addEventListener('touchstart', onTouchStart, { capture: true, passive: true })
  doc.addEventListener('touchmove', onTouchMove, { capture: true, passive: true })
  doc.addEventListener('touchend', onTouchEnd, { capture: true, passive: true })
  doc.addEventListener('touchcancel', onTouchEnd, { capture: true, passive: true })
  doc.addEventListener('scroll', onScroll, { capture: true, passive: true })
  doc.addEventListener('click', onClick, { capture: true })
  win.addEventListener?.('resize', onResize)
  win.addEventListener?.('orientationchange', onResize)
  return () => {
    doc.removeEventListener('touchstart', onTouchStart, { capture: true })
    doc.removeEventListener('touchmove', onTouchMove, { capture: true })
    doc.removeEventListener('touchend', onTouchEnd, { capture: true })
    doc.removeEventListener('touchcancel', onTouchEnd, { capture: true })
    doc.removeEventListener('scroll', onScroll, { capture: true })
    doc.removeEventListener('click', onClick, { capture: true })
    win.removeEventListener?.('resize', onResize)
    win.removeEventListener?.('orientationchange', onResize)
    doc.body?.classList.remove(CHROME_HIDDEN_CLASS)
  }
}
