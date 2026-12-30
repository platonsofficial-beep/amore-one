/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { CHROME_HIDDEN_CLASS, installChromeScrollVisibility, keyboardIsOpen, nextChromeHidden } from './chromeScroll.js'

describe('chrome scroll visibility', () => {
  it('hides scrolling down, shows scrolling up and at top', () => {
    expect(nextChromeHidden({ hidden: false, lastY: 100, y: 160 })).toBe(true)
    expect(nextChromeHidden({ hidden: true, lastY: 160, y: 100 })).toBe(false)
    expect(nextChromeHidden({ hidden: true, lastY: 100, y: 10 })).toBe(false)
    expect(nextChromeHidden({ hidden: false, lastY: 10, y: 40, maxY: 60 })).toBe(true) // short pages hide early
    // Hysteresis: small direction changes during one scroll must not
    // flip the chrome back and forth (ghost trail, 2026-12-30).
    expect(nextChromeHidden({ hidden: false, lastY: 200, y: 230, maxY: 2000 })).toBe(false)
    expect(nextChromeHidden({ hidden: true, lastY: 230, y: 200, maxY: 2000 })).toBe(true)
    // Bottom bounce must not bring chrome back over the last row.
    expect(nextChromeHidden({ hidden: true, lastY: 1000, y: 998, maxY: 1000 })).toBe(true)
    expect(nextChromeHidden({ hidden: true, lastY: 1000, y: 960, maxY: 1000 })).toBe(true)
    expect(nextChromeHidden({ hidden: true, lastY: 1000, y: 900, maxY: 1000 })).toBe(false)
  })
  it('nested stock scroller toggles body class', () => {
    document.body.innerHTML = '<div class="new-stock"><div id="s"></div></div>'
    const s = document.getElementById('s')
    Object.defineProperties(s, {
      clientHeight: { value: 600 }, scrollHeight: { value: 2000 },
      scrollTop: { value: 0, writable: true },
    })
    const off = installChromeScrollVisibility(window)
    s.scrollTop = 50; s.dispatchEvent(new Event('scroll', { bubbles: true }))
    s.scrollTop = 300; s.dispatchEvent(new Event('scroll', { bubbles: true }))
    expect(document.body.classList.contains(CHROME_HIDDEN_CLASS)).toBe(true)
    s.scrollTop = 200; s.dispatchEvent(new Event('scroll', { bubbles: true }))
    expect(document.body.classList.contains(CHROME_HIDDEN_CLASS)).toBe(false)
    off()
  })
  it('smooth scroll in small steps hides, then shows, exactly once each way', () => {
    // Platon 2026-12-30 ghosting: the anchor reset every 16px, so a
    // smooth scroll's delta never reached the 40px threshold and the
    // guide card/nav stayed over the list. Small events must
    // accumulate against the run extreme.
    document.body.innerHTML = '<div class="mobile-app-content" id="s"></div>'
    const s = document.getElementById('s')
    Object.defineProperties(s, { clientHeight: { value: 700 }, scrollHeight: { value: 4000 }, scrollTop: { value: 0, writable: true } })
    Object.defineProperties(window, { innerWidth: { value: 393, configurable: true }, innerHeight: { value: 852, configurable: true } })
    const off = installChromeScrollVisibility(window)
    const stepTo = (y) => { s.scrollTop = y; s.dispatchEvent(new Event('scroll', { bubbles: true })) }
    for (let y = 0; y <= 300; y += 10) stepTo(y)
    expect(document.body.classList.contains(CHROME_HIDDEN_CLASS)).toBe(true)
    // Small direction wobble must not flip it back.
    stepTo(290); stepTo(300); stepTo(285)
    expect(document.body.classList.contains(CHROME_HIDDEN_CLASS)).toBe(true)
    for (let y = 280; y >= 150; y -= 10) stepTo(y)
    expect(document.body.classList.contains(CHROME_HIDDEN_CLASS)).toBe(false)
    off()
  })
  it('landscape schedule inner grid scroll hides guide bar like portrait', () => {
    document.body.innerHTML = '<div class="blend-grid-scroll" id="s"></div>'
    const s = document.getElementById('s')
    // iPhone landscape: the week grid is only ~150px tall.
    Object.defineProperties(s, {
      clientHeight: { value: 150 }, scrollHeight: { value: 900 },
      scrollTop: { value: 0, writable: true },
    })
    Object.defineProperties(window, { innerWidth: { value: 844, configurable: true }, innerHeight: { value: 390, configurable: true } })
    const off = installChromeScrollVisibility(window)
    s.scrollTop = 50; s.dispatchEvent(new Event('scroll', { bubbles: true }))
    s.scrollTop = 300; s.dispatchEvent(new Event('scroll', { bubbles: true }))
    expect(document.body.classList.contains(CHROME_HIDDEN_CLASS)).toBe(true)
    s.scrollTop = 200; s.dispatchEvent(new Event('scroll', { bubbles: true }))
    expect(document.body.classList.contains(CHROME_HIDDEN_CLASS)).toBe(false)
    off()
    const guideCss = readFileSync('src/setupGuide/SetupGuide.css', 'utf8')
    // Bar height and reserved root padding must stay identical, or the
    // schedule buttons clip under the bar again.
    expect(guideCss).toContain('height: calc(60px + var(--one-safe-area-top, 0px));')
    expect(guideCss).toContain('padding-top: calc(60px + var(--one-safe-area-top, 0px));')
    // Platon 2026-12-28: reserving room below the bar still left the
    // landscape schedule buttons clipped on his iPhone, so the guide
    // top bar is hidden entirely in that state and reserves no room,
    // while the bottom guide card stays (Skip / Next).
    // The selector must not require is-mobile-shell/is-mobile-expanded:
    // a sideways phone takes an owner/manager out of the phone shell
    // entirely, so those classes are absent in exactly this state and
    // the bar stayed on Platon's iPhone (2026-12-28, third report).
    expect(guideCss).toMatch(/@media \(orientation: landscape\) and \(max-height: 520px\) \{\s*body:has\(\.schedule-workspace\.is-compact-landscape\) > \.venue-wizard-bar \{\s*display: none;/)
    expect(guideCss).toMatch(/body:has\(> \.venue-wizard-bar\) \.app-shell:has\(\.schedule-workspace\.is-compact-landscape\) \{\s*padding-top: var\(--one-safe-area-top, 0px\);/)
    expect(guideCss).toMatch(/body:has\(\.schedule-workspace\.is-compact-landscape\) \.setup-guide-dock \{\s*transform: none;\s*opacity: 1;/)
    expect(guideCss).not.toMatch(/is-mobile-expanded \.schedule-workspace\.is-compact-landscape\) > \.venue-wizard-bar/)
    expect(guideCss).not.toContain('padding-top: calc(68px')
  })
  it('chrome slides opaque, never fades into a ghost', () => {
    const css = readFileSync('src/chromeScroll.css', 'utf8')
    // Fading left the guide card / top circles semi-transparent over
    // the scrolling page (Platon 2026-12-30 video).
    expect(css).not.toMatch(/opacity\s*:/)
    expect(css).toContain('transition: transform 200ms ease;')
    expect(css).toContain('backdrop-filter: none;')
  })
  it('portrait scroller reserves nav + guide dock so last rows can scroll clear', () => {
    const guideCss = readFileSync('src/setupGuide/SetupGuide.css', 'utf8')
    // Platon 2026-12-28: portrait schedule would not scroll the last
    // shifts clear of the guide card — only the dock height was
    // reserved, not the bottom nav the dock sits above.
    expect(guideCss).toContain('padding-bottom: calc(var(--one-mobile-bottom-inset, 0px) + var(--setup-dock-space, 96px) + 8px);')
    expect(guideCss).not.toContain('padding-bottom: calc(8px + var(--setup-dock-space, 96px));')
  })
  it('short portrait page hides guide card on small scroll and on swipe', () => {
    document.body.innerHTML = '<div class="mobile-app-content" id="s"></div><div class="setup-guide-dock"></div>'
    const s = document.getElementById('s')
    // Few shifts: only ~40px overflow behind the guide card.
    Object.defineProperties(s, { clientHeight: { value: 700 }, scrollHeight: { value: 740, configurable: true }, scrollTop: { value: 0, writable: true } })
    Object.defineProperties(window, { innerWidth: { value: 393, configurable: true }, innerHeight: { value: 852, configurable: true } })
    const off = installChromeScrollVisibility(window)
    s.scrollTop = 10; s.dispatchEvent(new Event('scroll', { bubbles: true }))
    s.scrollTop = 40; s.dispatchEvent(new Event('scroll', { bubbles: true }))
    expect(document.body.classList.contains(CHROME_HIDDEN_CLASS)).toBe(true)
    s.scrollTop = 0; s.dispatchEvent(new Event('scroll', { bubbles: true }))
    expect(document.body.classList.contains(CHROME_HIDDEN_CLASS)).toBe(false)
    // Swipe on a scrollable page must NOT toggle chrome: it fought the
    // scroll handler and ghosted the guide/nav over the stock list.
    const touchOnScrollable = (type, y) => { const e = new Event(type, { bubbles: true }); e.touches = [{ clientY: y }]; s.dispatchEvent(e) }
    touchOnScrollable('touchstart', 600); touchOnScrollable('touchmove', 480)
    expect(document.body.classList.contains(CHROME_HIDDEN_CLASS)).toBe(false)
    // No scroll room at all: the swipe itself hides / shows the card.
    Object.defineProperty(s, 'scrollHeight', { value: 700 })
    const touch = (type, y) => { const e = new Event(type, { bubbles: true }); e.touches = [{ clientY: y }]; s.dispatchEvent(e) }
    touch('touchstart', 600); touch('touchmove', 520)
    expect(document.body.classList.contains(CHROME_HIDDEN_CLASS)).toBe(true)
    touch('touchmove', 620)
    expect(document.body.classList.contains(CHROME_HIDDEN_CLASS)).toBe(false)
    off()
  })
  it('templates panel scroll does not toggle chrome', () => {
    document.body.innerHTML = '<aside class="schedule-templates-panel"><div id="s"></div></aside>'
    const s = document.getElementById('s')
    Object.defineProperties(s, { clientHeight: { value: 300 }, scrollHeight: { value: 1200 }, scrollTop: { value: 0, writable: true } })
    const off = installChromeScrollVisibility(window)
    s.scrollTop = 50; s.dispatchEvent(new Event('scroll', { bubbles: true }))
    s.scrollTop = 400; s.dispatchEvent(new Event('scroll', { bubbles: true }))
    expect(document.body.classList.contains(CHROME_HIDDEN_CLASS)).toBe(false)
    const css = readFileSync('src/App.css', 'utf8')
    expect(css).toContain('.schedule-templates-panel.is-overlay-open .schedule-templates-list')
    expect(css).toContain('overscroll-behavior: contain')
    off()
  })
  it('css slides top circles up and bottom bar down', () => {
    const css = readFileSync('src/chromeScroll.css', 'utf8')
    expect(css).toContain('body.one-chrome-hidden')
    expect(css).toContain('.mobile-bottom-nav')
    expect(css).toContain('translateY(calc(100% + 32px))')
    expect(css).toContain('pointer-events: none')
  })
  it('css slides the Platon guide bar up with the chrome', () => {
    const css = readFileSync('src/chromeScroll.css', 'utf8')
    expect(css).toMatch(/body\.one-chrome-hidden \.venue-wizard-bar \{\s*transform: translateY\(calc\(-100% - 80px\)\);/)
    expect(css).toMatch(/body\.one-chrome-hidden:has\(> \.venue-wizard-bar\) \.app-shell \{\s*padding-top: var\(--one-safe-area-top, 0px\);/)
  })
  it('css slides the Platon guide bottom card down with the chrome', () => {
    const css = readFileSync('src/chromeScroll.css', 'utf8')
    expect(css).toMatch(/body\.one-chrome-hidden \.setup-guide-dock \{\s*transform: translateY\(calc\(100% \+ 120px\)\);/)
  })
  it('hidden chrome reserves no bottom room for the nav', () => {
    const css = readFileSync('src/chromeScroll.css', 'utf8')
    expect(css).toMatch(/body\.one-chrome-hidden \.app-shell\.is-mobile-shell \{\s*--one-mobile-bottom-inset: calc\(16px/)
    expect(css).toContain('.mobile-expanded-scroll {\n    margin-bottom: 0;')
  })
})

describe('schedule rotation reset', () => {
  it('rotating with schedule open starts at top, chrome visible', () => {
    document.body.innerHTML = '<main class="main-panel-schedule" id="p"><div class="schedule-focus-workspace"></div></main>'
    const p = document.getElementById('p')
    Object.defineProperties(p, { clientHeight: { value: 400 }, scrollHeight: { value: 2000 }, scrollTop: { value: 300, writable: true } })
    Object.defineProperties(window, { innerWidth: { value: 390, configurable: true }, innerHeight: { value: 844, configurable: true } })
    vi.stubGlobal('requestAnimationFrame', (cb) => { cb(); return 1 })
    const off = installChromeScrollVisibility(window)
    document.body.classList.add(CHROME_HIDDEN_CLASS)
    Object.defineProperties(window, { innerWidth: { value: 844, configurable: true }, innerHeight: { value: 390, configurable: true } })
    window.dispatchEvent(new Event('resize'))
    expect(p.scrollTop).toBe(0)
    expect(document.body.classList.contains(CHROME_HIDDEN_CLASS)).toBe(false)
    off(); vi.unstubAllGlobals()
  })
})

describe('module switch reset', () => {
  it('Stock deep scroll -> Reservations starts at top, chrome visible', async () => {
    document.body.innerHTML = '<div class="mobile-app-content" id="c"></div><nav class="mobile-bottom-nav"><button class="mobile-bottom-nav-item" data-help="nav.reservations">Reservations</button></nav>'
    const c = document.getElementById('c')
    Object.defineProperties(c, { clientHeight: { value: 600 }, scrollHeight: { value: 5000 }, scrollTop: { value: 0, writable: true } })
    vi.stubGlobal('requestAnimationFrame', (cb) => { cb(); return 1 })
    const off = installChromeScrollVisibility(window)
    c.scrollTop = 50; c.dispatchEvent(new Event('scroll', { bubbles: true }))
    c.scrollTop = 3000; c.dispatchEvent(new Event('scroll', { bubbles: true }))
    expect(document.body.classList.contains(CHROME_HIDDEN_CLASS)).toBe(true)
    document.querySelector('[data-help="nav.reservations"]').click()
    expect(c.scrollTop).toBe(0)
    expect(document.body.classList.contains(CHROME_HIDDEN_CLASS)).toBe(false)
    off(); vi.unstubAllGlobals()
  })
})

describe('chrome freezes while the keyboard is open (Platon 2026-12-30)', () => {
  it('scroll and swipe do not toggle chrome while typing', () => {
    document.body.innerHTML = '<div class="mobile-app-content" id="s"></div><input id="f">'
    const s = document.getElementById('s')
    Object.defineProperties(s, { clientHeight: { value: 700 }, scrollHeight: { value: 2400 }, scrollTop: { value: 0, writable: true } })
    Object.defineProperties(window, { innerWidth: { value: 393, configurable: true }, innerHeight: { value: 852, configurable: true } })
    document.body.classList.add('is-keyboard-open')
    const off = installChromeScrollVisibility(window)
    s.scrollTop = 50; s.dispatchEvent(new Event('scroll', { bubbles: true }))
    s.scrollTop = 600; s.dispatchEvent(new Event('scroll', { bubbles: true }))
    expect(document.body.classList.contains(CHROME_HIDDEN_CLASS)).toBe(false)
    const touch = (type, y) => { const e = new Event(type, { bubbles: true }); e.touches = [{ clientY: y }]; s.dispatchEvent(e) }
    touch('touchstart', 600); touch('touchmove', 420)
    expect(document.body.classList.contains(CHROME_HIDDEN_CLASS)).toBe(false)
    // Keyboard closes: normal hide-on-scroll resumes from the tracked anchor.
    document.body.classList.remove('is-keyboard-open')
    s.scrollTop = 900; s.dispatchEvent(new Event('scroll', { bubbles: true }))
    expect(document.body.classList.contains(CHROME_HIDDEN_CLASS)).toBe(true)
    off()
  })

  it('keyboardIsOpen reads the body class and the visual viewport', () => {
    document.body.innerHTML = '<input id="f">'
    document.body.classList.remove('is-keyboard-open')
    expect(keyboardIsOpen(window)).toBe(false)
    document.body.classList.add('is-keyboard-open')
    expect(keyboardIsOpen(window)).toBe(true)
    document.body.classList.remove('is-keyboard-open')
  })
})
