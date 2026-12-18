import { describe, expect, it } from 'vitest'
import { translate } from '../i18n/i18n'
import {
  collectPublishBlockingShifts,
  collectUnassignedShifts,
  describeBlockingShift,
  formatPublishBlockingMessage,
  isUnassignedShift,
} from './scheduleUnassigned'

const base = { role: 'Server', area: 'Floor', startTime: '18:00', endTime: '02:00', status: 'Scheduled' }

describe('unassigned shifts', () => {
  it('detects missing employee in both shapes', () => {
    expect(isUnassignedShift({ employeeId: null })).toBe(true)
    expect(isUnassignedShift({ employee_id: '' })).toBe(true)
    expect(isUnassignedShift({ employeeId: 'e1' })).toBe(false)
  })

  it('collects and sorts by day then start time', () => {
    const shifts = [
      { ...base, id: 'b', employeeId: null, date: '2026-12-22', startTime: '10:00' },
      { ...base, id: 'a', employeeId: null, date: '2026-12-21', startTime: '18:00' },
      { ...base, id: 'c', employeeId: 'e1', date: '2026-12-21' },
    ]
    expect(collectUnassignedShifts(shifts).map((shift) => shift.id)).toEqual(['a', 'b'])
  })
})

describe('publish blocking shifts', () => {
  it('names unassigned, invalid-time and unknown-template shifts', () => {
    const shifts = [
      { ...base, id: 'ok', employeeId: 'e1', date: '2026-12-21', shiftTemplateId: null },
      { ...base, id: 'u', employeeId: null, date: '2026-12-21' },
      { ...base, id: 't', employeeId: 'e1', date: '2026-12-22', startTime: '10:00', endTime: '10:00' },
    ]
    const blocking = collectPublishBlockingShifts(shifts)
    expect(blocking.map((entry) => [entry.shift.id, entry.reason])).toEqual([
      ['u', 'unassigned'],
      ['t', 'invalid-time'],
    ])
  })

  it('message names day and time of each offending shift', () => {
    const blocking = collectPublishBlockingShifts([
      { ...base, id: 'u', employeeId: null, date: '2026-12-21' },
    ])
    const message = formatPublishBlockingMessage(blocking)
    expect(message).toContain('18:00–02:00')
    expect(message).toContain('no employee assigned')
    expect(describeBlockingShift(blocking[0])).toMatch(/21/)
  })

  it('caps the named list and counts the rest', () => {
    const shifts = Array.from({ length: 11 }, (_, index) => ({
      ...base, id: `u${index}`, employeeId: null, date: '2026-12-21',
    }))
    const message = formatPublishBlockingMessage(collectPublishBlockingShifts(shifts))
    expect(message).toContain('and 3 more')
  })

  it('Greek catalog carries the publish message', () => {
    const greek = translate(
      'Cannot publish yet: {{count}} shift(s) need attention first: {{list}}. Assign an employee or delete each one, then publish again.',
      { count: 1, list: 'Δευ 21 Δεκ, 18:00–02:00' },
      'el',
    )
    expect(greek).toContain('Δεν μπορεί να δημοσιευτεί')
    expect(translate('no employee assigned', undefined, 'el')).toBe('χωρίς ανάθεση υπαλλήλου')
  })
})
