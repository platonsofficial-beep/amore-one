/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  TOP_CHROME_HIDDEN_CLASS,
  installTopChromeScrollVisibility,
  nextTopChromeHidden,
} from './topChromeScroll'

describe('top chrome scroll visibility', () => {
  it('hides scrolling down, shows scrolling up and at the top', () => {
    expect(nextTopChromeHidden({ hidden: false, lastY: 100, y: 160 })).toBe(true)
    expect(nextTopChromeHidden({ hidden: true, lastY: 160, y: 120 })).toBe(false)
    expect(nextTopChromeHidden({ hidden: true, lastY: 120, y: 10 })).toBe(false)
    // Small jitter and the first pixels under the title change nothing.
    expect(nextTopChromeHidden({ hidden: false, lastY: 100, y: 103 })).toBe(false)
    expect(nextTopChromeHidden({ hidden: false, lastY: 20, y: 60 })).toBe(false)
  })

  afterEach(() => {
    document.body.innerHTML = ''
    document.body.classList.remove(TOP_CHROME_HIDDEN_CLASS)
  })

  it('toggles the body class from a main scroller, ignores sheets', () => {
    document.body.innerHTML = `
      <div class="mobile-app-content"></div>
      <div role="dialog"><div class="sheet-scroll"></div></div>`
    const scroller = document.querySelector('.mobile-app-content')
    const sheet = document.querySelector('.sheet-scroll')
    Object.defineProperty(sheet, 'clientHeight', { value: 600 })
    Object.defineProperty(sheet, 'scrollHeight', { value: 2000 })
    const uninstall = installTopChromeScrollVisibility(window)
    const scrollTo = (element, y) => {
      element.scrollTop = y
      element.dispatchEvent(new window.Event('scroll'))
    }

    scrollTo(scroller, 0)
    scrollTo(scroller, 200)
    expect(document.body.classList.contains(TOP_CHROME_HIDDEN_CLASS)).toBe(true)

    // Scrolling inside a sheet must not bring the circles back.
    scrollTo(sheet, 0)
    scrollTo(sheet, 300)
    scrollTo(sheet, 100)
    expect(document.body.classList.contains(TOP_CHROME_HIDDEN_CLASS)).toBe(true)

    scrollTo(scroller, 150)
    expect(document.body.classList.contains(TOP_CHROME_HIDDEN_CLASS)).toBe(false)

    scrollTo(scroller, 400)
    expect(document.body.classList.contains(TOP_CHROME_HIDDEN_CLASS)).toBe(true)
    scrollTo(scroller, 0)
    expect(document.body.classList.contains(TOP_CHROME_HIDDEN_CLASS)).toBe(false)
    uninstall()
  })
})
