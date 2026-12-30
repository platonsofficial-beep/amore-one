/**
 * One order flow, one Suggest home (Platon 2026-12-30): the stock tabs
 * (Dashboard / Suppliers / Storages / Orders + More) are on every stock
 * screen, so Suggest order lives only inside Orders — the portrait
 * stock home and the Dashboard no longer carry their own Suggest
 * button opening the same modal.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const app = readFileSync(new URL('../App.jsx', import.meta.url), 'utf8')
const dashboard = readFileSync(new URL('../components/stock/StockDashboardView.jsx', import.meta.url), 'utf8')
const orders = readFileSync(new URL('../components/stock/StockOrdersView.jsx', import.meta.url), 'utf8')
const mobile = readFileSync(new URL('../components/mobile/MobileManagerStockView.jsx', import.meta.url), 'utf8')

describe('One Suggest home (Orders)', () => {
  it('App no longer renders the simple draft preview dialog', () => {
    expect(app).not.toContain('SupplyOrderDraftPreviewDialog')
    expect(app).not.toContain('onPrepareDrafts')
  })
  it('only Orders Suggest opens the full create-order modal', () => {
    expect(orders).toContain('setIsCreateModalOpen(true)')
    expect(orders).toContain('Suggest order')
    for (const source of [dashboard, mobile]) {
      expect(source).not.toContain('Suggest order')
      expect(source).not.toContain('onPrepareDrafts')
    }
  })
  it('portrait stock home carries the same stock tabs as the workspace', () => {
    expect(mobile).toContain('StockSectionNav')
    expect(mobile).toContain('activeSection="dashboard"')
    expect(app).toContain('stockSectionNav,')
    expect(app).toContain('onOpenStockSection:')
  })
  it('submitting refreshes an existing open draft instead of duplicating', () => {
    expect(app).toContain('planSupplyOrderDraftWrites(groups, stockOrders)')
  })
})
