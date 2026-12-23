import { describe, expect, it } from 'vitest'
import { buildLibraryRows, filterLibraryRows, libraryStatusCounts } from './stockLibrary'

const data = {
  departments: [{ id: 'bar', name: 'Bar' }, { id: 'kitchen', name: 'Kitchen' }],
  storages: [
    { id: 'front', name: 'Bar', department_id: 'bar', stock_position: 'service' },
    { id: 'back', name: 'Beverage', department_id: 'bar', stock_position: 'back' },
    { id: 'kback', name: 'Kitchen store', department_id: 'kitchen', stock_position: 'back' },
  ],
  storageDepartments: [{ workspace_storage_id: 'back', department_id: 'kitchen' }],
  suppliers: [{ id: 's1', company_name: 'Lanitis' }],
  items: [
    { id: 'cola', name: 'Coca-Cola', unit: 'can', category: 'Soft drinks', supplier_id: 's1', packaging_note: 'Pack of 24', cost_price: 0.5, expiry_alert_days: 30 },
    { id: 'gin1', name: 'Gin', unit: 'bottle', category: 'Spirits', supplier: 'A' },
    { id: 'gin2', name: 'Gin', unit: 'bottle', category: 'Spirits', supplier: 'B' },
    { id: 'cream', name: 'Cream', unit: 'litre', category: 'Fresh', supplier: 'Troodos', expiry_alert_days: 1 },
    { id: 'zero', name: 'Zero item', unit: 'piece', category: '', supplier: '' },
  ],
  balances: [
    { stock_item_id: 'cola', workspace_storage_id: 'front', quantity: 5 },
    { stock_item_id: 'cola', workspace_storage_id: 'back', quantity: 10 },
    { stock_item_id: 'gin1', workspace_storage_id: 'back', quantity: 7 },
    { stock_item_id: 'cream', workspace_storage_id: 'kback', quantity: 6 },
  ],
  pars: [
    { stock_item_id: 'cola', workspace_storage_id: 'front', par_quantity: 20 },
    { stock_item_id: 'cola', workspace_storage_id: 'back', par_quantity: 24 },
  ],
  expiries: [{ stock_item_id: 'cream', workspace_storage_id: 'kback', quantity_remaining: 6, expiry_date: '2026-12-24' }],
  orders: [], movements: [{ stock_item_id: 'cola', created_at: '2026-12-22T10:00:00Z' }, { stock_item_id: 'cream', created_at: '2026-12-01T10:00:00Z' }],
}

describe('stock library', () => {
  const rows = buildLibraryRows(data, new Date('2026-12-23T12:00:00'))
  it('shows every item by default, zero and duplicates included, with storage totals', () => {
    expect(rows).toHaveLength(5)
    const cola = rows.find((r) => r.id === 'cola')
    expect(cola.total).toBe(15)
    expect(cola.supplier).toBe('Lanitis')
    expect(cola.breakdown.map((r) => [r.storageName, r.quantity, r.target])).toEqual([
      ['Bar', 5, 20], ['Beverage', 10, 24],
    ])
    expect(rows.find((r) => r.id === 'zero').isOut).toBe(true)
  })
  it('filters search/storage/department/supplier/category/status and sorts', () => {
    expect(filterLibraryRows(rows, { search: 'lanitis' }).map((r) => r.id)).toEqual(['cola'])
    expect(filterLibraryRows(rows, { storageId: 'kback' }).map((r) => r.id)).toEqual(['cream'])
    expect(filterLibraryRows(rows, { departmentId: 'kitchen' }).map((r) => r.id).sort()).toEqual(['cola', 'cream', 'gin1'])
    expect(filterLibraryRows(rows, { supplier: 'Troodos', category: 'Fresh' }).map((r) => r.id)).toEqual(['cream'])
    expect(filterLibraryRows(rows, { status: 'low' }).map((r) => r.id)).toEqual(['cola'])
    expect(filterLibraryRows(rows, { status: 'expiring' }).map((r) => r.id)).toEqual(['cream'])
    expect(filterLibraryRows(rows, { status: 'duplicate' })).toHaveLength(2)
    expect(filterLibraryRows(rows, { sort: 'quantity-desc' })[0].id).toBe('cola')
    expect(filterLibraryRows(rows, { sort: 'quantity-asc' })[0].total).toBe(0)
    expect(filterLibraryRows(rows, { unit: 'can', position: 'back', target: 'has' }).map((r) => r.id)).toEqual(['cola'])
    expect(filterLibraryRows(rows, { position: 'service' }).map((r) => r.id)).toEqual(['cola'])
    expect(filterLibraryRows(rows, { target: 'none' })).toHaveLength(4)
    expect(filterLibraryRows(rows, { supplier: '__none__' }).map((r) => r.id)).toEqual(['zero'])
    expect(filterLibraryRows(rows, { price: '0-1' }).map((r) => r.id)).toEqual(['cola'])
    expect(filterLibraryRows(rows, { price: 'none' })).toHaveLength(4)
    expect(filterLibraryRows(rows, { quantity: '6-20' }).map((r) => r.id).sort()).toEqual(['cola', 'cream', 'gin1'])
    expect(filterLibraryRows(rows, { quantity: '0-0' })).toHaveLength(2)
    expect(filterLibraryRows(rows, { status: 'recent' }).map((r) => r.id)).toEqual(['cola'])
  })
  it('counts match what each status chip will show', () => {
    expect(libraryStatusCounts(rows, {})).toEqual({ all: 5, low: 1, out: 2, expiring: 1, duplicate: 2, recent: 1 })
    expect(libraryStatusCounts(rows, { category: 'Spirits' }).all).toBe(2)
  })
})
