import { describe, expect, it } from 'vitest'
import {
  REPORT_PERIOD_TODAY,
  REPORT_PERIOD_WEEK,
  buildInsightsAttentionItems,
  buildInsightsHealthSummary,
  buildInsightsStockRemainders,
  buildInsightsStockReport,
  insightTextMatchesQuery,
  presentInsightsAttentionItem,
  buildReportsBundle,
  buildReportsOverview,
  formatReportMetricValue,
  buildReservationsReport,
  buildScheduleReport,
  buildSuppliersReport,
  buildTasksReport,
} from './reportsUtils'
import { selectScheduleIssues, selectViewedWeekScheduleIssues } from './operationalSnapshotUtils'
import { buildTodayAttentionItems } from './todayViewUtils'
import { buildTodayCommandHeaderChips } from './todayCommandHeaderUtils'

const TODAY = '2026-07-08'
const WEEK_START = '2026-07-06'

function makeReservation(overrides = {}) {
  return {
    id: 'r1',
    date: TODAY,
    time: '19:00',
    guests: 4,
    status: 'Pending',
    ...overrides,
  }
}

function makeStockItem(overrides = {}) {
  return {
    id: 's1',
    name: 'Tomatoes',
    active: true,
    currentQuantity: 2,
    minimumQuantity: 10,
    costPrice: 5,
    unit: 'kg',
    ...overrides,
  }
}

