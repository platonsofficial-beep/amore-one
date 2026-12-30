/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { MobileManagerApp } from './MobileManagerApp'

function renderStock(props = {}) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => {
    root.render(createElement(MobileManagerApp, {
      activeTab: 'more',
      onTabChange: vi.fn(),
      homeProps: {},
      stockProps: { stockItems: [] },
      managerTasksProps: {},
      menuProps: { screen: 'main' },
      bottomTabs: [{ id: 'today', label: 'Today', icon: 'x' }],
      portraitScreen: 'stock',
      takeProps: { workspaceId: 'ws-1', stockItems: [] },
      ...props,
    }))
  })
  return { container, unmount: () => { act(() => root.unmount()); container.remove() } }
}

describe('MobileManagerApp portrait stock switch', () => {
  it('new stock content replaces the old portrait stock and take entry', () => {
    const { container, unmount } = renderStock({
      newStockContent: createElement('div', { 'data-testid': 'new-stock' }, 'New stock screens'),
    })
    expect(container.querySelector('[data-testid="new-stock"]')).toBeTruthy()
    expect(container.textContent).not.toContain('Take from storage')
    unmount()
  })

  it('without new stock content the old portrait stock still shows', () => {
    const { container, unmount } = renderStock()
    expect(container.textContent).toContain('Take from storage')
    unmount()
  })

  it('Stock title comes before the Take entry, search after both', () => {
    const { container, unmount } = renderStock()
    const title = container.querySelector('.mobile-manager-stock-command-title')
    const take = container.querySelector('.manager-portrait-take-entry')
    const search = container.querySelector('.mobile-manager-stock-search')
    expect(title).toBeTruthy()
    expect(take).toBeTruthy()
    expect(search).toBeTruthy()
    // Document order: title, then Take, then search (Platon 2026-12-30).
    expect(title.compareDocumentPosition(take) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(take.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    unmount()
  })
})
