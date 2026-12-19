import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
const rule = (css, selector) => {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return [...css.matchAll(new RegExp(`(?:^|\\n)${esc}\\s*\\{([^}]*)\\}`, 'g'))].map((m) => m[1]).join('\n')
}

// 2026-12-19: live «ΕΙΚΟΝΑ ΣΗΜΕΡΑ» cards rendered white with near-white
// text. The mobile shell styles sat in the lazy appEntry CSS chunk; when
// that chunk is delayed or served stale after a deploy, the cards (which
// are <button>s) fall back to the browser's light button face while the
// inherited text colour stays near-white.
describe('Today cards contrast', () => {
  it('mobile shell styles ship in the entry bundle, not the lazy chunk', () => {
    expect(read('./main.jsx')).toContain("import './mobileShell.css'")
    expect(read('./appEntry.jsx')).not.toContain("import './mobileShell.css'")
  })

  it('declares the dark colour scheme to the browser', () => {
    expect(read('../index.html')).toMatch(/<meta name="color-scheme" content="dark" \/>/)
  })

  it('status cards carry an opaque token surface and text colour', () => {
    const body = rule(read('./mobileShell.css'), '.mobile-manager-status-card')
    expect(body).toMatch(/color:\s*var\(--one-text, #f7f4ee\)/)
    expect(body).toMatch(/var\(--one-surface-card, #18283d\)/)
  })

  it('quick-action and attention surfaces are opaque, not translucent-only', () => {
    const shell = read('./mobileShell.css')
    expect(rule(shell, '.mobile-manager-action-btn')).toMatch(/var\(--one-surface-card, #18283d\)/)
    expect(rule(shell, '.mobile-manager-action-btn-primary')).toMatch(/var\(--one-surface-card, #18283d\)/)
  })

  it('stock live card and its tone rows are opaque', () => {
    const app = read('./App.css')
    expect(rule(app, '.stock-live-card')).toMatch(/background-color:\s*var\(--one-surface-card, #18283d\)/)
    expect(rule(app, '.stock-live-card-row.tone-warning')).toMatch(/var\(--one-navy-600, #21344c\)/)
    expect(rule(app, '.stock-live-card-row.tone-danger')).toMatch(/var\(--one-navy-600, #21344c\)/)
    expect(rule(app, '.today-quick-action')).toMatch(/var\(--one-surface-card, #18283d\)/)
  })

  // 2026-12-19 (again, in-app browser 540px): neutral reservations card,
  // quick-action buttons and announcements rendered white with near-white
  // text while warning-tone cards stayed readable, and Platon's installed
  // app was fine. A background shorthand carrying an undefined token is
  // invalid as a whole, so surfaces must split background-color (with a
  // literal brand fallback) from background-image, and index.html carries
  // critical inline surfaces so even a stale CSS chunk mix stays dark.
  it('critical Today surfaces are inline in index.html', () => {
    const html = read('../index.html')
    expect(html).toContain('.mobile-manager-status-card')
    expect(html).toContain('.mobile-manager-action-btn')
    expect(html).toContain('.today-announcement-card')
    expect(html).toMatch(/background-color: #18283d/)
    expect(html).toMatch(/background-color: #0a1628/)
  })

  it('neutral surfaces split colour from image with literal fallbacks', () => {
    const shell = read('./mobileShell.css')
    const card = rule(shell, '.mobile-manager-status-card')
    expect(card).toMatch(/background-color:\s*var\(--one-surface-card, #18283d\)/)
    expect(card).toMatch(/color:\s*var\(--one-text, #f7f4ee\)/)
    expect(rule(shell, '.mobile-manager-action-btn')).toMatch(/background-color:\s*var\(--one-surface-card, #18283d\)/)
    expect(rule(shell, '.attendance-clock-strip')).toMatch(/background-color:\s*var\(--one-surface, #122033\)/)
    const app = read('./App.css')
    expect(rule(app, '.today-announcement-card')).toMatch(/background-color:\s*var\(--one-surface-card, #18283d\)/)
    expect(rule(app, '.stock-live-card')).toMatch(/background-color:\s*var\(--one-surface-card, #18283d\)/)
  })

  it('desktop premium cards stay opaque with explicit text colours', () => {
    const app = read('./App.css')
    const card = rule(app, '.today-status-premium-card')
    expect(card).toMatch(/var\(--one-surface-card, #18283d\)/)
    expect(card).toMatch(/color:\s*var\(--one-text, #f7f4ee\)/)
    expect(rule(app, '.today-status-premium-secondary')).toMatch(/color:\s*var\(--one-text-muted\)/)
  })
})
