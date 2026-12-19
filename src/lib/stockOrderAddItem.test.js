import { describe, expect, it } from 'vitest'
import { addDraftOrderItem, buildDraftAddItemOptions } from './stockOrderUtils'

const tork = { id: 'tork', name: 'Tork Bar Towel Roll 2-ply', unit: 'Roll', costPrice: 6.5, supplierId: 'horeca' }
const napkins = { id: 'nap', name: 'Napkins', unit: 'Pack', costPrice: 3, supplierId: 'horeca' }
const cola = { id: 'cola', name: 'Cola', unit: 'Can', costPrice: 0.5, supplierId: 'other' }

describe('addDraftOrderItem', () => {
  it('adds a new line with catalog price and total', () => {
    const next = addDraftOrderItem(
      [{ id: 'l1', stockItemId: 'tork', itemName: tork.name, quantity: 6, unit: 'Roll', costPrice: 6.5, totalPrice: 39 }],
      napkins, 2,
    )
    expect(next).toHaveLength(2)
    expect(next[1]).toMatchObject({ stockItemId: 'nap', quantity: 2, costPrice: 3, totalPrice: 6 })
  })

  it('merges into the existing line instead of duplicating', () => {
    const next = addDraftOrderItem(
      [{ id: 'l1', stockItemId: 'tork', itemName: tork.name, quantity: 6, unit: 'Roll', costPrice: 6.5, totalPrice: 39 }],
      tork, 4,
    )
    expect(next).toHaveLength(1)
    expect(next[0]).toMatchObject({ id: 'l1', quantity: 10, totalPrice: 65 })
  })

  it('price override wins, empty override keeps catalog price', () => {
    expect(addDraftOrderItem([], cola, 10, '0,60')[0]).toMatchObject({ costPrice: 0.6, totalPrice: 6 })
    expect(addDraftOrderItem([], cola, 10, '')[0]).toMatchObject({ costPrice: 0.5, totalPrice: 5 })
  })

  it('refuses inactive items and non-positive quantities', () => {
    expect(addDraftOrderItem([], { ...cola, active: false }, 1)).toEqual([])
    expect(addDraftOrderItem([], cola, 0)).toEqual([])
  })
})

describe('buildDraftAddItemOptions', () => {
  it('puts this supplier first, others after, inactive excluded', () => {
    const { supplierItems, otherItems } = buildDraftAddItemOptions(
      [cola, napkins, tork, { id: 'x', name: 'Old', active: false, supplierId: 'horeca' }],
      { supplierId: 'horeca', supplier: 'Nicosia HORECA Consumables' },
    )
    expect(supplierItems.map((i) => i.id)).toEqual(['nap', 'tork'])
    expect(otherItems.map((i) => i.id)).toEqual(['cola'])
  })

  it('matches by supplier name when ids are missing', () => {
    const { supplierItems } = buildDraftAddItemOptions(
      [{ id: 'a', name: 'A', supplier: 'Nicosia HORECA Consumables' }, cola],
      { supplier: 'nicosia horeca consumables' },
    )
    expect(supplierItems.map((i) => i.id)).toEqual(['a'])
  })
})
