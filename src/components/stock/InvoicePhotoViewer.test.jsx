/**
 * @vitest-environment jsdom
 */
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { InvoicePhotoViewer } from './InvoicePhotoViewer'

function render(node) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => root.render(node))
  return {
    container,
    unmount() {
      act(() => root.unmount())
      container.remove()
    },
  }
}

function touchEvent(type, touches, changedTouches = touches) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'touches', { value: touches })
  Object.defineProperty(event, 'changedTouches', { value: changedTouches })
  return event
}

const touch = (clientX, clientY) => ({ clientX, clientY })

afterEach(() => {
  document.body.innerHTML = ''
})

describe('InvoicePhotoViewer (pinch zooms the photo, not the page)', () => {
  it('pinch scales the photo around the fingers', () => {
    const view = render(createElement(InvoicePhotoViewer, { src: 'invoice.jpg', onClose: vi.fn() }))
    const stage = view.container.querySelector('[data-testid="invoice-photo-stage"]')
    const img = stage.querySelector('img')
    expect(img.style.transform).toContain('scale(1)')
    act(() => {
      stage.dispatchEvent(touchEvent('touchstart', [touch(100, 200), touch(200, 200)]))
      stage.dispatchEvent(touchEvent('touchmove', [touch(50, 200), touch(250, 200)]))
    })
    expect(img.style.transform).toContain('scale(2)')
    expect(view.container.textContent).toContain('200%')
    view.unmount()
  })

  it('zoom buttons and reset work without pinch', () => {
    const view = render(createElement(InvoicePhotoViewer, { src: 'invoice.jpg', onClose: vi.fn() }))
    const buttons = [...view.container.querySelectorAll('button')]
    const byText = (text) => buttons.find((button) => button.getAttribute('aria-label') === text)
    act(() => byText('Zoom in').click())
    expect(view.container.textContent).toContain('125%')
    act(() => byText('Zoom to 100%').click())
    expect(view.container.textContent).toContain('100%')
    expect(byText('Zoom out').disabled).toBe(true)
    view.unmount()
  })

  it('double-tap toggles zoom and Close closes; backdrop tap does not', () => {
    const onClose = vi.fn()
    const view = render(createElement(InvoicePhotoViewer, { src: 'invoice.jpg', onClose }))
    const stage = view.container.querySelector('[data-testid="invoice-photo-stage"]')
    act(() => {
      stage.dispatchEvent(touchEvent('touchstart', [touch(150, 300)]))
      stage.dispatchEvent(touchEvent('touchend', [], [touch(150, 300)]))
      stage.dispatchEvent(touchEvent('touchstart', [touch(150, 300)]))
      stage.dispatchEvent(touchEvent('touchend', [], [touch(150, 300)]))
    })
    expect(view.container.textContent).toContain('200%')
    act(() => view.container.querySelector('.stock-invoice-viewer').click())
    expect(onClose).not.toHaveBeenCalled()
    const close = [...view.container.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Close')
    act(() => close.click())
    expect(onClose).toHaveBeenCalledTimes(1)
    view.unmount()
  })

  it('stage owns the gesture so the browser cannot page-zoom it', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/components/stock/stockInvoice.css'), 'utf8')
    expect(css).toMatch(/\.stock-invoice-viewer-stage\s*\{[^}]*touch-action:\s*none/)
    expect(css).toMatch(/\.stock-invoice-viewer-stage\s*\{[^}]*overflow:\s*hidden/)
  })
})
