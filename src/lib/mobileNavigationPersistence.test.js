/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { normalizeMobileTab, resolveAvailabilityWeekStart } from './mobileNavigationPersistence'

describe('host mobile tab persistence', () => {
  it('maps the legacy host tab onto reservations and keeps staff tabs', () => {
    expect(normalizeMobileTab('host', { variant: 'host' })).toBe('reservations')
    expect(normalizeMobileTab('reservations', { variant: 'host' })).toBe('reservations')
    expect(normalizeMobileTab('schedule', { variant: 'host' })).toBe('schedule')
    expect(normalizeMobileTab('tasks', { variant: 'host' })).toBe('tasks')
    expect(normalizeMobileTab('stock', { variant: 'host' })).toBe('reservations')
    expect(normalizeMobileTab('home', { variant: 'staff' })).toBe('home')
    expect(normalizeMobileTab('availability', { variant: 'staff' })).toBe('availability')
    expect(normalizeMobileTab('chat', { variant: 'staff' })).toBe('chat')
    expect(normalizeMobileTab('chat', { variant: 'host' })).toBe('chat')
    expect(normalizeMobileTab('availability', { variant: 'host' })).toBe('availability')
    expect(normalizeMobileTab('reservations', { variant: 'staff' })).toBe('home')
  })
})

describe('resolveAvailabilityWeekStart', () => {
  // 2026-12-17 is a Thursday; current week starts Mon 2026-12-14.
  const currentWeekStart = '2026-12-14'

  it('defaults to next week when nothing is persisted', () => {
    expect(resolveAvailabilityWeekStart({ persistedWeekStart: '', currentWeekStart }))
      .toBe('2026-12-21')
  })

  it('ignores a stale persisted week in the past', () => {
    expect(resolveAvailabilityWeekStart({ persistedWeekStart: '2026-11-02', currentWeekStart }))
      .toBe('2026-12-21')
  })

  it('honours the current or a future persisted week', () => {
    expect(resolveAvailabilityWeekStart({ persistedWeekStart: '2026-12-14', currentWeekStart }))
      .toBe('2026-12-14')
    expect(resolveAvailabilityWeekStart({ persistedWeekStart: '2026-12-28', currentWeekStart }))
      .toBe('2026-12-28')
  })

  it('normalizes a persisted mid-week date to its Monday', () => {
    expect(resolveAvailabilityWeekStart({ persistedWeekStart: '2026-12-24', currentWeekStart }))
      .toBe('2026-12-21')
  })
})
