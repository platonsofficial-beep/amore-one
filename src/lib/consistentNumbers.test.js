import { describe, expect, it } from 'vitest'
import { buildTodayReservationsSummary } from './dashboardUtils'
import { buildReservationsReport, REPORT_PERIOD_TODAY } from './reportsUtils'
import { buildDailyServiceSnapshot } from './reservationServiceIntelligence'
import { buildHostServiceDashboard } from './hostServiceDashboard'
import { buildHostQueueServiceMetrics } from './hostQueueServiceMetrics'
import { countsTowardBookingsAndCovers } from './reservationHostStatus'
import { isTaskOpen, isTaskOverdue } from './taskStatus'
import { calculateTaskOverview } from './taskUtils'
import { buildUnifiedOperationalTaskCounts } from './sharedTaskWindow'
import { buildTasksReport } from './reportsUtils'
import { buildTodayStatusSummary } from './todayViewUtils'
import { buildTodayCommandCenterAttentionItems } from './mobileManagerTodayUtils'
import { sumAttentionItemCounts } from './todayAttentionPresentationUtils'
import { buildInsightsStockRemainders, buildInsightsStockReport } from './reportsUtils'
import { lateTodayDetail, summarizeHours } from './attendance'
import { setLocale, t } from '../i18n/i18n'

// Package F: one definition per metric, everywhere. These tests pin the
// surfaces to each other so a local status list cannot drift again.

const TODAY = '2026-12-18'

const DAY_RESERVATIONS = [
  { id: 'pending', date: TODAY, time: '20:00', guests: 2, status: 'Pending', tableNumber: '1' },
  { id: 'seated', date: TODAY, time: '19:00', guests: 4, status: 'Checked In', tableNumber: '2' },
  { id: 'partial', date: TODAY, time: '19:30', guests: 6, status: 'Checked In (Partial)', tableNumber: '3' },
  { id: 'done', date: TODAY, time: '13:00', guests: 3, status: 'Checked Out', tableNumber: '4' },
  { id: 'cancelled', date: TODAY, time: '21:00', guests: 5, status: 'Cancelled', tableNumber: '5' },
  { id: 'noshow', date: TODAY, time: '21:30', guests: 2, status: 'Not Shown', tableNumber: '6' },
  { id: 'rejected', date: TODAY, time: '22:00', guests: 2, status: 'Rejected', tableNumber: '7' },
]

describe('bookings/guests/covers definition', () => {
  it('counts every status except Cancelled, Not Shown and Rejected', () => {
    const counted = DAY_RESERVATIONS.filter(countsTowardBookingsAndCovers).map((r) => r.id)
    expect(counted).toEqual(['pending', 'seated', 'partial', 'done'])
  })

  it('Today, Insights, the service snapshot and the host dashboard agree', () => {
    const today = buildTodayReservationsSummary(DAY_RESERVATIONS, TODAY)
    const insights = buildReservationsReport(DAY_RESERVATIONS, {
      period: REPORT_PERIOD_TODAY,
      todayKey: TODAY,
      connected: true,
    })
    const snapshot = buildDailyServiceSnapshot(DAY_RESERVATIONS, 18 * 60, TODAY)
    const dashboard = buildHostServiceDashboard({
      reservations: DAY_RESERVATIONS,
      nowMinutes: 18 * 60,
      todayKey: TODAY,
      layout: { tables: [] },
    })

    // 4 bookings, 15 guests — Checked Out included on every surface.
    expect(today).toMatchObject({ bookings: 4, guests: 15 })
    expect(insights.metrics.bookings).toBe(today.bookings)
    expect(insights.metrics.guests).toBe(today.guests)
    expect(snapshot.bookings).toBe(today.bookings)
    expect(snapshot.totalCovers).toBe(today.guests)
    expect(dashboard.totalReservations).toBe(today.bookings)
    expect(dashboard.expectedGuests).toBe(today.guests)
    // Checked Out is the same number on both sides too.
    expect(insights.metrics.completed).toBe(snapshot.completedTables)
    expect(dashboard.completedCount).toBe(snapshot.completedTables)
  })
})

