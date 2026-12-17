/**
 * Package B — one order flow: every "Suggest order" entry opens the full
 * StockCreateOrderModal; the old simple preview dialog is gone.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const app = readFileSync(new URL('../App.jsx', import.meta.url), 'utf8')
const dashboard = readFileSync(new URL('../components/stock/StockDashboardView.jsx', import.meta.url), 'utf8')
const orders = readFileSync(new URL('../components/stock/StockOrdersView.jsx', import.meta.url), 'utf8')
const mobile = readFileSync(new URL('../components/mobile/MobileManagerStockView.jsx', import.meta.url), 'utf8')

describe('One order flow (Package B)', () => {
  it('App no longer renders the simple draft preview dialog', () => {
    expect(app).not.toContain('SupplyOrderDraftPreviewDialog')
    expect(app).not.toContain('onPrepareDrafts')
  })
  it('dashboard, orders and mobile Suggest buttons open the full modal', () => {
    expect(dashboard).toContain('setIsCreateOrderModalOpen(true)')
    expect(orders).toContain('setIsCreateModalOpen(true)')
    expect(mobile).toContain('onClick={openCreateOrderModal}')
    for (const source of [dashboard, orders, mobile]) {
      expect(source).not.toContain('onPrepareDrafts')
    }
  })
  it('submitting refreshes an existing open draft instead of duplicating', () => {
    expect(app).toContain('planSupplyOrderDraftWrites(groups, stockOrders)')
  })
})
