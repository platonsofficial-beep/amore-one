import { describe, expect, it } from 'vitest'
import {
  computeSuggestedOrder,
  incomingOrderQuantityByItem,
  selectItemsToOrder,
} from './stockCatalog'
import { buildSupplierOrderGroups } from './stockOrderUtils'
import { buildStockDashboardSummary } from './stockUtils'
import { adjustProposalForOpenOrders, lowStockLines } from './stockNewMovements'

// Platon 2026-12-30: "κάνω το suggest order που μου λέει και αυτό
// βγαίνει ξανά και ξανά" — Suggest must subtract what is already on
// an open (draft or sent) order, never propose it twice.
const cola = { id: 'cola', name: 'Coca-Cola', supplier: 'Drinks Co', currentQuantity: 6, targetQuantity: 20, unit: 'bottle', active: true }
const order = (status, quantity, receivedQuantity = 0) => ({
  id: `o-${status}-${quantity}`,
  status,
  items: [{ stockItemId: 'cola', quantity, receivedQuantity }],
})

describe('suggest subtracts open orders', () => {
  it('no order: proposes the full shortage (target 20, have 6, propose 14)', () => {
    expect(computeSuggestedOrder(cola)).toBe(14)
    expect(selectItemsToOrder([cola], [])).toHaveLength(1)
  })

  it('draft order for the shortage: nothing proposed again', () => {
    const orders = [order('draft', 14)]
    expect(selectItemsToOrder([cola], orders)).toHaveLength(0)
    expect(buildSupplierOrderGroups([cola], [], orders)).toEqual([])
    expect(buildStockDashboardSummary([cola], orders).toOrder).toBe(0)
  })

  it('sent order counts the same as draft', () => {
    expect(selectItemsToOrder([cola], [order('sent', 14)])).toHaveLength(0)
  })

  it('partial cover proposes only the rest (draft 10 of 14 missing, propose 4)', () => {
    const groups = buildSupplierOrderGroups([cola], [], [order('draft', 10)])
    expect(groups).toHaveLength(1)
    expect(groups[0].items[0].quantity).toBe(4)
    expect(groups[0].items[0].incomingQuantity).toBe(10)
  })

  it('received quantity on a sent order no longer counts as coming', () => {
    // Ordered 14, 14 arrived (on hand would include them); open = 0.
    expect(incomingOrderQuantityByItem([order('sent', 14, 14)]).get('cola')).toBeUndefined()
    expect(incomingOrderQuantityByItem([order('sent', 14, 4)]).get('cola')).toBe(10)
  })

  it('received and cancelled orders never subtract', () => {
    expect(selectItemsToOrder([cola], [order('received', 14)])).toHaveLength(1)
    expect(selectItemsToOrder([cola], [order('cancelled', 14)])).toHaveLength(1)
  })

  it('snake_case order lines from the database count too', () => {
    const orders = [{ status: 'draft', items: [{ stock_item_id: 'cola', quantity: 14, received_quantity: 0 }] }]
    expect(selectItemsToOrder([cola], orders)).toHaveLength(0)
  })
})

describe('new stock proposal subtracts drafts', () => {
  const row = { stock_item_id: 'cola', name: 'Coca-Cola', recorded: 6, target: 20, incoming: 0, missing: 14, proposed_quantity: 14 }
  const draft = {
    status: 'draft',
    destination_storage_id: 'back-1',
    items: [{ stock_item_id: 'cola', quantity: 14, received_quantity: 0 }],
  }

  it('fully covered by a draft: line drops out', () => {
    expect(adjustProposalForOpenOrders([row], [draft], 'back-1')).toEqual([])
  })

  it('partially covered: only the rest is proposed, incoming shown', () => {
    const partial = { ...draft, items: [{ stock_item_id: 'cola', quantity: 10, received_quantity: 0 }] }
    const [line] = adjustProposalForOpenOrders([row], [partial], 'back-1')
    expect(line.missing).toBe(4)
    expect(line.proposed_quantity).toBe(4)
    expect(line.incoming).toBe(10)
  })

  it('low alert agrees: draft cover silences the alert', () => {
    const lines = lowStockLines({
      pars: [{ stock_item_id: 'cola', workspace_storage_id: 'back-1', par_quantity: 20 }],
      balances: [{ stock_item_id: 'cola', workspace_storage_id: 'back-1', quantity: 6 }],
      orders: [draft],
      backStorageIds: ['back-1'],
    })
    expect(lines).toEqual([])
  })
})
