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
  storages: [{ id: 'storage-1', name: 'Main Storage', department_id: null, stock_position: 'back', is_supply: true }],
  balances: [], pars: [], items: [],
  departments: [{ id: 'dept-bar', name: 'Bar' }, { id: 'dept-kitchen', name: 'Kitchen' }],
  discrepancies: [], expiries: [],
  suppliers: [{ id: 'supplier-1', company_name: 'Existing Supplier' }],
  members: [
    { id: 'member-owner', display_name: 'Platon Owner', email: 'owner@example.com', role: 'owner', employee_id: 'employee-owner' },
    { id: 'member-manager', display_name: 'Stelios Manager', email: 'manager@example.com', role: 'manager', employee_id: 'employee-manager' },
  ],
  employees: [
    { id: 'employee-owner', full_name: 'Platon Owner', position: 'Owner', department: 'Management', active: true },
    { id: 'employee-manager', full_name: 'Stelios Manager', position: 'Manager', department: 'Management', active: true },
    { id: 'employee-chef', full_name: 'Maria Chef', position: 'Chef', department: 'Kitchen', active: true },
    { id: 'employee-old', full_name: 'Nikos Old', position: 'Waiter', department: 'Service', active: false },
  ],
  memberDepartments: [{ workspace_member_id: 'member-manager', department_id: 'dept-bar', access_level: 2 }],
  storageDepartments: [], receivingAccess: [], orders: [],
  canReceive: false,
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

