/**
 * @vitest-environment jsdom
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NewStockView } from './NewStockView'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
window.HTMLElement.prototype.scrollIntoView = vi.fn()

const home = {
  storages: [
    { id: 'storage-back', name: 'Beverage', department_id: 'dept-bar', stock_position: 'back', is_supply: true },
    { id: 'storage-bar', name: 'Bar', department_id: 'dept-bar', stock_position: 'service', is_supply: false },
  ],
  balances: [
    { stock_item_id: 'item-cola', workspace_storage_id: 'storage-back', quantity: 10 },
    { stock_item_id: 'item-wine', workspace_storage_id: 'storage-bar', quantity: 3 },
  ],
  pars: [{ stock_item_id: 'item-cola', workspace_storage_id: 'storage-back', par_quantity: 24 }],
  items: [
    { id: 'item-cola', name: 'Coca-Cola 330ml', unit: 'can', category: 'Soft drinks', supplier: 'Lanitis', cost_price: 0.5 },
    { id: 'item-wine', name: 'House Wine', unit: 'bottle', category: 'Wine', supplier: 'Vasilikon', cost_price: 6 },
  ],
  departments: [{ id: 'dept-bar', name: 'Bar' }],
  discrepancies: [], expiries: [],
  suppliers: [{ id: 'supplier-1', company_name: 'Lanitis' }],
  members: [], employees: [], memberDepartments: [], storageDepartments: [], receivingAccess: [],
  orders: [], canReceive: false,
}

vi.mock('../../services/stockNewMovementService', () => ({
  countNewStock: vi.fn(), createNewDepartment: vi.fn(), createNewProduct: vi.fn(),
  createNewStockOrder: vi.fn(), createNewStorage: vi.fn(), createNewSupplier: vi.fn(),
  fetchNewStockHome: vi.fn(async () => home), getNewOrderProposal: vi.fn(async () => []),
  getNewStockHistory: vi.fn(async () => []), markNewOrderSent: vi.fn(),
  newStockRequestId: vi.fn(() => 'request-1'), receiveNewStock: vi.fn(),
  recordNewBreakage: vi.fn(), setMemberDepartment: vi.fn(), setReceivingAccess: vi.fn(),
  setStorageDepartments: vi.fn(), transferNewStock: vi.fn(), uploadNewStockInvoicePhoto: vi.fn(),
}))

describe('library filter groups', () => {
  afterEach(() => { document.body.innerHTML = '' })

  it('groups filters, shows removable active chips and clears all', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    await act(async () => {
      root.render(createElement(NewStockView, { workspaceId: 'workspace-1', isOwner: true, canManage: true }))
      await Promise.resolve()
    })

    const heads = [...host.querySelectorAll('.new-stock-library-group-head strong')].map((n) => n.textContent)
    expect(heads).toEqual(['Status', 'Where', 'Product', 'Quantities and prices', 'Sort'])
    // Status open by default with counts, other groups collapsed.
    expect(host.querySelector('.new-stock-library-status').textContent).toContain('All (2)')
    expect(host.querySelectorAll('.new-stock-library-group-body')).toHaveLength(1)

    const whereHead = [...host.querySelectorAll('.new-stock-library-group-head')]
      .find((b) => b.textContent.includes('Where'))
    await act(async () => { whereHead.click() })
    const storageSelect = [...host.querySelectorAll('.new-stock-library-group-body select')][0]
    expect(storageSelect.textContent).toContain('Beverage (1)')
    await act(async () => {
      storageSelect.value = 'storage-back'
      storageSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(host.textContent).toContain('Showing 1 of 2 products')
    expect(host.querySelector('.new-stock-library-active').textContent).toContain('Beverage')
    expect(whereHead.querySelector('em').textContent).toBe('1')

    const chip = host.querySelector('.new-stock-library-chip')
    await act(async () => { chip.click() })
    expect(host.textContent).toContain('Showing 2 of 2 products')
    expect(host.querySelector('.new-stock-library-active')).toBeNull()

    const lowButton = [...host.querySelectorAll('.new-stock-library-group-head')]
      .find((b) => b.textContent.includes('Status'))
    await act(async () => { lowButton.click() })
    const low = [...host.querySelectorAll('.new-stock-library-status button')]
      .find((b) => b.textContent.includes('Low'))
    await act(async () => { low.click() })
    expect(host.querySelector('.new-stock-library-active').textContent).toContain('Low')
    const clear = [...host.querySelectorAll('button')].find((b) => b.textContent.includes('Clear all'))
    await act(async () => { clear.click() })
    expect(host.textContent).toContain('Showing 2 of 2 products')
    expect(host.querySelector('.new-stock-library-active')).toBeNull()
  })
})
