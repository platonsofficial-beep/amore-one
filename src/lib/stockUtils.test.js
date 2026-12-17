import { describe, expect, it } from 'vitest'
import { computeSuggestedOrder, itemNeedsOrder, resolveStockParQuantity } from './stockCatalog'
import {
  buildStockDashboardSummary,
  formatStockActiveCountWord,
  formatStockBrowseResultCount,
  formatStockInactiveNote,
  formatStockTotalItemsLabel,
  buildStockManagerDailySnapshot,
  buildTodayStockActivitySummary,
  formatSharedStockHealthLine,
  formatTodayStockActivityLine,
  getStockModuleAlertItems,
  isStockMovementOnDate,
  resolveDashboardStockAlerts,
  resolveStockItemQuantityStatus,
  resolveStockItemStatus,
  resolveStockUsageCeiling,
} from './stockUtils'

const TODAY = '2026-07-08'

function makeItem(overrides = {}) {
  return {
    id: 'item-1',
    name: 'Tomatoes',
    active: true,
    currentQuantity: 5,
    minimumQuantity: 10,
    unit: 'kg',
    ...overrides,
  }
}

describe('stockUtils', () => {
  it('resolves out and low stock status from quantity thresholds', () => {
    expect(resolveStockItemStatus(makeItem({ currentQuantity: 0 }))).toBe('out')
    expect(resolveStockItemStatus(makeItem({ currentQuantity: 4, minimumQuantity: 10 }))).toBe('low')
    expect(resolveStockItemStatus(makeItem({ currentQuantity: 10, minimumQuantity: 10 }))).toBe('low')
    expect(resolveStockItemStatus(makeItem({
      currentQuantity: 72,
      minimumQuantity: 36,
      targetQuantity: 200,
    }))).toBe('ok')
    expect(resolveStockItemStatus(makeItem({ currentQuantity: 12, minimumQuantity: 10 }))).toBe('ok')
    expect(resolveStockItemStatus(makeItem({ active: false }))).toBe('inactive')
    expect(resolveStockItemStatus(makeItem({ active: undefined, currentQuantity: 0 }))).toBe('out')
  })

  it('resolves quantity status independently of active lifecycle (P8.24.1)', () => {
    expect(resolveStockItemQuantityStatus(makeItem({
      active: false,
      currentQuantity: 1,
      minimumQuantity: 5,
    }))).toBe('low')
    expect(resolveStockItemQuantityStatus(makeItem({
      active: false,
      currentQuantity: 0,
      minimumQuantity: 5,
    }))).toBe('out')
    expect(resolveStockItemQuantityStatus(makeItem({
      active: false,
      currentQuantity: 12,
      minimumQuantity: 5,
    }))).toBe('ok')
  })

  it('builds dashboard summary counts for manager daily view', () => {
    const summary = buildStockDashboardSummary([
      makeItem({ id: '1', currentQuantity: 0, minimumQuantity: 5 }),
      makeItem({ id: '2', currentQuantity: 2, minimumQuantity: 10 }),
      makeItem({ id: '3', currentQuantity: 20, minimumQuantity: 10, targetQuantity: 25 }),
      makeItem({ id: '4', currentQuantity: 30, minimumQuantity: 10 }),
    ])

    expect(summary.totalItems).toBe(4)
    expect(formatStockTotalItemsLabel(summary.totalItems)).toBe('4')
    expect(formatStockTotalItemsLabel(172)).toBe('172')
    expect(formatStockInactiveNote(8)).toBe('+8 inactive')
    expect(formatStockInactiveNote(0)).toBe('')
    expect(formatStockActiveCountWord(174)).toBe('active items')
    expect(formatStockActiveCountWord(1)).toBe('active item')
    expect(formatStockBrowseResultCount(182, 182, 'all')).toBe('Showing 182 of 182 active and inactive products')
    expect(formatStockBrowseResultCount(174, 174, 'active')).toBe('Showing 174 of 174 active products')
    expect(formatStockBrowseResultCount(8, 8, 'inactive')).toBe('Showing 8 of 8 inactive products')
    expect(summary.outOfStock).toBe(1)
    expect(summary.lowStock).toBe(1)
    expect(summary.toOrder).toBe(3)
  })

  it('marks low from the minimum and still orders up to the target', () => {
    const targetWins = makeItem({
      currentQuantity: 20,
      minimumQuantity: 10,
      targetQuantity: 25,
    })
    const minimumOnly = makeItem({
      currentQuantity: 8,
      minimumQuantity: 10,
    })
    const aboveTarget = makeItem({
      currentQuantity: 8,
      minimumQuantity: 10,
      targetQuantity: 6,
    })
    const out = makeItem({
      currentQuantity: 0,
      minimumQuantity: 2,
      targetQuantity: 5,
    })

    expect(resolveStockParQuantity(targetWins)).toBe(25)
    expect(resolveStockItemQuantityStatus(targetWins)).toBe('ok')
    expect(itemNeedsOrder(targetWins)).toBe(true)
    expect(computeSuggestedOrder(targetWins)).toBe(5)

    expect(resolveStockParQuantity(minimumOnly)).toBe(10)
    expect(resolveStockItemQuantityStatus(minimumOnly)).toBe('low')
    expect(computeSuggestedOrder(minimumOnly)).toBe(2)

    expect(resolveStockParQuantity(aboveTarget)).toBe(6)
    expect(resolveStockItemQuantityStatus(aboveTarget)).toBe('low')
    expect(itemNeedsOrder(aboveTarget)).toBe(false)
    expect(computeSuggestedOrder(aboveTarget)).toBe(0)

    expect(resolveStockItemQuantityStatus(out)).toBe('out')
    expect(computeSuggestedOrder(out)).toBe(5)
  })

  it('validates usage against the selected storage balance', () => {
    expect(resolveStockUsageCeiling({
      currentQuantity: 10,
    })).toBe(10)

    expect(resolveStockUsageCeiling({
      destinationStorage: { id: 'bar' },
      balanceQuantity: 2,
      currentQuantity: 10,
    })).toBe(2)

    expect(resolveStockUsageCeiling({
      destinationStorage: { id: 'bar' },
      balanceQuantity: 0,
      currentQuantity: 10,
    })).toBe(0)

    expect(resolveStockUsageCeiling({
      destinationStorage: { id: 'bar' },
      balanceQuantity: null,
      currentQuantity: 10,
    })).toBeNull()
  })

  it('maps stock module alerts with out items ranked before low items', () => {
    const alerts = getStockModuleAlertItems([
      makeItem({ id: 'low-1', name: 'Basil', currentQuantity: 2, minimumQuantity: 8 }),
      makeItem({ id: 'out-1', name: 'Avocado', currentQuantity: 0, minimumQuantity: 4 }),
    ])

    expect(alerts).toHaveLength(2)
    expect(alerts[0]).toMatchObject({
      id: 'out-1',
      name: 'Avocado',
      severity: 'critical',
      status: 'Out of Stock',
    })
    expect(alerts[1]).toMatchObject({
      id: 'low-1',
      severity: 'low',
      status: 'Low Stock',
    })
  })

  it('prefers stock module alerts and falls back to inventory alerts', () => {
    const inventoryAlerts = [
      { id: 'legacy-1', name: 'Legacy item', severity: 'low' },
    ]

    expect(resolveDashboardStockAlerts([], inventoryAlerts)).toEqual(inventoryAlerts)

    expect(resolveDashboardStockAlerts(
      [makeItem({ id: '1', currentQuantity: 12, minimumQuantity: 5 })],
      inventoryAlerts,
    )).toEqual(inventoryAlerts)

    expect(resolveDashboardStockAlerts(
      [makeItem({ id: '1', currentQuantity: 0, minimumQuantity: 5 })],
      inventoryAlerts,
    )).toEqual([expect.objectContaining({ id: '1', severity: 'critical' })])
  })

  it('detects stock movements on a given date key', () => {
    expect(isStockMovementOnDate({ createdAt: '2026-07-08T14:30:00.000Z' }, TODAY)).toBe(true)
    expect(isStockMovementOnDate({ createdAt: '2026-07-06T12:00:00.000Z' }, TODAY)).toBe(false)
  })

  it('summarizes today stock activity from latest item movements', () => {
    const summary = buildTodayStockActivitySummary([
      makeItem({
        id: '1',
        lastMovement: { type: 'stock_count', quantity: 12, createdAt: '2026-07-08T09:00:00.000Z' },
      }),
      makeItem({
        id: '2',
        lastMovement: { type: 'receive', quantity: 6, createdAt: '2026-07-08T11:00:00.000Z' },
      }),
      makeItem({
        id: '3',
        lastMovement: { type: 'usage', quantity: 2, createdAt: '2026-07-07T18:00:00.000Z' },
      }),
    ], TODAY)

    expect(summary.hasActivity).toBe(true)
    expect(summary.itemsTouched).toBe(2)
    expect(summary.counts).toBe(1)
    expect(summary.received).toBe(6)
    expect(formatTodayStockActivityLine(summary)).toBe('1 count · 6 received')
  })

  it('adds an explicit overflow entry instead of silently truncating alerts', () => {
    const items = Array.from({ length: 7 }, (_, index) => makeItem({
      id: `low-${index}`,
      name: `Item ${index}`,
      currentQuantity: 1,
      minimumQuantity: 5,
    }))
    const alerts = getStockModuleAlertItems(items, 5)
    expect(alerts).toHaveLength(6)
    expect(alerts.at(-1)).toMatchObject({ id: 'stock-alerts-more', isOverflow: true })
    expect(alerts.at(-1).name).toContain('2')
  })

  it('counts every movement today when a movements list is supplied', () => {
    const summary = buildTodayStockActivitySummary([], TODAY, [
      { itemId: '1', type: 'receive', quantity: 6, createdAt: '2026-07-08T08:00:00.000Z' },
      { itemId: '1', type: 'usage', quantity: 2, createdAt: '2026-07-08T09:00:00.000Z' },
      { itemId: '2', type: 'usage', quantity: 1, note: 'Waste · Broken', createdAt: '2026-07-08T10:00:00.000Z' },
      { itemId: '2', type: 'adjustment', quantity: 1, createdAt: '2026-07-08T11:00:00.000Z' },
      { itemId: '3', type: 'receive', quantity: 99, createdAt: '2026-07-07T11:00:00.000Z' },
    ])
    expect(summary).toMatchObject({
      movementCount: 4,
      itemsTouched: 2,
      received: 6,
      usage: 2,
      waste: 1,
      adjustments: 1,
      hasActivity: true,
    })
    expect(formatTodayStockActivityLine(summary)).toContain('1 waste')
    expect(formatTodayStockActivityLine(summary)).toContain('1 adjustment')
  })

  it('shows the same to-order total on the shared health line', () => {
    expect(formatSharedStockHealthLine({ outOfStock: 7, lowStock: 15, toOrder: 31 }))
      .toBe('7 out · 15 low · 31 to order')
  })

  it('builds a manager daily snapshot with orders and activity', () => {
    const snapshot = buildStockManagerDailySnapshot(
      [
        makeItem({ id: '1', currentQuantity: 0, minimumQuantity: 4 }),
        makeItem({
          id: '2',
          currentQuantity: 8,
          minimumQuantity: 10,
          lastMovement: { type: 'receive', quantity: 3, createdAt: '2026-07-08T08:00:00.000Z' },
        }),
      ],
      {
        draftCount: 1,
        awaitingDeliveryCount: 2,
        partialCount: 1,
        pendingCount: 4,
      },
      TODAY,
    )

    expect(snapshot.outOfStock).toBe(1)
    expect(snapshot.pendingDeliveries).toBe(3)
    expect(snapshot.pendingOrders).toBe(4)
    expect(snapshot.activityLine).toBe('3 received')
  })
})
