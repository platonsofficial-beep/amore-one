import { describe, expect, it } from 'vitest'
import { isTaskPastDueDateTime } from './taskDueDisplay'

const todayKey = '2026-12-18'
const at = (hours, minutes = 0) => new Date(2026, 11, 18, hours, minutes)

describe('isTaskPastDueDateTime (Package F display rule)', () => {
  it('is not overdue before the due time today', () => {
    const task = { dueDate: todayKey, dueTime: '18:00' }
    expect(isTaskPastDueDateTime(task, { todayKey, now: at(15) })).toBe(false)
    expect(isTaskPastDueDateTime(task, { todayKey, now: at(18) })).toBe(false)
  })

  it('becomes overdue after the due time today', () => {
    const task = { dueDate: todayKey, dueTime: '18:00' }
    expect(isTaskPastDueDateTime(task, { todayKey, now: at(18, 1) })).toBe(true)
    expect(isTaskPastDueDateTime(task, { todayKey, now: at(23, 30) })).toBe(true)
  })

  it('keeps past dates overdue and future dates not overdue', () => {
    expect(isTaskPastDueDateTime({ dueDate: '2026-12-17', dueTime: '23:00' }, { todayKey, now: at(1) })).toBe(true)
    expect(isTaskPastDueDateTime({ dueDate: '2026-12-19', dueTime: '01:00' }, { todayKey, now: at(23) })).toBe(false)
  })

  it('without a due time, today is not overdue yet', () => {
    expect(isTaskPastDueDateTime({ dueDate: todayKey }, { todayKey, now: at(23, 59) })).toBe(false)
    expect(isTaskPastDueDateTime({ due_date: '2026-12-17' }, { todayKey, now: at(9) })).toBe(true)
  })

  it('handles missing dates', () => {
    expect(isTaskPastDueDateTime({}, { todayKey, now: at(9) })).toBe(false)
    expect(isTaskPastDueDateTime({ dueDate: todayKey, dueTime: '09:00' }, { now: at(10) })).toBe(false)
  })
})