describe('free tables definition', () => {
  const layout = {
    tables: ['1', '2', '3', '4', '5', '6', '7', '8'].map((id) => ({
      id,
      label: id,
      tableNumber: id,
    })),
  }
  const reservations = DAY_RESERVATIONS.map((reservation) => ({
    ...reservation,
    seatingAssignment: {
      assignedUnits: [{ id: reservation.tableNumber, label: reservation.tableNumber }],
    },
  }))

  it('queue metrics and the host dashboard count the same free tables', () => {
    const queue = buildHostQueueServiceMetrics(reservations, {
      layout,
      dateKey: TODAY,
      nowMinutes: 18 * 60,
    })
    const dashboard = buildHostServiceDashboard({
      reservations,
      nowMinutes: 18 * 60,
      todayKey: TODAY,
      layout,
    })

    // Tables 1, 2, 3 are held (Pending / Checked In / Checked In Partial).
    // Checked Out, Cancelled, Not Shown and Rejected release theirs.
    expect(queue.reservedTables).toBe(3)
    expect(queue.freeTables).toBe(5)
    expect(dashboard.reservedTables).toBe(queue.reservedTables)
    expect(dashboard.availableTables).toBe(queue.freeTables)
  })

  it('Not Confirmed and Checked In (Partial) hold their tables', () => {
    const queue = buildHostQueueServiceMetrics([
      {
        id: 'nc',
        date: TODAY,
        guests: 2,
        status: 'Not Confirmed',
        seatingAssignment: { assignedUnits: [{ id: '1', label: '1' }] },
      },
      {
        id: 'part',
        date: TODAY,
        guests: 4,
        status: 'Checked In (Partial)',
        seatingAssignment: { assignedUnits: [{ id: '2', label: '2' }] },
      },
    ], { layout, dateKey: TODAY, nowMinutes: 18 * 60 })

    expect(queue.reservedTables).toBe(2)
    expect(queue.freeTables).toBe(6)
  })
})

