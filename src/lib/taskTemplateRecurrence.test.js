import { describe, expect, it } from 'vitest'
import { nextRepeatDueDate, selectTemplatesDueForDate } from './taskTemplateRecurrence'

const TODAY = '2026-10-26'

describe('selectTemplatesDueForDate', () => {
  it('regenerates a daily template when the last task is from an earlier day', () => {
    const due = selectTemplatesDueForDate([
      { id: 'bar', title: 'bar opening', department: 'bar', recurrence: 'daily', isActive: true },
    ], [
      { title: 'bar opening', department: 'bar', dueDate: '2026-07-06', status: 'completed' },
    ], TODAY)

    expect(due.map((template) => template.id)).toEqual(['bar'])
  })

  it('skips a daily template that already has a task today', () => {
    const due = selectTemplatesDueForDate([
      { id: 'bar', title: 'bar opening', department: 'bar', recurrence: 'daily' },
    ], [
      { title: 'bar opening', department: 'bar', dueDate: TODAY },
    ], TODAY)

    expect(due).toEqual([])
  })

  it('does not recreate a weekly template that already ran this week', () => {
    const due = selectTemplatesDueForDate([
      { id: 'week', title: 'deep clean', department: 'service', recurrence: 'weekly' },
    ], [
      { title: 'deep clean', department: 'service', dueDate: '2026-10-27' },
    ], TODAY)

    expect(due).toEqual([])
  })

  it('regenerates a weekly template from a previous week without backfilling missed days', () => {
    const due = selectTemplatesDueForDate([
      { id: 'week', title: 'deep clean', department: 'service', recurrence: 'weekly' },
    ], [
      { title: 'deep clean', department: 'service', dueDate: '2026-10-20' },
    ], TODAY)

    expect(due.map((template) => template.id)).toEqual(['week'])
  })

  it('skips inactive templates', () => {
    const due = selectTemplatesDueForDate([
      { id: 'off', title: 'bar opening', department: 'bar', recurrence: 'daily', isActive: false },
    ], [], TODAY)

    expect(due).toEqual([])
  })

  it('dedupes by template and date even after the template is renamed', () => {
    const due = selectTemplatesDueForDate([
      { id: 7, title: 'new name', department: 'bar', recurrence: 'daily' },
    ], [
      { title: 'old name', department: 'bar', dueDate: TODAY, templateId: 7 },
    ], TODAY)
    expect(due).toEqual([])
  })

  it('does not resurrect a task deleted for today', () => {
    const due = selectTemplatesDueForDate([
      { id: 7, title: 'bar opening', department: 'bar', recurrence: 'daily' },
    ], [], TODAY, [{ templateId: 7, dueDate: TODAY }])
    expect(due).toEqual([])
  })

  it('weekly tombstone covers the whole week', () => {
    const due = selectTemplatesDueForDate([
      { id: 8, title: 'deep clean', department: 'service', recurrence: 'weekly' },
    ], [], '2026-10-28', [{ templateId: 8, dueDate: '2026-10-26' }])
    expect(due).toEqual([])
  })
})

describe('nextRepeatDueDate', () => {
  it('advances daily, weekly and monthly', () => {
    expect(nextRepeatDueDate('daily', '2026-12-31')).toBe('2027-01-01')
    expect(nextRepeatDueDate('weekly', '2026-12-24')).toBe('2026-12-31')
    expect(nextRepeatDueDate('monthly', '2026-01-31')).toBe('2026-02-28')
    expect(nextRepeatDueDate('monthly', '2026-12-15')).toBe('2027-01-15')
  })

  it('returns empty for non-repeating tasks', () => {
    expect(nextRepeatDueDate('', '2026-12-24')).toBe('')
    expect(nextRepeatDueDate('daily', '')).toBe('')
  })
})
