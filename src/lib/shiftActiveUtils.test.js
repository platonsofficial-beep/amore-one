import { describe, expect, it } from 'vitest'
import {
  classifyShiftNow,
  getPreviousDateKey,
  isShiftActiveNow,
  selectServiceDayShifts,
} from './shiftActiveUtils'
import { resolveServiceDay } from './serviceDayUtils'

const at = (todayKey, hour, minute = 0) => ({ todayKey, nowMinutes: hour * 60 + minute })

describe('classifyShiftNow', () => {
  it('does not show tonight\'s night shift as active at 02:04 in the morning', () => {
    const tonight = { dateKey: '2026-12-19', startMinutes: 18 * 60, endMinutes: 3 * 60 }
    expect(classifyShiftNow(tonight, at('2026-12-19', 2, 4))).toBe('upcoming')
  })

  it('keeps yesterday\'s night shift active after midnight until it ends', () => {
    const fridayNight = { dateKey: '2026-12-18', startMinutes: 18 * 60, endMinutes: 3 * 60 }
    expect(classifyShiftNow(fridayNight, at('2026-12-19', 2, 4))).toBe('active')
    expect(classifyShiftNow(fridayNight, at('2026-12-19', 3, 0))).toBe('finished')
    expect(classifyShiftNow(fridayNight, at('2026-12-18', 23, 30))).toBe('active')
    expect(classifyShiftNow(fridayNight, at('2026-12-18', 17, 0))).toBe('upcoming')
  })

  it('handles normal same-day shifts', () => {
    const day = { dateKey: '2026-12-18', startMinutes: 9 * 60, endMinutes: 17 * 60 }
    expect(classifyShiftNow(day, at('2026-12-18', 8))).toBe('upcoming')
    expect(classifyShiftNow(day, at('2026-12-18', 12))).toBe('active')
    expect(classifyShiftNow(day, at('2026-12-18', 17))).toBe('finished')
  })

  it('handles a midnight end and invalid times', () => {
    const tillMidnight = { dateKey: '2026-12-18', startMinutes: 18 * 60, endMinutes: 0 }
    expect(classifyShiftNow(tillMidnight, at('2026-12-18', 23))).toBe('active')
    expect(classifyShiftNow(tillMidnight, at('2026-12-19', 0, 30))).toBe('finished')
    expect(classifyShiftNow({ dateKey: '2026-12-18', startMinutes: 600, endMinutes: 600 }, at('2026-12-18', 10))).toBe('other-day')
    expect(classifyShiftNow({ dateKey: '2026-12-18', startMinutes: null, endMinutes: 600 }, at('2026-12-18', 10))).toBe('other-day')
  })

  it('reads shift objects in camelCase and snake_case', () => {
    expect(isShiftActiveNow(
      { date: '2026-12-18', startTime: '18:00', endTime: '03:00' },
      at('2026-12-19', 1),
    )).toBe(true)
    expect(isShiftActiveNow(
      { shift_date: '2026-12-19', start_time: '18:00', end_time: '03:00' },
      at('2026-12-19', 1),
    )).toBe(false)
  })
})

describe('selectServiceDayShifts', () => {
  it('includes the service day plus still-running carryover only', () => {
    const shifts = [
      { id: 'fri-night', date: '2026-12-18', startTime: '18:00', endTime: '03:00' },
      { id: 'fri-day', date: '2026-12-18', startTime: '09:00', endTime: '17:00' },
      { id: 'sat-night', date: '2026-12-19', startTime: '18:00', endTime: '03:00' },
    ]
    const selected = selectServiceDayShifts(shifts, {
      serviceDayKey: '2026-12-18',
      todayKey: '2026-12-19',
      nowMinutes: 2 * 60 + 4,
    })
    expect(selected.map((shift) => shift.id)).toEqual(['fri-night', 'fri-day'])
  })
})

describe('getPreviousDateKey', () => {
  it('crosses month and year boundaries', () => {
    expect(getPreviousDateKey('2026-01-01')).toBe('2025-12-31')
    expect(getPreviousDateKey('2026-03-01')).toBe('2026-02-28')
  })
})

describe('resolveServiceDay', () => {
  it('keeps Friday night as the service day at Saturday 02:04', () => {
    const result = resolveServiceDay({
      now: new Date('2026-12-19T02:04:00+02:00'),
      timeZone: 'Europe/Nicosia',
      nowMinutes: 2 * 60 + 4,
    })
    expect(result.calendarDayKey).toBe('2026-12-19')
    expect(result.serviceDayKey).toBe('2026-12-18')
    expect(result.isNightService).toBe(true)
    expect(result.phase).toBe('closing')
  })

  it('uses the calendar day after the 05:00 cutoff', () => {
    const result = resolveServiceDay({
      now: new Date('2026-12-19T11:00:00+02:00'),
      timeZone: 'Europe/Nicosia',
      nowMinutes: 11 * 60,
    })
    expect(result.serviceDayKey).toBe('2026-12-19')
    expect(result.isNightService).toBe(false)
    expect(result.phase).toBe('prep')
  })
})
