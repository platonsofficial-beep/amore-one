import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const css = readFileSync(resolve(process.cwd(), 'src/mobileShell.css'), 'utf8')
const stack = css.slice(css.indexOf('Stock library portrait stack'))

describe('stock library portrait stack (Platon 2026-12-30)', () => {
  it('actions are in flow below the list, not fixed over the rows', () => {
    expect(stack).toContain('.mobile-manager-stock-inventory .mobile-manager-stock-action-bar')
    expect(stack).toMatch(/mobile-manager-stock-action-bar \{\s+order: 6;\s+position: static;/)
    expect(stack).toMatch(/mobile-manager-stock-stage \{\s+order: 5;/)
    expect(stack).toMatch(/mobile-manager-stock-sticky-tools \{\s+order: 4;\s+position: static;/)
  })

  it('category titles scroll with their rows instead of painting over them', () => {
    expect(stack).toMatch(/mobile-manager-stock-group-title \{\s+position: static;/)
  })

  it('guide dock reserve keeps the actions above the dock, and leaves with the chrome', () => {
    expect(stack).toContain(
      '.has-setup-dock .mobile-manager-app:not(.is-reservations-host-mode) .mobile-app-content:has(.mobile-manager-stock-inventory)',
    )
    expect(stack).toContain('padding-bottom: calc(var(--setup-dock-space, 96px) + 10px)')
    expect(stack).toContain('body.one-chrome-hidden .app-shell.is-mobile-shell')
  })

  it('no fixed-bar padding reserve remains for the in-flow actions', () => {
    expect(stack).toMatch(
      /\.mobile-manager-app \.mobile-app-content:has\(\.mobile-manager-stock-inventory\) \{\s+padding-bottom: 8px;/,
    )
  })
})
