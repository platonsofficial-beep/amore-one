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
