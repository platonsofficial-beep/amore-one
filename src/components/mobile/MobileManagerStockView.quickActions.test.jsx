/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot } from 'react-dom/client'

vi.mock('../stock/StockDashboardMovementDialog', () => ({
  StockDashboardMovementDialog: () => createElement('div', { 'data-testid': 'movement' }),
}))
vi.mock('../stock/StockItemFormModal', () => ({
  StockItemFormModal: ({ initialItem, onSubmit }) => createElement(
    'div',
    { 'data-testid': initialItem ? 'edit' : 'create' },
    createElement('button', {
      type: 'button',
      onClick: () => onSubmit({ name: 'New' }, {}),
    }, 'save'),
  ),
}))

const { MobileManagerStockView } = await import('./MobileManagerStockView')
globalThis.IS_REACT_ACT_ENVIRONMENT = true

function render(props) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => root.render(createElement(MobileManagerStockView, {
    stockItems: [], isWorkspaceReady: true, canManageStock: true, ...props,
  })))
  return { container, unmount: () => { act(() => root.unmount()); container.remove() } }
}
const quickBtn = (c, label) => Array.from(
  c.querySelectorAll('.mobile-manager-stock-quick-btn'),
).find((b) => b.textContent.includes(label))

describe('portrait stock quick actions', () => {
  it('offers Add item / Add supplier and opens the create flows', async () => {
    const onCreateItem = vi.fn(async () => {})
    const onOpenAddSupplier = vi.fn()
    const { container, unmount } = render({ onCreateItem, onOpenAddSupplier })
    const addItem = quickBtn(container, 'Add item')
    const addSupplier = quickBtn(container, 'Add supplier')
    expect(addItem).toBeTruthy()
    expect(addSupplier).toBeTruthy()
    expect(addItem.disabled).toBe(false)
    expect(addSupplier.disabled).toBe(false)

    act(() => addSupplier.click())
    expect(onOpenAddSupplier).toHaveBeenCalledTimes(1)

    act(() => addItem.click())
    const create = container.querySelector('[data-testid=create]')
    expect(create).toBeTruthy()
    await act(async () => { create.querySelector('button').click() })
    expect(onCreateItem).toHaveBeenCalledWith({ name: 'New' }, {})
    unmount()
  })

  it('hides create actions when handlers are not wired', () => {
    const { container, unmount } = render({})
    expect(quickBtn(container, 'Add item')).toBeUndefined()
    expect(quickBtn(container, 'Add supplier')).toBeUndefined()
    unmount()
  })
})
