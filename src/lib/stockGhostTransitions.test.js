/**
 * @vitest-environment jsdom
 * Platon 2026-12-30 video: switching stock tabs flashed ghost
 * screens — Dashboard showed the catalog then jumped to the summary,
 * portrait home flashed "Loading stock…" with dashed counts, Orders
 * flashed skeleton cards, Counts flashed Loading in every panel.
 * Root cause: tab switches refetched and flipped loading on even
 * though the data was already on screen, and two different
 * Dashboards existed on the phone. More also repeated Orders/Take.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { installChromeScrollVisibility } from './chromeScroll.js'
import { resolveStockSectionNav } from './stockSectionNav.js'

const read = (path) => readFileSync(path, 'utf8')

describe('stock ghost transitions', () => {
  it('background refresh never blanks a screen that already has data', () => {
    const app = read('src/App.jsx')
    // Loading state only until the workspace's data loaded once.
    expect(app).toContain('stockCatalogLoadedWorkspaceRef')
    expect(app).toContain('stockOrdersLoadedWorkspaceRef')
    expect(app).toContain('if (stockCatalogLoadedWorkspaceRef.current !== activeWorkspaceId)')
    expect(app).toContain('if (stockOrdersLoadedWorkspaceRef.current !== activeWorkspaceId)')

    // Each screen also guards itself: loading visuals only when empty.
    expect(read('src/components/stock/StockDashboardView.jsx'))
      .toContain('const showLoading = isLoading && catalogItems.length === 0')
    expect(read('src/components/mobile/MobileManagerStockView.jsx'))
      .toContain('const showLoading = isLoading && stockItems.length === 0')
    expect(read('src/components/stock/StockOrdersView.jsx'))
      .toContain('const showLoading = isLoading && orders.length === 0')
    // Counts keep last sessions and refresh behind them.
    expect(read('src/components/stock/InventoryCountView.jsx'))
      .toContain('countHomeSessionsCache')
  })

  it('one Dashboard on the phone: expanded Dashboard returns to portrait home', () => {
    const app = read('src/App.jsx')
    expect(app).toContain("sectionId === 'dashboard'")
    expect(app).toContain('!isPhoneLandscapeLayout')
    expect(app).toContain('setMobileExpandedView(null)')
    // Portrait dashboard carries the inventory value the expanded
    // summary had, so nothing is lost by unifying.
    expect(read('src/components/mobile/MobileManagerStockView.jsx'))
      .toContain('mobile-manager-stock-command-value')
  })

  it('More holds no section that already has a tab or a card', () => {
    const nav = resolveStockSectionNav({ canManage: true, compactPhone: true })
    expect(nav.primary.map((section) => section.id)).toEqual(['dashboard', 'suppliers', 'storages', 'orders'])
    expect(nav.overflow.map((section) => section.id)).toEqual(['take', 'count', 'migration'])
    // Portrait home drops Take from More: its card sits under the tabs.
    expect(read('src/App.jsx'))
      .toContain("overflow: stockSectionNav.overflow.filter((section) => section.id !== 'take')")
    // Menu closes when the page scrolls under it.
    expect(read('src/components/shell/StockSectionNav.jsx'))
      .toContain("document.addEventListener('scroll', handleScroll")
  })

  it('section tab switch starts the new screen at the top', () => {
    document.body.innerHTML = `
      <div class="mobile-expanded-scroll" id="s">
        <button type="button" class="module-section-tab" id="tab">Dashboard</button>
      </div>`
    const scroller = document.getElementById('s')
    Object.defineProperties(scroller, {
      clientHeight: { value: 700 },
      scrollHeight: { value: 4000 },
      scrollTop: { value: 900, writable: true },
    })
    const frames = []
    const originalRaf = window.requestAnimationFrame
    window.requestAnimationFrame = (callback) => { frames.push(callback); return frames.length }
    const off = installChromeScrollVisibility(window)
    try {
      document.getElementById('tab').dispatchEvent(new Event('click', { bubbles: true }))
      while (frames.length) frames.shift()()
      expect(scroller.scrollTop).toBe(0)
    } finally {
      off()
      window.requestAnimationFrame = originalRaf
    }
  })
})
