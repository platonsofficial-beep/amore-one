import { describe, expect, it } from 'vitest'
import { filterStockOrders, getStockOrdersEmptyState, STOCK_ORDER_STATUS_FILTERS } from './stockOrderBrowse'


describe('active stock order filter', () => {
  const orders = [
    { id: 'draft', status: 'draft' },
    { id: 'sent', status: 'sent' },
    { id: 'received', status: 'received' },
    { id: 'cancelled', status: 'cancelled' },
  ]
  it('is first and excludes only cancelled orders', () => {
    expect(STOCK_ORDER_STATUS_FILTERS[0].id).toBe('active')
    expect(filterStockOrders(orders, { statusFilter: 'active' }).map((order) => order.id))
      .toEqual(['draft', 'sent', 'received'])
    expect(filterStockOrders(orders, { statusFilter: 'all' })).toHaveLength(4)
  })
  it('has a dedicated empty state', () => {
    expect(getStockOrdersEmptyState('active', true).title).toBe('No active orders')
  })
})
