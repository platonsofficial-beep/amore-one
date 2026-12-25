import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const safeOverlay = readFileSync(new URL('../safeOverlay.css', import.meta.url), 'utf8')
const helpCss = readFileSync(new URL('../help/helpMode.css', import.meta.url), 'utf8')

function rule(css, selector) {
  const start = css.indexOf(selector)
  expect(start).toBeGreaterThanOrEqual(0)
  return css.slice(start, css.indexOf('}', start))
}

const indexCss = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
const indexHtml = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
const appCss = readFileSync(new URL('../App.css', import.meta.url), 'utf8')

describe('top safe area', () => {
  it('viewport-fit=cover so the safe-area insets are real', () => {
    expect(indexHtml).toContain('viewport-fit=cover')
  })

  it('starts chrome below the island plus a blur buffer, zero with no inset', () => {
    // Platon 2026-12-19: below the Dynamic Island/cutout, plus a little
    // lower for the blurred top effect. min() keeps desktop/no-cutout
    // screens (inset 0) free of a pointless empty band.
    expect(indexCss).toContain('--one-safe-top-gap: min(10px, var(--one-safe-area-top))')
    expect(indexCss).toContain('--one-safe-top-chrome: calc(var(--one-safe-area-top) + var(--one-safe-top-gap))')
    expect(indexCss).toContain('--one-safe-top-gap: min(6px, var(--one-safe-area-top))')
    expect(indexCss).toContain('--one-top-buttons-top: calc(max(8px, var(--one-safe-top-chrome)) + min(38px, max(8px, var(--one-safe-area-top))) + min(32px, var(--one-safe-area-top)))')
    // Phone portrait: buttons on the eyebrow/title line, band unmoved.
    expect(safeOverlay).toContain('--one-top-buttons-top: calc(var(--one-safe-top-chrome) + 98px)')
    expect(safeOverlay).toContain('--one-portrait-band: calc(var(--one-safe-top-chrome) + 90px)')
  })

  it('tab rows start below the title-line buttons, no rectangle behind them', () => {
    // Platon 2026-12-25: the solid patch behind chat/?/bell clipped
    // scrolled content (Add Employee, task cards). No fixed band/patch
    // may paint over content; the circles hide on scroll down instead.
    expect(safeOverlay).not.toContain('.mobile-app-content::before')
    expect(safeOverlay).not.toContain('.mobile-app-content::after')
    expect(appCss).not.toContain('.manager-portrait-reservations::before')
    const hidden = rule(safeOverlay, 'body.one-top-chrome-hidden .app-shell .mobile-shell-chat,')
    expect(hidden).toContain('transform: translateY(-240px)')
    expect(hidden).toContain('opacity: 0')
    expect(hidden).toContain('pointer-events: none')
    expect(safeOverlay).toContain('body .app-shell.is-mobile-shell .manager-portrait-module-header {\n    min-height: 60px;')
    expect(safeOverlay).toContain('body .app-shell.is-mobile-shell .operations-unified-screen > .operations-unified-tabs {\n    margin-top: 60px;')
  })

  it('non-mobile shell also pads top by inset plus the blur buffer', () => {
    expect(appCss).toMatch(
      /\.app-shell:not\(\.is-mobile-shell\):not\(\.is-host-station-shell\):not\(\.stock-focus-mode\)\s*\{[^}]*padding-top:\s*calc\(var\(--one-safe-area-top[^}]*var\(--one-safe-top-gap/s,
    )
  })

  it('fills the status bar plus the header gap with a solid app background', () => {
    const strip = rule(safeOverlay, 'body::before')
    expect(strip).toContain('height: var(--one-safe-top-chrome)')
    expect(strip).toContain('background: var(--one-bg, #0e0e0f)')
    expect(strip).not.toContain('backdrop-filter')
    expect(strip).toContain('z-index: 40')
  })

  it('top chat/help/bell icons are fully opaque above the iPhone top fade', () => {
    const icons = rule(safeOverlay, '.app-shell .mobile-shell-chat,')
    expect(icons).toContain('z-index: 60')
    expect(icons).toContain('opacity: 1')
    expect(icons).toContain('backdrop-filter: none')
    const buttons = rule(safeOverlay, '.app-shell.is-mobile-shell .mobile-shell-chat .chat-header-btn,')
    expect(buttons).toContain('background: rgb(18, 32, 51)')
    expect(buttons).not.toContain('rgba(')
  })

  it('places the Help mode bar below the status bar and above the strip', () => {
    const banner = rule(helpCss, '.help-mode-banner')
    expect(banner).toContain('top: var(--one-safe-top-chrome)')
    expect(banner).toContain('z-index: 90')
    expect(banner).not.toContain('top: 0')
    expect(banner).toContain('background: var(--one-surface-1)')
  })
})
