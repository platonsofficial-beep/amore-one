import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { formatPortraitStickyDay } from '../components/mobile/MobileManagerReservationsView.jsx'
import { setLocale } from '../i18n/i18n'

const css = readFileSync(new URL('../safeOverlay.css', import.meta.url), 'utf8')
const picker = readFileSync(new URL('../components/reservations/HostReservationStatusPicker.jsx', import.meta.url), 'utf8')

describe('portrait sticky day bar', () => {
  it('formats the day as "Mon 2 Nov"', () => {
    expect(formatPortraitStickyDay('2026-11-02')).toBe('Mon 2 Nov')
  })
  it('formats the day in Greek when the screen is Greek', () => {
    setLocale('el')
    expect(formatPortraitStickyDay('2026-11-15')).toBe('Κυρ 15 Νοε')
  })
  afterEach(() => setLocale('en'))
  it('pins below the title-line circles, moves up when they hide', () => {
    expect(css).toMatch(/\.manager-portrait-sticky-day\s*\{\s*display:\s*none/)
    expect(css).toContain('top: calc(var(--one-top-buttons-top, 0px) + 52px)')
    expect(css).toContain('body.one-top-chrome-hidden .manager-portrait-sticky-day')
  })
})

describe('status picker', () => {
  it('keeps the anchor pill below the panel', () => {
    expect(picker).toMatch(/zIndex:\s*PICKER_Z_INDEX - 1/)
  })
  it('fits the panel to the viewport and lets the list scroll', () => {
    expect(css).toMatch(/\.host-status-picker\.is-portal[^{]*\{[^}]*max-height:\s*calc\(var\(--vvh, 100dvh\) - 16px\)/)
  })
})
