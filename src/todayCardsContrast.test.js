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
    expect(body).toMatch(/color:\s*var\(--one-text\)/)
    expect(body).toMatch(/var\(--one-surface-card\)/)
  })

  it('quick-action and attention surfaces are opaque, not translucent-only', () => {
    const shell = read('./mobileShell.css')
    expect(rule(shell, '.mobile-manager-action-btn')).toMatch(/var\(--one-surface-card\)/)
    expect(rule(shell, '.mobile-manager-action-btn-primary')).toMatch(/var\(--one-surface-card\)/)
  })

  it('stock live card and its tone rows are opaque', () => {
    const app = read('./App.css')
    expect(rule(app, '.stock-live-card')).toMatch(/background:\s*var\(--one-surface-card\)/)
    expect(rule(app, '.stock-live-card-row.tone-warning')).toMatch(/var\(--one-navy-600\)/)
    expect(rule(app, '.stock-live-card-row.tone-danger')).toMatch(/var\(--one-navy-600\)/)
    expect(rule(app, '.today-quick-action')).toMatch(/var\(--one-surface-card\)/)
  })

  it('desktop premium cards stay opaque with explicit text colours', () => {
    const app = read('./App.css')
    const card = rule(app, '.today-status-premium-card')
    expect(card).toMatch(/var\(--one-surface-card\)/)
    expect(card).toMatch(/color:\s*var\(--one-text\)/)
    expect(rule(app, '.today-status-premium-secondary')).toMatch(/color:\s*var\(--one-text-muted\)/)
  })
})
