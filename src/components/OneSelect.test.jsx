/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { OneSelect } from './OneSelect'
import { parseOneSelectOptions } from '../lib/oneSelectOptions'

function render(ui) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  act(() => {
    root.render(ui)
  })
  return {
    container: document.body,
    cleanup: () => {
      act(() => root.unmount())
      host.remove()
    },
  }
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('OneSelect', () => {
  it('shows the selected label on a button, not a native select', () => {
    const { container, cleanup } = render(createElement(
      OneSelect,
      { value: 'main', 'aria-label': 'Destination storage', onChange: vi.fn() },
      createElement('option', { value: '' }, 'Select storage'),
      createElement('option', { value: 'main' }, 'Main Storage · Supply'),
      createElement('option', { value: 'bar' }, 'Bar'),
    ))
    const trigger = container.querySelector('button[aria-label="Destination storage"]')
    expect(trigger?.textContent).toContain('Main Storage · Supply')
    // The only <select> in the DOM is the hidden form backing field.
    const selects = container.querySelectorAll('select')
    expect(selects).toHaveLength(1)
    expect(selects[0].className).toContain('one-select-backing')
    expect(selects[0].tabIndex).toBe(-1)
    cleanup()
  })

  it('opens the ONE list and reports the chosen value like a select', () => {
    const onChange = vi.fn()
    function Harness() {
      const [value, setValue] = useState('main')
      return createElement(
        OneSelect,
        {
          value,
          'aria-label': 'Destination storage',
          onChange: (event) => {
            onChange(event.target.value)
            setValue(event.target.value)
          },
        },
        createElement('option', { value: 'main' }, 'Main Storage · Supply'),
        createElement('option', { value: 'bar' }, 'Bar'),
      )
    }
    const { container, cleanup } = render(createElement(Harness))
    const trigger = container.querySelector('button[aria-label="Destination storage"]')
    act(() => trigger.click())
    const menu = container.querySelector('.one-select-menu')
    expect(menu).not.toBeNull()
    const bar = menu.querySelector('[data-one-select-option="bar"]')
    act(() => bar.click())
    expect(onChange).toHaveBeenCalledWith('bar')
    expect(container.querySelector('.one-select-menu')).toBeNull()
    expect(trigger.textContent).toContain('Bar')
    cleanup()
  })

  it('parses optgroups and disabled options', () => {
    const groups = parseOneSelectOptions([
      createElement(
        'optgroup',
        { key: 'g', label: 'Custom departments' },
        createElement('option', { value: 'a' }, 'Alpha'),
        createElement('option', { value: 'b', disabled: true }, 'Beta'),
      ),
      createElement('option', { key: 'c', value: 'c' }, 'Gamma'),
    ])
    expect(groups).toEqual([
      {
        label: 'Custom departments',
        options: [
          { value: 'a', label: 'Alpha', disabled: false },
          { value: 'b', label: 'Beta', disabled: true },
        ],
      },
      { label: null, options: [{ value: 'c', label: 'Gamma', disabled: false }] },
    ])
  })

  it('is the only native select left in the app source', () => {
    // Every screen uses the ONE picker; the single <select> in OneSelect.jsx
    // is its hidden form backing field (Platon 2026-12-30).
    const offenders = []
    const walk = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) walk(path)
        else if (entry.name.endsWith('.jsx') && !entry.name.includes('.test.')) {
          if (path.endsWith('components/OneSelect.jsx')) continue
          if (/<select[\s>]/.test(readFileSync(path, 'utf8'))) offenders.push(path)
        }
      }
    }
    walk(resolve(process.cwd(), 'src'))
    expect(offenders).toEqual([])
  })

  it('adds a search field only for long lists', () => {
    const many = Array.from({ length: 30 }, (_, i) => createElement(
      'option',
      { key: i, value: `p${i}` },
      `Product number ${i}`,
    ))
    const { container, cleanup } = render(createElement(
      OneSelect,
      { value: 'p0', 'aria-label': 'Product', onChange: vi.fn() },
      many,
    ))
    act(() => container.querySelector('button[aria-label="Product"]').click())
    expect(container.querySelector('.one-select-search input')).not.toBeNull()
    cleanup()
  })
})
