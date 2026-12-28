import { describe, expect, it } from 'vitest'
import { buildEmptyStockItemForm, validateStockItemForm } from './stockCatalog'
import { buildStockItemUpdatePayload } from './stockBulkActions'

describe('default subcategory', () => {
  it('does not default Beverages to Beer or Meat and Seafood to Beef', () => {
    expect(buildEmptyStockItemForm('Beverages').itemType).toBe('')
    expect(buildEmptyStockItemForm('Meat and Seafood').itemType).toBe('')
    expect(buildEmptyStockItemForm('Spirits').itemType).toBe('')
  })

  it('requires an explicit subcategory before saving', () => {
    const form = {
      ...buildEmptyStockItemForm('Beverages'),
      name: 'Cola',
      storageLocation: 'Main Storage',
    }
    expect(validateStockItemForm(form)).not.toBe('')
    expect(validateStockItemForm({ ...form, itemType: 'Soft Drink' })).toBe('')
  })

  it('bulk category change marks the subcategory Other, never the first option', () => {
    const payload = buildStockItemUpdatePayload(
      {
        name: 'Shrimp',
        category: 'Fresh',
        itemType: 'Dairy',
        supplier: '',
        storageLocation: 'Fridge',
        unit: 'Kilogram',
        minimumQuantity: 0,
        targetQuantity: null,
        orderQuantity: null,
        costPrice: 0,
      },
      { category: 'Meat and Seafood' },
    )
    expect(payload.itemType).toBe('Other')
  })
})
