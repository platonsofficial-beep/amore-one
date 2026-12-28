import { describe, expect, it } from 'vitest'
import { datedArrivalSlots, normalizeDayHours, seatingScheduleForDate } from './seatingDayHours'

// 2026-12-28 is a Monday (day 1); 2026-12-27 is a Sunday (day 0).
const overnight = {
  startTime: '19:00',
  durationMinutes: 360,
  daysOfWeek: [0, 1],
  dayHours: {
    0: { open: true, start: '19:00', end: '01:00', lastArrival: '00:30' },
    1: { open: true, start: '19:00', end: '01:00', lastArrival: '' },
  },
}

describe('seatingDayHours overnight duration', () => {
  it('keeps an overnight end as entered instead of truncating to 15 minutes', () => {
    const hours = normalizeDayHours(overnight.dayHours, overnight)
    expect(hours[1].end).toBe('01:00')
  })

  it('reports the full 360-minute duration past midnight', () => {
    const schedule = seatingScheduleForDate(overnight, '2026-12-28')
    expect(schedule.start).toBe(19 * 60)
    expect(schedule.end).toBe(25 * 60)
    expect(schedule.end - schedule.start).toBe(360)
    expect(schedule.endTime).toBe('01:00')
    // Blank last arrival = 30 minutes before the (overnight) end.
    expect(schedule.lastArrivalTime).toBe('00:30')
  })

  it('keeps an overnight last arrival after midnight', () => {
    const schedule = seatingScheduleForDate(overnight, '2026-12-27')
    expect(schedule.last).toBe(24 * 60 + 30)
    expect(schedule.lastArrivalTime).toBe('00:30')
  })

  it('arrival slots run past midnight and wrap the clock', () => {
    const slots = datedArrivalSlots(overnight, '2026-12-28')
    expect(slots[0]).toBe('19:00')
    expect(slots).toContain('23:45')
    expect(slots).toContain('00:00')
    expect(slots[slots.length - 1]).toBe('00:30')
  })

  it('same-day hours are unchanged', () => {
    const lunch = {
      startTime: '12:00',
      durationMinutes: 180,
      daysOfWeek: [1],
      dayHours: { 1: { open: true, start: '12:00', end: '15:00', lastArrival: '' } },
    }
    const schedule = seatingScheduleForDate(lunch, '2026-12-28')
    expect(schedule.end - schedule.start).toBe(180)
    expect(schedule.lastArrivalTime).toBe('14:30')
  })
})