describe('task open/overdue definition', () => {
  it('open means not completed, skipped or cancelled', () => {
    expect(isTaskOpen({ status: 'active' })).toBe(true)
    expect(isTaskOpen({ status: 'pending' })).toBe(true)
    expect(isTaskOpen({ status: 'completed' })).toBe(false)
    expect(isTaskOpen({ status: 'skipped' })).toBe(false)
    expect(isTaskOpen({ status: 'cancelled' })).toBe(false)
  })

  it('overdue means the due date and time have passed', () => {
    const task = { status: 'pending', dueDate: TODAY, dueTime: '18:00' }
    // Not overdue before its time, overdue after it.
    expect(isTaskOverdue(task, TODAY, 10 * 60)).toBe(false)
    expect(isTaskOverdue(task, TODAY, 19 * 60)).toBe(true)
    // No time: overdue only from tomorrow.
    expect(isTaskOverdue({ status: 'pending', dueDate: TODAY }, TODAY, 23 * 60)).toBe(false)
    expect(isTaskOverdue({ status: 'pending', dueDate: '2026-12-17' }, TODAY, 0)).toBe(true)
    // Closed tasks are never overdue.
    expect(isTaskOverdue({ status: 'skipped', dueDate: '2026-12-17' }, TODAY, 0)).toBe(false)
    expect(isTaskOverdue({ status: 'cancelled', dueDate: '2026-12-17' }, TODAY, 0)).toBe(false)
  })

  it('boards, unified counts and Insights agree, with checklists split out', () => {
    const boardTasks = [
      { id: 'b1', title: 'Board open', status: 'active', dueDate: '2026-12-17' },
      { id: 'b2', title: 'Board skipped', status: 'skipped', dueDate: '2026-12-17' },
      { id: 'b3', title: 'Board cancelled', status: 'cancelled', dueDate: '2026-12-17' },
    ]
    const operationsTasks = [
      { id: 'o1', title: 'Ops open', status: 'pending', dueDate: TODAY, dueTime: '09:00' },
      { id: 's1', title: 'Step 1', status: 'pending', dueDate: '2026-12-17', checklistTemplateId: 'tpl' },
      { id: 's2', title: 'Step 2', status: 'completed', dueDate: '2026-12-17', checklistTemplateId: 'tpl' },
    ]

    const unified = buildUnifiedOperationalTaskCounts({
      boardTasks,
      operationsTasks,
      todayKey: TODAY,
      checklistTemplates: [{ id: 'tpl', name: 'BAR OPENING' }],
      nowMinutes: 12 * 60,
    })
    // Open: b1 + o1 + one checklist run. Overdue: b1 + o1 (due 09:00,
    // now 12:00) + the run.
    expect(unified.openCount).toBe(3)
    expect(unified.pastDueCount).toBe(3)
    expect(unified.openChecklistRuns).toBe(1)
    expect(unified.pastDueChecklistRuns).toBe(1)
    // The boards-only slice is what the department boards show.
    expect(unified.openCount - unified.openChecklistRuns).toBe(2)
    expect(calculateTaskOverview(boardTasks, TODAY)).toMatchObject({ active: 1, overdue: 1 })

    const insights = buildTasksReport(boardTasks, {
      period: REPORT_PERIOD_TODAY,
      todayKey: TODAY,
      connected: true,
      operationsTasks,
      // Same clock as the unified counts above: without it Insights
      // judges same-day tasks by the real calendar, so this test only
      // passed on 2026-12-18 itself.
      nowMinutes: 12 * 60,
    })
    expect(insights.metrics.active).toBe(unified.openCount)
    expect(insights.metrics.overdue).toBe(unified.pastDueCount)
    expect(insights.metrics.checklistRuns).toBe(1)
  })

  it('Home summary splits tasks and checklists so it matches the boards', () => {
    const summary = buildTodayStatusSummary({
      tasksConnected: true,
      tasksOverview: {
        active: 20,
        overdue: 9,
        completedToday: 0,
        openChecklistRuns: 5,
        pastDueChecklistRuns: 2,
        showEmptyToday: false,
      },
      operationsOpenCount: 11,
    })
    expect(summary.tasksSummary).toBe(
      '26 open tasks · 5 checklists · 7 overdue tasks · 2 overdue checklists',
    )
    expect(summary.tasksOpen).toBe(31)
    expect(summary.tasksOpenChecklists).toBe(5)
  })
})

describe('attention header count', () => {
  it('equals the sum of the listed rows, not the number of rows', () => {
    const overdueTasks = Array.from({ length: 9 }, (_, index) => ({
      id: `t${index}`,
      title: `Overdue ${index}`,
      status: 'pending',
      dueDate: '2026-12-17',
    }))
    const items = buildTodayCommandCenterAttentionItems({
      stockAlerts: [
        { id: 'a', name: 'Out item', severity: 'critical' },
        { id: 'stock-alerts-more', name: 'and 14 more items', severity: 'low', isOverflow: true, overflowCount: 14 },
      ],
      inventoryConnected: true,
      hasStockModuleData: true,
      operationsTasks: overdueTasks,
      todayKey: TODAY,
      issuesSummary: { count: 4, message: 'Review schedule' },
      snapshot: { issues: 4 },
      stockOrdersSummary: { awaitingDeliveryCount: 3, partialCount: 0, draftCount: 2 },
      stockSummary: { outOfStock: 1, lowStock: 14 },
    })

    // 1 out + 14 more stock + 9 overdue tasks (5 rows + "+4 more")
    // + 4 schedule issues + 3 awaiting + 2 drafts = 33 things.
    expect(sumAttentionItemCounts(items)).toBe(33)
    expect(items.find((item) => item.key === 'schedule-issues')).toMatchObject({
      count: 4,
      label: '4 schedule issues',
    })
    expect(items.find((item) => item.key === 'task:more-overdue')).toMatchObject({
      count: 4,
      label: '+4 more overdue tasks',
    })
  })

  it('Insights stock remainders count by state code, not localized text', () => {
    const remainders = buildInsightsStockRemainders([
      { key: 'stock:1', stockState: 'low', detail: 'Χαμηλά' },
      { key: 'stock:2', stockState: 'low', detail: 'Χαμηλά' },
      { key: 'stock:3', stockState: 'out', detail: 'Τελείωσε' },
    ], {
      connected: true,
      metrics: { lowStock: 17, outOfStock: 1 },
    })
    expect(remainders).toEqual([
      expect.objectContaining({ key: 'more-low', count: 15, label: '+15 more low → Stock' }),
    ])
  })
})