function setInputValue(input, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  setter.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('new product inline supplier', () => {
  afterEach(() => { document.body.innerHTML = '' })

  it('starts collapsed and preserves entered values when closed and reopened', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    await act(async () => {
      root.render(createElement(NewStockView, { workspaceId: 'workspace-1', isOwner: true, canManage: true }))
      await Promise.resolve()
    })

    const setupGear = host.querySelector('.new-stock-gear')
    expect(setupGear.getAttribute('aria-label')).toBe('Stock setup')
    expect([...host.querySelectorAll('.new-stock-tabs button')].map((button) => button.textContent))
      .toEqual(['Library', 'Storages', 'Orders', 'Transfer', 'Counting', 'History'])
    await act(async () => { setupGear.click() })
    const productsNav = [...host.querySelectorAll('.new-stock-setup-nav button')]
      .find((button) => button.textContent.trim() === 'Products')
    await act(async () => { productsNav.click() })

    const groups = [...host.querySelectorAll('.new-stock-product-group')]
    expect(groups.map((group) => group.querySelector('h5').textContent))
      .toEqual(['Product', 'Supplier', 'Quantities and prices'])
    expect(groups[0].textContent).toContain('Storage')
    expect(groups[0].textContent).not.toContain('Target')
    expect(groups[1].querySelector('select')).not.toBeNull()
    expect(groups[1].querySelector('.new-stock-new-supplier-toggle')).not.toBeNull()
    expect(groups[2].textContent).toContain('Target')
    expect(groups[2].textContent).toContain('Cost price')

    const hints = [...host.querySelectorAll('.new-stock-field-hint')].map((hint) => hint.textContent)
    expect(hints).toHaveLength(12)
    expect(hints).toContain('The name as you say it. E.g. Coca-Cola 330ml.')
    expect(hints).toContain('How the supplier brings it. E.g. pack of 24. You still count singles.')
    expect(hints).toContain('How many you want there. E.g. 20 Coca-Cola.')
    expect(hints).toContain('How many days before it expires we warn you. E.g. 1 for cream, 30 for soft drinks.')

    const unitChips = [...groups[0].querySelectorAll('[aria-label="Unit options"] button')]
    const packagingChips = [...groups[0].querySelectorAll('[aria-label="Packaging options"] button')]
    expect(unitChips.map((chip) => chip.textContent))
      .toEqual(['bottle', 'can', 'kg', 'litre', 'piece', 'box'])
    expect(packagingChips.map((chip) => chip.textContent))
      .toEqual(['Single', 'Pack of 6', 'Pack of 12', 'Pack of 24', 'Case'])
    const [, unitInput, packagingInput] = groups[0].querySelectorAll('input')
    await act(async () => { unitChips[0].click(); packagingChips[3].click() })
    expect(unitInput.value).toBe('bottle')
    expect(packagingInput.value).toBe('Pack of 24')
    expect(unitChips[0].getAttribute('aria-pressed')).toBe('true')
    expect(unitChips[0].className).toContain('is-selected')
    expect(packagingChips[3].getAttribute('aria-pressed')).toBe('true')
    await act(async () => {
      setInputValue(unitInput, 'bag')
      setInputValue(packagingInput, 'crate of 18')
    })
    expect(unitInput.value).toBe('bag')
    expect(packagingInput.value).toBe('crate of 18')
    expect(unitChips.every((chip) => chip.getAttribute('aria-pressed') === 'false')).toBe(true)
    expect(packagingChips.every((chip) => chip.getAttribute('aria-pressed') === 'false')).toBe(true)

    const storageSelect = groups[0].querySelector('select')
    await act(async () => {
      storageSelect.value = 'storage-1'
      storageSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(groups[2].textContent).toContain('Back storage: we order up to this. E.g. target 24, you have 10, proposal 14.')

    const toggle = host.querySelector('.new-stock-new-supplier-toggle')
    const fields = host.querySelector('#new-stock-new-supplier-fields')
    expect(toggle).not.toBeNull()
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(fields.hidden).toBe(true)

    await act(async () => { toggle.click() })
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(fields.hidden).toBe(false)

    const [company, email, phone] = fields.querySelectorAll('input')
    await act(async () => {
      setInputValue(company, 'New Supplier Ltd')
      setInputValue(email, 'supplier@example.com')
      setInputValue(phone, '99123456')
    })

    await act(async () => { toggle.click() })
    expect(fields.hidden).toBe(true)
    expect(toggle.textContent).toContain('New Supplier Ltd')

    await act(async () => { toggle.click() })
    expect(fields.hidden).toBe(false)
    expect([...fields.querySelectorAll('input')].map((input) => input.value))
      .toEqual(['New Supplier Ltd', 'supplier@example.com', '99123456'])

    await act(async () => { root.unmount() })
  })

  it('shows whole team with owner, editable linked and disabled unlinked people', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    await act(async () => {
      root.render(createElement(NewStockView, { workspaceId: 'workspace-1', isOwner: true, canManage: true }))
      await Promise.resolve()
    })
    const setupGear = host.querySelector('.new-stock-gear')
    expect(setupGear.getAttribute('aria-label')).toBe('Stock setup')
    expect([...host.querySelectorAll('.new-stock-tabs button')].map((button) => button.textContent))
      .toEqual(['Library', 'Storages', 'Orders', 'Transfer', 'Counting', 'History'])
    await act(async () => { setupGear.click() })
    const accessNav = [...host.querySelectorAll('.new-stock-setup-nav button')]
      .find((button) => button.textContent.trim() === 'Access')
    await act(async () => { accessNav.click() })

    const rows = [...host.querySelectorAll('#stock-setup-access .new-stock-access-row')]
    expect(rows.map((row) => row.querySelector('strong').textContent))
      .toEqual(['Platon Owner', 'Stelios Manager', 'Maria Chef', 'Nikos Old'])
    expect(rows[0].textContent).toContain('Sees everything')
    expect([...rows[0].querySelectorAll('input[type="checkbox"]')].every((box) => box.checked && box.disabled)).toBe(true)
    expect([...rows[1].querySelectorAll('input[type="checkbox"]')].map((box) => [box.checked, box.disabled]))
      .toEqual([[true, false], [false, false], [false, false]])
    expect(rows[2].textContent).toContain('No account yet')
    expect(rows[2].textContent).toContain('Invite them and connect their account first')
    expect([...rows[2].querySelectorAll('input[type="checkbox"]')].every((box) => !box.checked && box.disabled)).toBe(true)
    expect(rows[3].textContent).toContain('Inactive')

    const search = host.querySelector('#new-stock-access-search')
    await act(async () => { setInputValue(search, 'Maria') })
    const visibleRows = [...host.querySelectorAll('#stock-setup-access .new-stock-access-row')]
    expect(visibleRows).toHaveLength(1)
    expect(visibleRows[0].textContent).toContain('Maria Chef')
    await act(async () => { root.unmount() })
  })
})
