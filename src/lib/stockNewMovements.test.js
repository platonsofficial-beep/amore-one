import { describe, expect, it } from 'vitest'
import { fillEquation, firstLowBackStorageId, orderProposalLine, parseStockQuantity, withManualOrderQuantity } from './stockNewMovements'

describe('new stock movements', () => {
  it('fill: target 20, take 15, had 5, after 20', () => {
    expect(fillEquation({ target: 20, taken: '15' })).toEqual({ target: 20, taken: 15, had: 5, after: 20 })
  })
  it('decimals with comma', () => {
    expect(parseStockQuantity('4,5')).toBe(4.5)
    expect(fillEquation({ target: 10, taken: '4,5' }).had).toBe(5.5)
  })
  it('proposal 14 manually edited to 24 singles', () => {
    const line = orderProposalLine({ target: 24, recorded: 10 })
    expect(line.proposedQuantity).toBe(14)
    expect(withManualOrderQuantity(line, 24).orderedQuantity).toBe(24)
  })
  it('orders tab preselects first back storage with low items', () => {
    const back = [{ id: 'beverage' }, { id: 'wine' }]
    expect(firstLowBackStorageId([{ storage: { id: 'wine' } }], back)).toBe('wine')
    expect(firstLowBackStorageId([], back)).toBe('beverage')
    expect(firstLowBackStorageId([], [])).toBe('')
  })
})

import { clampZoom, departmentExists, duplicateProductGroups, duplicateProductIds, lowStockLines, missingDepartmentNames, parseCountQuantity, pinchZoom, productDisplayName, stockSetupHeadingKey, venueStockPreset } from './stockNewMovements'
describe('next stock', () => {
  it('blank count is not zero, zero counts', () => {
    expect(parseCountQuantity('')).toBeNull()
    expect(parseCountQuantity('0')).toBe(0)
    expect(parseCountQuantity('2,5')).toBe(2.5)
  })
  it('Kraft 0/1 and Onions 3/10 alert agrees with proposal, incoming subtracted', () => {
    const lines = lowStockLines({
      backStorageIds: ['main'],
      pars: [
        { stock_item_id: 'kraft', workspace_storage_id: 'main', par_quantity: 1, target_kind: 'fill' },
        { stock_item_id: 'onions', workspace_storage_id: 'main', par_quantity: 10, target_kind: 'fill' },
      ],
      balances: [
        { stock_item_id: 'kraft', workspace_storage_id: 'main', quantity: 0 },
        { stock_item_id: 'onions', workspace_storage_id: 'main', quantity: 3 },
      ],
      orders: [{ status: 'sent', destination_storage_id: 'main', items: [
        { stock_item_id: 'onions', quantity: 7, received_quantity: 0 },
      ] }],
    })
    expect(lines).toEqual([expect.objectContaining({ stockItemId: 'kraft', missing: 1, incoming: 0 })])
  })
  it('venue presets and zoom clamp', () => {
    expect(venueStockPreset('hotel').departments).toContain('Housekeeping')
    expect(clampZoom(9)).toBe(4)
    expect(pinchZoom(1, 100, 200)).toBe(2)
  })
  it('setup heading is dynamic and never calls stocked venue empty', () => {
    expect(stockSetupHeadingKey({})).toBe('Empty stock — set up your venue')
    expect(stockSetupHeadingKey({ storages: [{ id: 'bar' }] })).toBe('Almost ready — add your products.')
    expect(stockSetupHeadingKey({ items: [{ id: 'gin' }], storages: [{ id: 'bar' }] }))
      .toBe('Your stock is already set up — add or change what you need.')
    expect(stockSetupHeadingKey({ balances: [{ quantity: 3 }] }))
      .toBe('Your stock is already set up — add or change what you need.')
  })
  it('restaurant preset shows only Service missing when Bar and Kitchen exist', () => {
    const existing = [{ name: 'Bar' }, { name: 'Kitchen' }]
    expect(missingDepartmentNames(venueStockPreset('restaurant').departments, existing)).toEqual(['Service'])
    expect(departmentExists(' service ', [{ name: 'Service' }])).toBe(true)
    expect(missingDepartmentNames(['Service', 'service', 'Bar'], existing)).toEqual(['Service'])
  })
  it('duplicate product names stay separate and get distinguishing labels', () => {
    const items = [
      { id: '11111111-1111-4111-8111-111111111111', name: 'Gin', supplier: 'Supplier A', unit: 'bottle' },
      { id: '22222222-2222-4222-8222-222222222222', name: ' gin ', supplier: 'Supplier B', unit: 'bottle' },
      { id: '33333333-3333-4333-8333-333333333333', name: 'Vodka', supplier: 'Supplier A', unit: 'bottle' },
    ]
    expect(duplicateProductGroups(items)).toHaveLength(1)
    const duplicateIds = duplicateProductIds(items)
    expect([...duplicateIds]).toEqual([items[0].id, items[1].id])
    expect(productDisplayName(items[0], duplicateIds)).toBe('Gin · Supplier A · bottle · #1111')
    expect(productDisplayName(items[1], duplicateIds)).toBe('gin · Supplier B · bottle · #2222')
    expect(productDisplayName(items[2], duplicateIds)).toBe('Vodka')
  })
})
