import { afterEach, describe, expect, it } from 'vitest'
import { setLocale } from '../i18n/i18n'
import {
  buildMobileEmployeeShiftSummary,
  calculateMobileOperationsTaskOverview,
  getMobileOperationsStaffOwnershipLabel,
  getMobileOperationsTaskStatusLabel,
  getMobileStaffTaskTabEmptyState,
  groupMobileStaffPendingTasks,
  partitionMobileOperationsTasks,
} from './mobileStaffUtils'

const TODAY = '2026-07-08'
const EMPLOYEE_ID = 'emp-1'

function task(overrides = {}) {
  return {
    id: 't1',
    title: 'Task',
    status: 'pending',
    priority: 'normal',
    dueDate: TODAY,
    dueTime: '10:00',
    ...overrides,
  }
}

describe('mobileStaffUtils task workflow', () => {
  it('labels ownership for staff tasks', () => {
    expect(getMobileOperationsStaffOwnershipLabel(task(), EMPLOYEE_ID)).toBe('Team task')
    expect(getMobileOperationsStaffOwnershipLabel(
      task({ assignedTo: EMPLOYEE_ID }),
      EMPLOYEE_ID,
    )).toBe('Assigned to you')
  })

  it('labels overdue and completed status', () => {
    // Package F: overdue only after the due date+time (task due 10:00 today).
    const beforeDue = new Date(2026, 6, 8, 9, 0)
    const afterDue = new Date(2026, 6, 8, 10, 1)
    expect(getMobileOperationsTaskStatusLabel(task({ dueDate: '2026-07-07' }), TODAY, beforeDue)).toBe('Overdue')
    expect(getMobileOperationsTaskStatusLabel(task({ status: 'completed' }), TODAY, afterDue)).toBe('Completed')
    expect(getMobileOperationsTaskStatusLabel(task(), TODAY, beforeDue)).toBe('Pending')
    expect(getMobileOperationsTaskStatusLabel(task(), TODAY, afterDue)).toBe('Overdue')
  })

  it('groups pending tasks into overdue and due today', () => {
    const groups = groupMobileStaffPendingTasks([
      task({ id: 'overdue', dueDate: '2026-07-07' }),
      task({ id: 'today', dueDate: TODAY }),
    ], TODAY, new Date(2026, 6, 8, 9, 0))

    expect(groups.overdue.map((item) => item.id)).toEqual(['overdue'])
    expect(groups.dueToday.map((item) => item.id)).toEqual(['today'])
  })

  it('partitions and prioritizes pending operations tasks', () => {
    const groups = partitionMobileOperationsTasks([
      task({ id: 'future', dueDate: '2026-07-10', priority: 'low' }),
      task({ id: 'overdue', dueDate: '2026-07-07', priority: 'urgent' }),
      task({ id: 'today', dueDate: TODAY, priority: 'high' }),
      task({ id: 'done', status: 'completed', dueDate: TODAY }),
    ], TODAY)

    expect(groups.upcoming.map((item) => item.id)).toEqual(['future'])
    expect(groups.pending.map((item) => item.id)).toEqual(['overdue', 'today'])
    expect(groups.completed.map((item) => item.id)).toEqual(['done'])
  })

  it('builds task overview with status message', () => {
    const overview = calculateMobileOperationsTaskOverview([
      task({ id: 'overdue', dueDate: '2026-07-07' }),
      task({ id: 'today', dueDate: TODAY }),
      task({ id: 'done', status: 'completed', dueDate: TODAY, completedAt: `${TODAY}T12:00:00` }),
    ], TODAY)

    expect(overview.overdue).toBe(1)
    expect(overview.active).toBe(2)
    expect(overview.completedToday).toBe(1)
    expect(overview.statusMessage).toBe('1 overdue')
  })

  it('returns contextual empty states', () => {
    expect(getMobileStaffTaskTabEmptyState('pending').title).toBe('You are caught up')
    expect(getMobileStaffTaskTabEmptyState('upcoming').title).toBe('No upcoming tasks')
  })
})

describe('mobileStaffUtils shift summary', () => {
  afterEach(() => {
    setLocale('en')
  })

  it('follows the app language for the unpublished shift card', () => {
    setLocale('el')
    expect(buildMobileEmployeeShiftSummary({
      isWeekPublished: false,
      todayKey: TODAY,
    })).toMatchObject({
      headline: 'Το πρόγραμμα δεν δημοσιεύτηκε',
      detail: 'Ο υπεύθυνος δεν έχει δημοσιεύσει την εβδομάδα ακόμα.',
    })

    setLocale('en')
    expect(buildMobileEmployeeShiftSummary({
      isWeekPublished: false,
      todayKey: TODAY,
    })).toMatchObject({
      headline: 'Schedule not published',
      detail: "Your manager has not published this week yet.",
    })
  })

  it('shows unpublished schedule state', () => {
    expect(buildMobileEmployeeShiftSummary({
      isWeekPublished: false,
      todayKey: TODAY,
    })).toMatchObject({
      headline: 'Schedule not published',
    })
  })

  it('shows on-shift and next-shift states for linked employees', () => {
    const onShift = buildMobileEmployeeShiftSummary({
      employeeId: EMPLOYEE_ID,
      isWeekPublished: true,
      todayKey: TODAY,
      now: new Date('2026-07-08T10:00:00'),
      publishedShifts: [{
        id: 's1',
        employeeId: EMPLOYEE_ID,
        date: TODAY,
        startTime: '09:00',
        endTime: '17:00',
      }],
    })

    expect(onShift).toMatchObject({
      tone: 'live',
      headline: 'On shift now',
    })

    const upcoming = buildMobileEmployeeShiftSummary({
      employeeId: EMPLOYEE_ID,
      isWeekPublished: true,
      todayKey: TODAY,
      now: new Date('2026-07-08T08:00:00'),
      publishedShifts: [{
        id: 's1',
        employeeId: EMPLOYEE_ID,
        date: TODAY,
        startTime: '12:00',
        endTime: '20:00',
      }],
    })

    expect(upcoming).toMatchObject({
      tone: 'upcoming',
      headline: 'Next shift today',
      detail: '12:00 - 20:00',
    })
  })
})
