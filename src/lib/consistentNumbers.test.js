import { describe, expect, it } from 'vitest'
import { buildTodayReservationsSummary } from './dashboardUtils'
import { buildReservationsReport, REPORT_PERIOD_TODAY } from './reportsUtils'
import { buildDailyServiceSnapshot } from './reservationServiceIntelligence'
import { buildHostServiceDashboard } from './hostServiceDashboard'
import { buildHostQueueServiceMetrics } from './hostQueueServiceMetrics'
import { countsTowardBookingsAndCovers } from './reservationHostStatus'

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