describe('reportsUtils', () => {
  it('filters reservations by today and week periods', () => {
    const reservations = [
      makeReservation({ id: 'today', date: TODAY }),
      makeReservation({ id: 'week', date: '2026-07-07' }),
      makeReservation({ id: 'outside', date: '2026-07-13' }),
    ]

    const todayReport = buildReservationsReport(reservations, {
      period: REPORT_PERIOD_TODAY,
      todayKey: TODAY,
      weekStartDate: WEEK_START,
      connected: true,
    })
    const weekReport = buildReservationsReport(reservations, {
      period: REPORT_PERIOD_WEEK,
      todayKey: TODAY,
      weekStartDate: WEEK_START,
      connected: true,
    })

    expect(todayReport.metrics.bookings).toBe(1)
    expect(weekReport.metrics.bookings).toBe(2)
  })

  it('counts bookings and guests the same way Today does, Checked Out included', () => {
    const report = buildReservationsReport([
      makeReservation({ id: 'pending', status: 'Pending', guests: 2 }),
      makeReservation({ id: 'seated', status: 'Checked In', guests: 4 }),
      makeReservation({ id: 'done', status: 'Checked Out', guests: 3 }),
      makeReservation({ id: 'cancelled', status: 'Cancelled', guests: 5 }),
    ], {
      period: REPORT_PERIOD_TODAY,
      todayKey: TODAY,
      weekStartDate: WEEK_START,
      connected: true,
    })

    // Checked Out guests did come: bookings/guests keep them, exactly like
    // Today's buildTodayReservationsSummary (Package F).
    expect(report.metrics.bookings).toBe(3)
    expect(report.metrics.guests).toBe(9)
    expect(report.metrics.inHouse).toBe(1)
    expect(report.metrics.completed).toBe(1)
    expect(report.metrics.cancelled).toBe(1)
  })

  it('places timestamped reservations on the workspace calendar day', () => {
    const report = buildReservationsReport([
      makeReservation({
        id: 'nicosia-next-day',
        date: '2026-10-25T22:30:00.000Z',
        status: 'Confirmed',
        guests: 2,
      }),
    ], {
      period: REPORT_PERIOD_TODAY,
      todayKey: '2026-10-26',
      weekStartDate: '2026-10-26',
      timeZone: 'Europe/Nicosia',
      connected: true,
    })

    expect(report.metrics.bookings).toBe(1)
  })

  it('returns disconnected placeholders for tasks when module is off', () => {
    const report = buildTasksReport([{ id: '1', status: 'active' }], {
      connected: false,
      todayKey: TODAY,
    })

    expect(report.connected).toBe(false)
    expect(report.metrics.active).toBeNull()
    expect(report.metrics.overdue).toBeNull()
  })

  it('prefers stock module metrics when stock items are available', () => {
    const report = buildInsightsStockReport({
      stockItems: [
        makeStockItem({ currentQuantity: 0, minimumQuantity: 4 }),
        makeStockItem({ id: 's2', currentQuantity: 8, minimumQuantity: 10 }),
      ],
      stockOrders: [
        { id: 'o1', status: 'draft' },
        { id: 'o2', status: 'sent', items: [] },
      ],
      inventoryItems: [{ id: 'legacy', quantity: 99, cost: 1, status: 'In Stock' }],
      stockModuleConnected: true,
      inventoryConnected: true,
      barRefillsConnected: true,
      period: REPORT_PERIOD_TODAY,
      todayKey: TODAY,
    })

    expect(report.stockModuleConnected).toBe(true)
    expect(report.metrics.outOfStock).toBe(1)
    expect(report.metrics.lowStock).toBe(1)
    expect(report.metrics.pendingOrders).toBe(2)
    expect(report.metrics.totalStockValue).toBe(40)
  })

  it('uses real stock metrics when the catalog is empty instead of legacy inventory rows', () => {
    const report = buildInsightsStockReport({
      stockItems: [],
      inventoryItems: [
        { id: '1', quantity: 2, cost: 10, status: 'Low Stock' },
        { id: '2', quantity: 0, cost: 5, status: 'Out of Stock', reorderLevel: 5 },
      ],
      stockModuleConnected: true,
      inventoryConnected: true,
      barRefillsConnected: false,
      period: REPORT_PERIOD_TODAY,
      todayKey: TODAY,
    })

    expect(report.stockModuleConnected).toBe(true)
    expect(report.connected).toBe(true)
    expect(report.empty).toBe(true)
    expect(report.metrics.lowStock).toBe(0)
    expect(report.metrics.outOfStock).toBe(0)
    expect(report.metrics.itemsToOrder).toBe(0)
    expect(report.metrics.barRefillsCompleted).toBeUndefined()
  })

  it('stays disconnected when the stock module is off instead of reading legacy inventory', () => {
    const report = buildInsightsStockReport({
      stockItems: [],
      inventoryItems: [{ id: '1', quantity: 2, cost: 10, status: 'Low Stock' }],
      stockModuleConnected: false,
      inventoryConnected: true,
    })

    expect(report.connected).toBe(false)
    expect(report.metrics.lowStock).toBeNull()
    expect(report.metrics.outOfStock).toBeNull()
  })

  it('calculates schedule issues for today only', () => {
    const shifts = [
      {
        id: 'shift-1',
        date: TODAY,
        employeeId: 'e1',
        startTime: '09:00',
        endTime: '17:00',
      },
    ]

    const todayReport = buildScheduleReport({
      shifts,
      shiftTemplates: [],
      scheduleCapacities: [],
      employees: [{ id: 'e1', name: 'Alex' }],
      period: REPORT_PERIOD_TODAY,
      todayKey: TODAY,
      weekStartDate: WEEK_START,
      connected: true,
      coverageBreakdown: { gapCount: 1, summaryLine: '1 gap · Kitchen missing 1' },
    })

    const weekReport = buildScheduleReport({
      shifts,
      shiftTemplates: [],
      scheduleCapacities: [],
      employees: [{ id: 'e1', name: 'Alex' }],
      period: REPORT_PERIOD_WEEK,
      todayKey: TODAY,
      weekStartDate: WEEK_START,
      connected: true,
    })

    expect(todayReport.usesDraftSchedule).toBe(true)
    expect(todayReport.metrics.issues).not.toBeNull()
    expect(weekReport.metrics.issues).toBeNull()
    if (todayReport.metrics.issues > 0) {
      expect(todayReport.coverageDetail).toContain('gap')
    }
  })

  it('can report the published week instead of draft shifts', () => {
    const report = buildScheduleReport({
      shifts: [{
        id: 'published',
        date: TODAY,
        employeeId: 'e1',
        startTime: '10:00',
        endTime: '14:00',
      }],
      period: REPORT_PERIOD_TODAY,
      todayKey: TODAY,
      weekStartDate: WEEK_START,
      connected: true,
      usesDraftSchedule: false,
    })

    expect(report.usesDraftSchedule).toBe(false)
    expect(report.metrics.scheduledStaff).toBe(1)
    expect(report.metrics.scheduledHours).toBe(4)
  })

  it('counts weekly hours over target from the full week on every schedule issue surface', () => {
    const shifts = [
      { id: 'mon', date: '2026-07-06', employeeId: 'e1', startTime: '09:00', endTime: '17:00' },
      { id: 'tue', date: '2026-07-07', employeeId: 'e1', startTime: '09:00', endTime: '17:00' },
      { id: 'wed', date: TODAY, employeeId: 'e1', startTime: '09:00', endTime: '13:00' },
    ]
    const employees = [{ id: 'e1', name: 'TEST GrokBot', weeklyHours: 10 }]
    const shared = selectScheduleIssues({
      shifts,
      employees,
      todayKey: TODAY,
    })
    const report = buildScheduleReport({
      shifts,
      employees,
      period: REPORT_PERIOD_TODAY,
      todayKey: TODAY,
      weekStartDate: WEEK_START,
      connected: true,
    })
    const weekReport = buildScheduleReport({
      shifts,
      employees,
      period: REPORT_PERIOD_WEEK,
      todayKey: TODAY,
      weekStartDate: WEEK_START,
      connected: true,
    })
    const overview = buildReportsOverview({
      period: REPORT_PERIOD_TODAY,
      reservationsReport: { connected: false },
      tasksReport: { connected: false },
      stockReport: { connected: false },
      scheduleReport: report,
    })
    const attention = buildTodayAttentionItems({
      todayKey: TODAY,
      snapshot: shared.snapshot,
    })
    const chips = buildTodayCommandHeaderChips({
      dashboardLiveStatus: { tone: 'live', chipValue: '2' },
      scheduleIssueCount: shared.count,
      liveFloorState: { state: 'live', onShiftCount: 2 },
    })

    expect(shared.count).toBe(1)
    expect(shared.detail).toBe('TEST GrokBot is over weekly hours')
    expect(report.metrics.issues).toBe(1)
    expect(report.metrics.scheduledHours).toBe(4)
    expect(report.coverageDetail).toBe('TEST GrokBot is over weekly hours')
    expect(weekReport.metrics.issues).toBeNull()
    expect(overview.find((card) => card.key === 'schedule-issues')?.value).toBe(1)
    expect(attention).toEqual([
      expect.objectContaining({
        key: 'schedule-issues',
        label: '1 schedule issue',
        count: 1,
        detail: 'TEST GrokBot is over weekly hours',
      }),
    ])
    expect(chips.find((chip) => chip.id === 'schedule')?.value).toBe('1')
    expect(selectScheduleIssues({
      shifts: shifts.filter((shift) => shift.date === TODAY),
      employees,
      todayKey: TODAY,
    }).count).toBe(0)

    const onSchedule = selectViewedWeekScheduleIssues({
      weekDateKeys: ['2026-07-06', '2026-07-07', '2026-07-08', '2026-07-09', '2026-07-10', '2026-07-11', '2026-07-12'],
      todayKey: TODAY,
      draftShifts: shifts,
      employees,
    })
    expect(onSchedule.count).toBe(1)
    expect(onSchedule.detail).toBe('TEST GrokBot is over weekly hours')
    expect(onSchedule.employeeNames).toEqual(['TEST GrokBot'])
    expect(selectViewedWeekScheduleIssues({
      weekDateKeys: ['2026-07-13', '2026-07-14'],
      todayKey: TODAY,
      draftShifts: shifts,
      employees,
    }).count).toBe(0)
    expect(selectViewedWeekScheduleIssues({
      weekDateKeys: ['2026-07-06', '2026-07-07', '2026-07-08'],
      todayKey: TODAY,
      isWeekPublished: true,
      publishedShifts: shifts.filter((shift) => shift.date === TODAY),
      draftShifts: shifts,
      employees,
    }).count).toBe(0)
  })

  it('shows items to order in overview when pending orders are zero', () => {
    const overview = buildReportsOverview({
      period: REPORT_PERIOD_TODAY,
      reservationsReport: { connected: true, metrics: { bookings: 1, guests: 4 } },
      tasksReport: { connected: true, metrics: { overdue: 0 } },
      stockReport: {
        connected: true,
        stockModuleConnected: true,
        metrics: { itemsToOrder: 3, pendingOrders: 0, totalStockValue: 100 },
      },
      scheduleReport: { connected: true, metrics: { issues: 0 } },
    })

    expect(overview.find((card) => card.key === 'items-to-order')?.value).toBe(3)
    expect(overview.find((card) => card.key === 'pending-orders')).toBeUndefined()
  })

  it('does not attach service metrics when reservations are disconnected', () => {
    const report = buildReservationsReport([makeReservation()], {
      connected: false,
      serviceSnapshot: { totalCovers: 12, overallStatus: 'Busy service' },
      todayKey: TODAY,
    })

    expect(report.metrics.covers).toBeUndefined()
    expect(report.servicePressure).toBeNull()
  })

  it('reports disconnected modules in the health summary', () => {
    const summary = buildInsightsHealthSummary({
      period: REPORT_PERIOD_TODAY,
      attentionItems: [],
      reservationsReport: { connected: false },
      tasksReport: { connected: false },
      stockReport: { connected: false },
      scheduleReport: { connected: false },
    })

    expect(summary).toBe('Connect modules to see operational insights.')
  })

  it('builds today overview with covers and pending orders when available', () => {
    const overview = buildReportsOverview({
      period: REPORT_PERIOD_TODAY,
      reservationsReport: {
        connected: true,
        metrics: { bookings: 3, guests: 10, covers: 12 },
      },
      tasksReport: {
        connected: true,
        metrics: { overdue: 2 },
      },
      stockReport: {
        connected: true,
        stockModuleConnected: true,
        metrics: { itemsToOrder: 1, pendingOrders: 4, totalStockValue: 500 },
      },
      scheduleReport: {
        connected: true,
        metrics: { issues: 1 },
      },
    })

    expect(overview.find((card) => card.key === 'covers')?.value).toBe(12)
    expect(overview.find((card) => card.key === 'pending-orders')?.value).toBe(4)
    expect(overview.find((card) => card.key === 'pending-orders')?.label).toBe('Open orders')
    expect(overview.find((card) => card.key === 'tasks-overdue')?.value).toBe(2)
  })

  it('limits actionable attention items for insights', () => {
    const items = buildInsightsAttentionItems(
      [
        { key: 'task:1', label: 'One' },
        { key: 'task:2', label: 'Two' },
        { key: 'task:3', label: 'Three' },
      ],
      { limit: 2 },
    )

    expect(items).toHaveLength(2)
    expect(items[0].key).toBe('task:1')
  })

  it('summarizes health from attention and service snapshot', () => {
    const stable = buildInsightsHealthSummary({
      period: REPORT_PERIOD_TODAY,
      attentionItems: [],
      reservationsReport: { connected: true },
      tasksReport: { connected: true, metrics: { overdue: 0 } },
      stockReport: { connected: true, metrics: { outOfStock: 0 } },
      scheduleReport: { connected: true, metrics: { issues: 0 } },
      serviceSnapshot: { overallStatus: 'On track' },
    })

    const urgent = buildInsightsHealthSummary({
      period: REPORT_PERIOD_TODAY,
      attentionItems: [{ key: 'task:1' }, { key: 'stock:1' }],
      reservationsReport: { connected: true },
      tasksReport: { connected: true, metrics: { overdue: 0 } },
      stockReport: { connected: true, metrics: { outOfStock: 0 } },
      scheduleReport: { connected: true, metrics: { issues: 0 } },
    })

    expect(stable).toBe('Service: On track')
    expect(urgent).toBe('2 items need attention today')
  })

  it('writes a week summary instead of a bare zero-hours headline', () => {
    const quiet = buildInsightsHealthSummary({
      period: REPORT_PERIOD_WEEK,
      reservationsReport: { connected: true, metrics: { bookings: 0 } },
      tasksReport: { connected: true, metrics: { completed: 0 } },
      scheduleReport: { connected: true, metrics: { scheduledHours: 0, scheduledHoursLabel: '0' } },
    })
    const active = buildInsightsHealthSummary({
      period: REPORT_PERIOD_WEEK,
      reservationsReport: { connected: true, metrics: { bookings: 4 } },
      tasksReport: { connected: true, metrics: { completed: 2 } },
      scheduleReport: { connected: true, metrics: { scheduledHours: 12, scheduledHoursLabel: '12' } },
    })

    expect(quiet).toBe('No bookings, no tasks completed, and no hours scheduled this week.')
    expect(quiet).not.toContain('0h')
    expect(active).toBe('4 bookings · 2 tasks completed · 12h scheduled')
  })

  it('names low stock the attention list left out', () => {
    const remainders = buildInsightsStockRemainders([
      { key: 'stock:1', detail: 'Out of stock' },
      { key: 'stock:2', detail: 'Out of stock' },
      { key: 'stock:3', detail: 'Out of stock' },
      { key: 'orders:draft', detail: 'Review before sending to supplier' },
      { key: 'stock:4', detail: 'Low' },
      { key: 'stock:5', detail: 'Low' },
    ], {
      connected: true,
      metrics: { lowStock: 8, outOfStock: 3 },
    })

    expect(remainders.map((entry) => entry.label)).toEqual(['+6 more low → Stock'])
    expect(presentInsightsAttentionItem({
      key: 'orders:draft',
      label: '1 order to review',
      detail: 'Review before sending to supplier',
    }).detail).toMatch(/Draft, not sent yet/)
    expect(insightTextMatchesQuery('stock', 'Stock value')).toBe(true)
    expect(insightTextMatchesQuery('stock', 'Bookings')).toBe(false)
  })

  it('builds a reports bundle with service pressure and stock module data', () => {
    const bundle = buildReportsBundle({
      period: REPORT_PERIOD_TODAY,
      todayKey: TODAY,
      weekStartDate: WEEK_START,
      reservations: [makeReservation()],
      tasks: [{ id: 't1', status: 'active', dueDate: TODAY }],
      inventoryItems: [],
      stockItems: [makeStockItem()],
      stockOrders: [{ id: 'o1', status: 'draft' }],
      barRefills: [],
      suppliers: [],
      schedule: { shifts: [], shiftTemplates: [], scheduleCapacities: [], employees: [] },
      connections: {
        reservationsConnected: true,
        tasksConnected: true,
        inventoryConnected: false,
        stockModuleConnected: true,
        barRefillsConnected: false,
        scheduleConnected: true,
        suppliersConnected: true,
      },
      serviceSnapshot: {
        totalCovers: 8,
        seatedGuests: 4,
        waitingCount: 1,
        lateCount: 0,
        overallStatus: 'Busy service',
        overallTone: 'active',
      },
      attentionItems: [{ key: 'task:1', label: 'Overdue task', detail: 'Kitchen' }],
    })

    expect(bundle.reservationsReport.metrics.covers).toBe(8)
    expect(bundle.stockReport.stockModuleConnected).toBe(true)
    expect(bundle.stockReport.metrics.pendingOrders).toBe(1)
    expect(bundle.insightsAttention).toHaveLength(1)
    expect(bundle.healthSummary).toContain('attention')
  })

  it('uses the same open and overdue counts for board and operations tasks', () => {
    const report = buildTasksReport([
      { id: 'board', status: 'active', dueDate: '2026-07-01' },
    ], {
      period: REPORT_PERIOD_TODAY,
      todayKey: TODAY,
      weekStartDate: WEEK_START,
      connected: true,
      operationsTasks: [
        { id: 'ops', status: 'pending', dueDate: '2026-07-02' },
      ],
    })

    expect(report.metrics.active).toBe(2)
    expect(report.metrics.overdue).toBe(2)
    expect(report.metrics.completionPercent).toBe(0)
  })
})