describe('hour totals definition', () => {
  const now = new Date('2026-12-18T18:00:00Z')

  it('counts a still-open entry elapsed time in the weekly total', () => {
    const summary = summarizeHours({
      shifts: [{ start_time: '10:00', end_time: '18:00' }],
      entries: [{ id: 'open', clock_in_at: '2026-12-18T10:00:00Z', clock_out_at: null }],
      now,
    })
    expect(summary.actual).toBe(8 * 60)
    expect(summary.forgottenCount).toBe(0)
  })

  it('excludes and separately reports a forgotten 497-hour entry', () => {
    const summary = summarizeHours({
      shifts: [],
      entries: [
        { id: 'forgotten', clock_in_at: '2026-11-27T01:00:00Z', clock_out_at: null },
        { id: 'normal', clock_in_at: '2026-12-18T10:00:00Z', clock_out_at: '2026-12-18T14:00:00Z' },
        { id: 'long-closed', clock_in_at: '2026-12-16T08:00:00Z', clock_out_at: '2026-12-17T10:00:00Z' },
      ],
      now,
    })
    expect(summary.actual).toBe(4 * 60)
    expect(summary.forgottenCount).toBe(2)
    expect(summary.forgottenMinutes).toBeGreaterThan(497 * 60)
  })

  it('never says late by 0 minutes', () => {
    const shift = { start_time: '16:30', end_time: '00:30', area: 'Bar' }
    expect(lateTodayDetail(shift, 'not-clocked-in', 0)).toBe('Not clocked in · 16:30–00:30, Bar')
    expect(lateTodayDetail(shift, 'not-clocked-in', 11)).toContain('late by 11 min')
  })
})

describe('stock value for non-managers', () => {
  const stockItems = [{ id: '1', active: true, currentQuantity: 10, costPrice: 5 }]

  it('shows the value to managers and hides the fake €0 from others', () => {
    const manager = buildInsightsStockReport({
      stockItems, stockModuleConnected: true, canViewStockValue: true,
    })
    const staff = buildInsightsStockReport({
      stockItems: [{ ...stockItems[0], costPrice: 0 }],
      stockModuleConnected: true,
      canViewStockValue: false,
    })
    expect(manager.metrics.totalStockValue).toBe(50)
    expect(staff.metrics.totalStockValue).toBeNull()
  })
})

describe('Greek labels for the unified numbers', () => {
  it('renders schedule issues, remainders and the task split in Greek', () => {
    setLocale('el')
    try {
      expect(t('{{count}} schedule issue', { count: 4 })).toBe('4 θέματα προγράμματος')
      expect(t('{{count}} schedule issue', { count: 1 })).toBe('1 θέμα προγράμματος')
      expect(t('+{{count}} more low → Stock', { count: 15 })).toBe('+15 ακόμη χαμηλά → Απόθεμα')
      expect(t('{{count}} checklist', { count: 5 })).toBe('5 λίστες ελέγχου')
      expect(t('{{count}} overdue checklist', { count: 2 })).toBe('2 εκπρόθεσμες λίστες ελέγχου')
    } finally {
      setLocale('en')
    }
  })
})
