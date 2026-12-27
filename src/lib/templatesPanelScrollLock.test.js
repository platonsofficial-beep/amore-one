/**
 * @vitest-environment jsdom
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { installTemplatesPanelScrollLock, TEMPLATES_PANEL_OPEN_CLASS } from './templatesPanelScrollLock.js'

describe('templates panel scroll lock', () => {
  it('blocks touchmove/wheel outside the panel, allows inside, cleans up', () => {
    document.body.innerHTML = '<div id="bg"></div><aside id="panel"><div id="card"></div></aside>'
    const panel = document.getElementById('panel')
    const off = installTemplatesPanelScrollLock(panel)
    expect(document.body.classList.contains(TEMPLATES_PANEL_OPEN_CLASS)).toBe(true)

    const outside = new Event('touchmove', { bubbles: true, cancelable: true })
    document.getElementById('bg').dispatchEvent(outside)
    expect(outside.defaultPrevented).toBe(true)

    const inside = new Event('touchmove', { bubbles: true, cancelable: true })
    document.getElementById('card').dispatchEvent(inside)
    expect(inside.defaultPrevented).toBe(false)

    const wheel = new Event('wheel', { bubbles: true, cancelable: true })
    document.getElementById('bg').dispatchEvent(wheel)
    expect(wheel.defaultPrevented).toBe(true)

    off()
    expect(document.body.classList.contains(TEMPLATES_PANEL_OPEN_CLASS)).toBe(false)
    const after = new Event('touchmove', { bubbles: true, cancelable: true })
    document.getElementById('bg').dispatchEvent(after)
    expect(after.defaultPrevented).toBe(false)
  })

  it('panel itself is the scroller with pan-y children', () => {
    const css = readFileSync('src/App.css', 'utf8')
    const block = css.slice(css.indexOf('templates overlay owns its scroll'))
    expect(block).toContain('align-self: stretch;')
    expect(block).toContain('overflow-x: hidden;\n  overflow-y: auto;')
    expect(block).toContain('touch-action: pan-y;')
    expect(block).toContain('.schedule-templates-panel.is-overlay-open * {\n  touch-action: pan-y;')
    expect(block).toContain('body.one-templates-panel-open .mobile-expanded-scroll')
  })
})
