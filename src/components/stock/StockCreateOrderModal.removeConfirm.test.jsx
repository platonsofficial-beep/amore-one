/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { StockCreateOrderModal } from './StockCreateOrderModal'

const groups = [
  {
    groupKey: 'lanitis', supplier: 'Lanitis', notes: '', expectedDeliveryDate: '',
    items: [
      { stockItemId: 'a', itemName: 'Rum', quantity: 2, unit: 'bottle', costPrice: 10 },
      { stockItemId: 'b', itemName: 'Gin', quantity: 1, unit: 'bottle', costPrice: 12 },
    ],
  },
  {
    groupKey: 'keo', supplier: 'KEO', notes: '', expectedDeliveryDate: '',
    items: [{ stockItemId: 'c', itemName: 'Beer', quantity: 24, unit: 'bottle', costPrice: 1 }],
  },
]

let root
let container
afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  document.body.innerHTML = ''
})

async function render(onClose = vi.fn()) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(createElement(StockCreateOrderModal, { initialGroups: groups, onClose, onSubmit: vi.fn() }))
  })
  return onClose
}

const suppliers = () => [...document.querySelectorAll('.stock-create-order-group-title')].map((el) => el.textContent)
const dialog = () => document.querySelector('.stock-create-order-remove-confirm')
const click = (el) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
const button = (root, text) => [...root.querySelectorAll('button')].find((b) => b.textContent.trim() === text)

describe('Create supplier orders: immediate removal with Undo (Package B)', () => {
  it('removes a supplier immediately, with no confirmation dialog', async () => {
    const onClose = await render()
    click(document.querySelector('.stock-create-order-remove-group'))
    expect(dialog()).toBeNull()
    expect(suppliers()).toEqual(['KEO'])
    expect(onClose).not.toHaveBeenCalled()
  })

  it('Undo brings the removed supplier back', async () => {
    await render()
    click(document.querySelector('.stock-create-order-remove-group'))
    expect(suppliers()).toEqual(['KEO'])
    const toast = document.querySelector('.stock-create-order-undo-toast')
    expect(toast.textContent).toContain('Removed Lanitis')
    click(button(toast, 'Undo'))
    expect(suppliers()).toEqual(['Lanitis', 'KEO'])
  })

  it('removes one product immediately, with Undo', async () => {
    await render()
    click(document.querySelector('.stock-create-order-remove-item'))
    expect(dialog()).toBeNull()
    expect([...document.querySelectorAll('.stock-create-order-item strong')].map((el) => el.textContent)).toEqual(['Gin', 'Beer'])
  })
})
