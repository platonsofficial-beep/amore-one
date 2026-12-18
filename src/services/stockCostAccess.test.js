import { beforeEach, describe, expect, it, vi } from 'vitest'

const { fromMock, rpcMock } = vi.hoisted(() => ({
  fromMock: vi.fn(),
  rpcMock: vi.fn(),
}))

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    from: (...args) => fromMock(...args),
    rpc: (...args) => rpcMock(...args),
  },
}))

import { fetchStockItemCosts, fetchStockOrderCosts } from './stockCostAccess'

function createQuery(result) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    in: vi.fn(() => Promise.resolve(result)),
  }
  // eq() is awaited directly in the item fallback.
  query.then = (resolve) => Promise.resolve(result).then(resolve)
  return query
}

describe('fetchStockItemCosts', () => {
  beforeEach(() => {
    fromMock.mockReset()
    rpcMock.mockReset()
  })

  it('returns manager costs from the gated RPC', async () => {
    rpcMock.mockResolvedValue({
      data: [{ id: 'a', cost_price: 12.5 }, { id: 'b', cost_price: 0 }],
      error: null,
    })
    const costs = await fetchStockItemCosts('ws-1')
    expect(rpcMock).toHaveBeenCalledWith('get_stock_item_costs', { p_workspace_id: 'ws-1' })
    expect(costs.get('a')).toBe(12.5)
    expect(fromMock).not.toHaveBeenCalled()
  })

  it('returns empty for staff (RPC returns no rows), no direct fallback', async () => {
    rpcMock.mockResolvedValue({ data: [], error: null })
    const costs = await fetchStockItemCosts('ws-1')
    expect(costs.size).toBe(0)
    expect(fromMock).not.toHaveBeenCalled()
  })

  it('falls back to direct select before the SQL is applied', async () => {
    rpcMock.mockResolvedValue({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function public.get_stock_item_costs' },
    })
    fromMock.mockReturnValue(createQuery({
      data: [{ id: 'a', cost_price: 7 }],
      error: null,
    }))
    const costs = await fetchStockItemCosts('ws-1')
    expect(costs.get('a')).toBe(7)
  })

  it('degrades to empty on unexpected RPC errors instead of throwing', async () => {
    rpcMock.mockResolvedValue({ data: null, error: { code: '42501', message: 'permission denied' } })
    await expect(fetchStockItemCosts('ws-1')).resolves.toEqual(new Map())
  })
})

describe('fetchStockOrderCosts', () => {
  beforeEach(() => {
    fromMock.mockReset()
    rpcMock.mockReset()
  })

  it('maps order totals and line costs from the gated RPC', async () => {
    rpcMock.mockResolvedValue({
      data: [
        { order_id: 'o1', total_cost: 100, order_item_id: 'i1', cost_price: 10, total_price: 60 },
        { order_id: 'o1', total_cost: 100, order_item_id: 'i2', cost_price: 5, total_price: 40 },
        { order_id: 'o2', total_cost: 0, order_item_id: null, cost_price: null, total_price: null },
      ],
      error: null,
    })
    const { orderTotals, itemCosts } = await fetchStockOrderCosts('ws-1', ['o1', 'o2'])
    expect(orderTotals.get('o1')).toBe(100)
    expect(itemCosts.get('i2')).toEqual({ costPrice: 5, totalPrice: 40 })
    expect(itemCosts.size).toBe(2)
  })

  it('returns empty maps for staff', async () => {
    rpcMock.mockResolvedValue({ data: [], error: null })
    const { orderTotals, itemCosts } = await fetchStockOrderCosts('ws-1', ['o1'])
    expect(orderTotals.size).toBe(0)
    expect(itemCosts.size).toBe(0)
    expect(fromMock).not.toHaveBeenCalled()
  })
})