describe('buildSuppliersReport (FK-first)', () => {
  const supplierA = { id: 10, companyName: 'Malakakos AE' }
  const supplierB = { id: 20, companyName: 'Wine House' }

  it('counts linked suppliers via supplier_id', () => {
    const report = buildSuppliersReport([supplierA, supplierB], [], {
      inventoryConnected: true,
      stockItems: [
        { id: 'i1', supplierId: 10, supplier: 'Wrong Name' },
      ],
    })

    expect(report.connected).toBe(true)
    expect(report.metrics.totalSuppliers).toBe(2)
    expect(report.metrics.linkedToStock).toBe(1)
    expect(report.metrics.withoutStockItems).toBe(1)
  })

  it('falls back to legacy text when FK missing', () => {
    const report = buildSuppliersReport([supplierA], [], {
      inventoryConnected: true,
      stockItems: [
        { id: 'i1', supplierId: null, supplier: 'Malakakos AE' },
      ],
    })

    expect(report.metrics.linkedToStock).toBe(1)
    expect(report.metrics.withoutStockItems).toBe(0)
  })

  it('handles mixed FK + legacy datasets without merging unrelated suppliers', () => {
    const report = buildSuppliersReport([supplierA, supplierB], [], {
      inventoryConnected: true,
      stockItems: [
        { id: 'fk', supplierId: 10, supplier: 'Wine House' },
        { id: 'legacy', supplierId: null, supplier: 'Wine House' },
      ],
    })

    // A linked by FK despite wrong text; B linked by legacy text only
    expect(report.metrics.linkedToStock).toBe(2)
    expect(report.metrics.withoutStockItems).toBe(0)
  })

  it('does not double-count or attribute FK rows by text to another supplier', () => {
    const report = buildSuppliersReport([supplierA, supplierB], [], {
      inventoryConnected: true,
      stockItems: [
        { id: 'i1', supplierId: 20, supplier: 'Malakakos AE' },
      ],
    })

    expect(report.metrics.linkedToStock).toBe(1)
    expect(report.metrics.withoutStockItems).toBe(1)
  })

  it('preserves totals and metric shape', () => {
    const report = buildSuppliersReport(
      [supplierA, supplierB, { id: 30, companyName: 'Solo Co' }],
      [],
      {
        inventoryConnected: true,
        stockItems: [
          { id: 'i1', supplierId: 10, supplier: 'Malakakos AE' },
          { id: 'i2', supplierId: 10, supplier: 'Malakakos AE' },
        ],
      },
    )

    expect(Object.keys(report.metrics).sort()).toEqual([
      'linkedToStock',
      'totalSuppliers',
      'withoutStockItems',
    ])
    expect(report.metrics.totalSuppliers).toBe(3)
    expect(report.metrics.linkedToStock).toBe(1)
    expect(report.metrics.withoutStockItems).toBe(2)
  })

  it('shows an empty link count when the stock catalog is empty', () => {
    const report = buildSuppliersReport([supplierA, supplierB], [
      { id: 'inv1', supplier: 'Malakakos AE' },
    ], {
      inventoryConnected: true,
      stockItems: [],
    })

    expect(report.connected).toBe(true)
    expect(report.metrics.linkedToStock).toBe(0)
    expect(report.metrics.withoutStockItems).toBe(2)
  })
})

