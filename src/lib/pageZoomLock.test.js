/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { lockPageZoom } from './pageZoomLock.js'

function fakeWindow() {
  document.head.innerHTML = '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">'
  document.documentElement.removeAttribute('style')
  document.body.removeAttribute('style')
  const listeners = {}
  return {
    document,
    listeners,
    addEventListener: vi.fn((type, handler, options) => {
      listeners[type] = { handler, options }
    }),
  }
}

describe('lockPageZoom (Platon 2027-01-02: pinch zoomed the whole app)', () => {
  it('locks the viewport scale and keeps the other viewport parts', () => {
    const win = fakeWindow()
    expect(lockPageZoom(win)).toBe(true)
    const content = document.querySelector('meta[name="viewport"]').getAttribute('content')
    expect(content).toContain('width=device-width')
    expect(content).toContain('viewport-fit=cover')
    expect(content).toContain('maximum-scale=1.0')
    expect(content).toContain('user-scalable=no')
  })

  it('stops Safari gesture pinch with non-passive listeners', () => {
    const win = fakeWindow()
    lockPageZoom(win)
    for (const type of ['gesturestart', 'gesturechange']) {
      expect(win.listeners[type].options).toEqual({ passive: false })
      const event = { preventDefault: vi.fn() }
      win.listeners[type].handler(event)
      expect(event.preventDefault).toHaveBeenCalledTimes(1)
    }
  })

  it('keeps one-finger scrolling but takes pinch-zoom out of touch-action', () => {
    const win = fakeWindow()
    lockPageZoom(win)
    expect(document.documentElement.style.touchAction).toBe('pan-x pan-y')
    expect(document.body.style.touchAction).toBe('pan-x pan-y')
  })

  it('is idempotent for the same window', () => {
    const win = fakeWindow()
    expect(lockPageZoom(win)).toBe(true)
    expect(lockPageZoom(win)).toBe(false)
    expect(win.addEventListener).toHaveBeenCalledTimes(2)
  })

  it('main.jsx locks only the app, not public booking or legal pages', () => {
    const main = readFileSync(resolve(process.cwd(), 'src/main.jsx'), 'utf8')
    expect(main).toContain('if (!legalPath && !bookingPath) lockPageZoom()')
  })
})
