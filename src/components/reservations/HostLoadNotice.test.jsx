/**
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { setLocale } from '../../i18n/i18n'
import { HostLoadNotice } from './HostLoadNotice'

describe('host load notice banner language', () => {
  let container
  let root

  afterEach(() => {
    act(() => root?.unmount())
    container?.remove()
    setLocale('en')
  })

  function render(message) {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => {
      root.render(createElement(HostLoadNotice, { message, onRetry: () => {} }))
    })
  }

  it('shows the failure copy in Greek with the Greek retry button', () => {
    setLocale('el')
    render("Couldn't load")
    expect(container.textContent).toContain('Δεν φορτώθηκε')
    expect(container.textContent).toContain('Ξανά')
    expect(container.textContent).not.toContain("Couldn't load")
  })

  it('keeps the failure copy in English in English', () => {
    setLocale('en')
    render("Couldn't load")
    expect(container.textContent).toContain("Couldn't load")
    expect(container.textContent).toContain('Retry')
  })

  it('localizes a raw technical error instead of leaking it', () => {
    setLocale('el')
    render('TypeError: Failed to fetch')
    expect(container.textContent).toContain('Δεν φορτώθηκε')
    expect(container.textContent).not.toContain('Failed to fetch')
  })
})

describe('day summary line wrap', () => {
  it('never ellipsis-truncates the summary sentence', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/App.css'), 'utf8')
    const rule = css.match(
      /\.manager-portrait-reservations \.manager-portrait-day-summary\s*\{([^}]*)\}/,
    )
    expect(rule).not.toBeNull()
    expect(rule[1]).toContain('white-space: normal;')
    expect(rule[1]).not.toContain('white-space: nowrap;')
    expect(rule[1]).not.toContain('text-overflow: ellipsis;')
  })
})
