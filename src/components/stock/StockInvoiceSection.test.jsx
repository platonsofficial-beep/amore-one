/**
 * @vitest-environment jsdom
 */
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StockInvoiceSection } from './StockInvoiceSection'

vi.mock('../../services/stockInvoiceService', () => ({
  loadOrderInvoice: vi.fn(async () => null),
  saveOrderInvoice: vi.fn(async () => null),
  scanInvoiceFile: vi.fn(async () => ({ scanned: false, reason: 'no_provider', fields: null })),
}))

function render(node) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => {
    root.render(node)
  })
  return {
    container,
    unmount() {
      act(() => root.unmount())
      container.remove()
    },
  }
}

const order = {
  id: 'order-1',
  status: 'sent',
  supplier: 'Harbour Wines',
  workspaceId: 'ws-1',
  items: [{ itemName: 'Cola', quantity: 12, costPrice: 1.2 }],
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.unstubAllEnvs()
  window.history.pushState({}, '', '/')
})

describe('StockInvoiceSection', () => {
  it('shows nothing when the person cannot manage stock', () => {
    const view = render(createElement(StockInvoiceSection, { order, canManage: false }))
    expect(view.container.querySelector('[data-testid="stock-invoice-section"]')).toBeNull()
    view.unmount()
  })

  it('one Add invoice button opens the photo/file choices, with no Choose file button', () => {
    const view = render(createElement(StockInvoiceSection, { order, canManage: true }))
    const file = view.container.querySelector('[data-testid="stock-invoice-file"]')
    // No capture attribute: the phone offers photo library, camera and files.
    expect(file.hasAttribute('capture')).toBe(false)
    expect(file.getAttribute('accept')).toBe('image/*,application/pdf')
    expect(file.hasAttribute('multiple')).toBe(true)
    expect(view.container.querySelectorAll('input[type="file"]')).toHaveLength(1)
    expect(view.container.textContent).not.toContain('Choose file')
    const buttons = [...view.container.querySelectorAll('.stock-invoice-actions button')]
    expect(buttons.map((button) => button.textContent)).toEqual(['Add invoice'])
    const clicked = vi.fn()
    file.addEventListener('click', clicked)
    act(() => buttons[0].click())
    expect(clicked).toHaveBeenCalledTimes(1)
    view.unmount()
  })

  it('shows extracted fields and the order difference for a preview review', () => {
    const view = render(createElement(StockInvoiceSection, { order, canManage: true, previewMode: 'review' }))
    const invoiceNumber = [...document.querySelectorAll('label')]
      .find((label) => label.textContent.startsWith('Invoice number'))
      ?.querySelector('input')
    expect(invoiceNumber?.value).toBe('HW-2041')
    expect(document.body.textContent).toContain('Quantity differs')
    expect(document.querySelector('.is-different')).toBeTruthy()
    view.unmount()
  })
  it('shows no Subtotal, VAT or Total boxes on a saved invoice or in review', () => {
    const saved = render(createElement(StockInvoiceSection, {
      order: { ...order, hasInvoice: true },
      canManage: true,
      previewMode: 'saved',
    }))
    expect(saved.container.querySelector('.stock-invoice-totals')).toBeNull()
    expect(saved.container.textContent).not.toContain('Subtotal')
    expect(saved.container.textContent).not.toContain('VAT')
    saved.unmount()
    const review = render(createElement(StockInvoiceSection, { order, canManage: true, previewMode: 'review' }))
    const labels = [...document.querySelectorAll('label')].map((label) => label.textContent)
    expect(labels.some((label) => /^(Subtotal|VAT|Total)/.test(label))).toBe(false)
    review.unmount()
  })

  it('review invoice photo opens the pinch viewer, not a plain image', () => {
    const view = render(createElement(StockInvoiceSection, { order, canManage: true, previewMode: 'review' }))
    const thumb = document.querySelector('.stock-invoice-review-thumbs .stock-invoice-thumb')
    expect(thumb).toBeTruthy()
    act(() => thumb.click())
    const stage = document.querySelector('[data-testid="invoice-photo-stage"]')
    expect(stage).toBeTruthy()
    expect(document.querySelector('[aria-label="Zoom in"]')).toBeTruthy()
    view.unmount()
  })
})
