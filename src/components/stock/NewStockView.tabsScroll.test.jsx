/**
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NewStockView } from './NewStockView'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
window.HTMLElement.prototype.scrollIntoView = vi.fn()

const home = {
  storages: [], balances: [], pars: [], items: [], departments: [],
  discrepancies: [], expiries: [], suppliers: [], members: [], employees: [],
  memberDepartments: [], storageDepartments: [], receivingAccess: [],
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

describe('stock tabs scroll band', () => {
  afterEach(() => { document.body.innerHTML = '' })

  it('marks tabs stuck only after they stick, and clears at the top', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    await act(async () => {
      root.render(createElement(NewStockView, { workspaceId: 'workspace-1', isOwner: true, canManage: true }))
      await Promise.resolve()
    })
    const sentinel = host.querySelector('.new-stock-tabs-sentinel')
    const tabs = host.querySelector('.new-stock-tabs')
    expect(sentinel).not.toBeNull()
    expect(tabs.classList.contains('is-stuck')).toBe(false)

    let sentinelTop = 80
    sentinel.getBoundingClientRect = () => ({ top: sentinelTop })
    tabs.getBoundingClientRect = () => ({ top: 81 })
    await act(async () => {
      document.dispatchEvent(new Event('scroll'))
      await new Promise((resolve) => requestAnimationFrame(resolve))
    })
    expect(tabs.classList.contains('is-stuck')).toBe(false)

    sentinelTop = -300
    await act(async () => {
      document.dispatchEvent(new Event('scroll'))
      await new Promise((resolve) => requestAnimationFrame(resolve))
    })
    expect(tabs.classList.contains('is-stuck')).toBe(true)

    sentinelTop = 80
    await act(async () => {
      document.dispatchEvent(new Event('scroll'))
      await new Promise((resolve) => requestAnimationFrame(resolve))
    })
    expect(tabs.classList.contains('is-stuck')).toBe(false)
    await act(async () => root.unmount())
  })

  it('keeps the stuck-tabs band inside the column (no 100vw overflow / black bar)', () => {
    const css = readFileSync('src/components/stock/newStock.css', 'utf8')
    expect(css).not.toContain('100vw')
    expect(css).not.toContain('height:100vh;background:var(--one-bg)')
    expect(css).toMatch(/\.new-stock\{[^}]*overflow-x:clip/)
    expect(css).toMatch(/\.mobile-expanded-scroll \.new-stock-tabs\{top:var\(--one-portrait-band,0px\)\}/)
    expect(css).toMatch(/\.new-stock-tabs\.is-stuck::before\{[^}]*left:0;right:0;bottom:100%;height:16px/)
  })
})