describe('insights failed loads', () => {
  const RAW = "Cannot read properties of null (reading 'from')"

  it('does not call the day stable or show zero counts when sources failed', () => {
    const summary = buildInsightsHealthSummary({
      period: REPORT_PERIOD_TODAY,
      attentionItems: [],
      reservationsReport: { connected: false, loadFailed: true, metrics: { bookings: 0 } },
      tasksReport: { connected: false, loadFailed: true, metrics: { overdue: 0 } },
      stockReport: { connected: false, loadFailed: true, metrics: { totalStockValue: 0, itemsToOrder: 0 } },
      scheduleReport: { connected: false, loadFailed: true, metrics: { issues: 0 } },
    })

    expect(summary).toBe("Couldn't load today's picture. Check your connection and try again.")
    expect(summary).not.toMatch(/stable/i)
    expect(summary).not.toContain(RAW)

    const bundle = buildReportsBundle({
      period: REPORT_PERIOD_TODAY,
      todayKey: TODAY,
      weekStartDate: WEEK_START,
      reservations: [],
      tasks: [],
      stockItems: [],
      stockOrders: [],
      connections: {
        reservationsConnected: false,
        reservationsLoadFailed: true,
        tasksConnected: false,
        tasksLoadFailed: true,
        stockModuleConnected: true,
        stockLoadFailed: true,
        scheduleConnected: false,
        scheduleLoadFailed: true,
      },
      schedule: { shifts: [], employees: [] },
    })

    expect(bundle.healthSummary).not.toMatch(/stable/i)
    expect(bundle.sourcesFailed).toBe(true)
    for (const metric of bundle.overview) {
      expect(formatReportMetricValue(metric.value, metric)).toBe('Unavailable')
      expect(formatReportMetricValue(metric.value, metric)).not.toBe('€0')
      expect(formatReportMetricValue(metric.value, metric)).not.toBe('0')
    }
  })
})
