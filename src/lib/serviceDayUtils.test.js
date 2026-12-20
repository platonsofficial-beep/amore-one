import { describe, expect, it } from 'vitest'
import {
  mergeRowsById,
  resolveServiceDay,
  resolveTodayWeekStarts,
} from './serviceDayUtils'
import { selectServiceDayShifts } from './shiftActiveUtils'

// 2026-12-20 is a Sunday, 2026-12-21 a Monday. Weeks run Monday–Sunday,
// so Sunday belongs to the week starting 2026-12-14.
const sundayNightShift = {
  id: 'sun-night',
  employeeId: 'e1',
  date: '2026-12-20',
  startTime: '18:00',
  endTime: '03:00',
}
const mondayShift = {
  id: 'mon-day',
  employeeId: 'e2',
  date: '2026-12-21',
  startTime: '09:00',
  endTime: '17:00',
}

function weeksAt(calendarDayKey, hour, minute = 0) {
  const serviceDay = resolveServiceDay({
    now: new Date(`${calendarDayKey}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+02:00`),
    timeZone: 'Europe/Nicosia',
    nowMinutes: hour * 60 + minute,
  })
  return {
    serviceDay,
    weeks: resolveTodayWeekStarts({
      calendarDayKey: serviceDay.calendarDayKey,
      serviceDayKey: serviceDay.serviceDayKey,
    }),
  }
}

describe('resolveTodayWeekStarts (Monday-early Sunday night)', () => {
  it('Monday 02:00 loads the previous week too, so the Sunday shift is included', () => {
    const { serviceDay, weeks } = weeksAt('2026-12-21', 2)
    expect(serviceDay.serviceDayKey).toBe('2026-12-20')
    expect(weeks.needsServiceWeek).toBe(true)
    expect(weeks.serviceWeekStart).toBe('2026-12-14')
    expect(weeks.calendarWeekStart).toBe('2026-12-21')
    expect(weeks.weekStarts).toEqual(['2026-12-14', '2026-12-21'])

    // Both weeks merged: team today / not-clocked-in see Sunday night.
    const merged = mergeRowsById([sundayNightShift], [mondayShift])
    const selected = selectServiceDayShifts(merged, {
      serviceDayKey: serviceDay.serviceDayKey,
      todayKey: serviceDay.calendarDayKey,
      nowMinutes: 2 * 60,
    })
    expect(selected.map((shift) => shift.id)).toEqual(['sun-night'])
  })

  it('Monday 06:00 is a normal Monday: one week, Monday shifts', () => {
    const { serviceDay, weeks } = weeksAt('2026-12-21', 6)
    expect(serviceDay.serviceDayKey).toBe('2026-12-21')
    expect(weeks.needsServiceWeek).toBe(false)
    expect(weeks.weekStarts).toEqual(['2026-12-21'])

    const selected = selectServiceDayShifts([mondayShift], {
      serviceDayKey: serviceDay.serviceDayKey,
      todayKey: serviceDay.calendarDayKey,
      nowMinutes: 6 * 60,
    })
    expect(selected.map((shift) => shift.id)).toEqual(['mon-day'])
  })

  it('Sunday night itself stays in its own week', () => {
    const { serviceDay, weeks } = weeksAt('2026-12-20', 23, 30)
    expect(serviceDay.serviceDayKey).toBe('2026-12-20')
    expect(weeks.needsServiceWeek).toBe(false)
    expect(weeks.weekStarts).toEqual(['2026-12-14'])

    const selected = selectServiceDayShifts([sundayNightShift], {
      serviceDayKey: serviceDay.serviceDayKey,
      todayKey: serviceDay.calendarDayKey,
      nowMinutes: 23 * 60 + 30,
    })
    expect(selected.map((shift) => shift.id)).toEqual(['sun-night'])
  })

  it('early Sunday (Saturday service) needs no extra week', () => {
    const { serviceDay, weeks } = weeksAt('2026-12-20', 2)
    expect(serviceDay.serviceDayKey).toBe('2026-12-19')
    expect(weeks.needsServiceWeek).toBe(false)
    expect(weeks.weekStarts).toEqual(['2026-12-14'])
  })
})

describe('mergeRowsById', () => {
  it('dedupes by shift id only, never by name or date', () => {
    const sameNameSameDay = { ...sundayNightShift, id: 'sun-night-2' }
    const merged = mergeRowsById(
      [sundayNightShift, sameNameSameDay],
      [{ ...sundayNightShift }, mondayShift, { date: '2026-12-20' }],
    )
    expect(merged.map((shift) => shift.id ?? 'no-id')).toEqual([
      'sun-night',
      'sun-night-2',
      'mon-day',
      'no-id',
    ])
  })
})
