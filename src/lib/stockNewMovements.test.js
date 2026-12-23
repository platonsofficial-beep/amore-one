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

import { clampZoom, lowStockLines, parseCountQuantity, pinchZoom, venueStockPreset } from './stockNewMovements'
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
})
