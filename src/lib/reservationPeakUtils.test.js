import { describe, expect, it } from 'vitest'
import {
  buildReservationPeak,
  formatNextBookingLine,
  formatReservationPeakLine,
  resolveUpcomingReservationArrivals,
} from './reservationPeakUtils'

const SERVICE_DAY = '2026-12-18' // Friday
const NEXT_DAY = '2026-12-19'

const booking = (time, guests = 2, extra = {}) => ({
  id: `${time}-${guests}-${extra.status ?? 'Confirmed'}-${extra.date ?? SERVICE_DAY}`,
  date: SERVICE_DAY,
  time,
  status: 'Confirmed',
  guests,
  ...extra,
})

const evening = { serviceDayKey: SERVICE_DAY, nowMinutes: 18 * 60, isNightService: false }

describe('buildReservationPeak', () => {
  it('finds the busiest rolling 30-minute window with actual first–last times', () => {
    const peak = buildReservationPeak([
      booking('19:30', 2),
      booking('20:45', 4),
      booking('20:52', 6),
      booking('21:00', 4),
      booking('21:10', 8),
      booking('21:15', 6), // 30 min after 20:45: inside the window
      booking('21:16', 2), // outside it
      booking('22:30', 2),
    ], evening)

    expect(peak).toMatchObject({
      startTime: '20:45',
      endTime: '21:15',
      bookings: 5,
      guests: 28,
      nextTime: '19:30',
      upcomingCount: 8,
    })
  })

  it('rolling window beats fixed clock buckets: 20:52 and 21:07 are one rush', () => {
    const peak = buildReservationPeak([
      booking('20:10', 4),
      booking('20:20', 4),
      booking('20:52', 6),
      booking('21:07', 6),
      booking('21:20', 4),
    ], evening)

    // Fixed :00/:30 buckets would split 20:52 from 21:07 and pick 20:10.
    expect(peak).toMatchObject({
      startTime: '20:52',
      endTime: '21:20',
      bookings: 3,
      guests: 16,
    })
  })

  it('most guests wins; ties break by most bookings, then earliest', () => {
    const byBookings = buildReservationPeak([
      booking('19:00', 10),
      booking('20:00', 4),
      booking('20:10', 3),
      booking('20:20', 3),
    ], evening)
    expect(byBookings).toMatchObject({ startTime: '20:00', bookings: 3, guests: 10 })

    const earliest = buildReservationPeak([
      booking('21:00', 5),
      booking('21:10', 5),
      booking('19:00', 5),
      booking('19:10', 5),
    ], evening)
    expect(earliest).toMatchObject({ startTime: '19:00', bookings: 2, guests: 10 })
  })

  it('excludes cancelled, no-show, rejected, seated, waiting and checked out', () => {
    const peak = buildReservationPeak([
      booking('20:00', 20, { status: 'Cancelled' }),
      booking('20:05', 20, { status: 'Not Shown' }),
      booking('20:10', 20, { status: 'Rejected' }),
      booking('20:15', 20, { status: 'Checked In' }),
      booking('20:20', 20, { status: 'Checked In (Partial)' }),
      booking('20:25', 20, { status: 'Waiting' }),
      booking('20:30', 20, { status: 'Walk In' }),
      booking('20:35', 20, { status: 'Checked Out' }),
      booking('21:00', 4, { status: 'Pending' }),
      booking('21:10', 4, { status: 'Not Confirmed' }),
      booking('21:20', 4, { status: 'Late Booking' }),
    ], evening)

    expect(peak).toMatchObject({
      startTime: '21:00',
      endTime: '21:20',
      bookings: 3,
      guests: 12,
      nextTime: '21:00',
    })
  })

  it('ignores arrivals whose time has already passed', () => {
    const peak = buildReservationPeak([
      booking('17:00', 20),
      booking('19:30', 2),
      booking('20:00', 4),
    ], evening)

    expect(peak).toMatchObject({ nextTime: '19:30', startTime: '19:30', guests: 6 })
  })

  it('after-midnight arrivals sort after 23:xx on the service evening', () => {
    const peak = buildReservationPeak([
      booking('00:20', 6, { date: NEXT_DAY }),
      booking('23:50', 6),
      booking('00:05', 6, { date: NEXT_DAY }),
      booking('22:00', 2),
    ], { serviceDayKey: SERVICE_DAY, nowMinutes: 21 * 60, isNightService: false })

    expect(peak).toMatchObject({
      startTime: '23:50',
      endTime: '00:20',
      bookings: 3,
      guests: 18,
      nextTime: '22:00',
    })
  })

  it('at 02:04 the next arrival is the 02:30 booking, not tonight 19:30', () => {
    const arrivals = resolveUpcomingReservationArrivals([
      booking('19:30', 2),
      booking('23:45', 4),
      booking('02:30', 4, { date: NEXT_DAY }),
      booking('01:00', 4, { date: NEXT_DAY }),
    ], { serviceDayKey: SERVICE_DAY, nowMinutes: 2 * 60 + 4, isNightService: true })

    expect(arrivals.map((arrival) => arrival.timeLabel)).toEqual(['02:30'])
  })

  it('early-morning time dated the service day belongs to the previous night', () => {
    const peak = buildReservationPeak([
      booking('00:30', 20),
      booking('20:00', 4),
    ], evening)

    expect(peak).toMatchObject({ startTime: '20:00', guests: 4, upcomingCount: 1 })
  })

  it('empty and single upcoming bookings', () => {
    expect(buildReservationPeak([], evening)).toBeNull()
    expect(buildReservationPeak([booking('20:00', 4, { status: 'Cancelled' })], evening)).toBeNull()

    const single = buildReservationPeak([booking('20:45', 4)], evening)
    expect(single).toMatchObject({
      startTime: '20:45',
      endTime: '20:45',
      bookings: 1,
      guests: 4,
      nextTime: '20:45',
    })
    expect(formatReservationPeakLine(single)).toBe('Peak 20:45 · 1 booking · 4 guests')
  })

  it('formats the peak and next lines in English with correct plurals', () => {
    expect(formatReservationPeakLine({
      startTime: '20:45', endTime: '21:10', bookings: 9, guests: 28,
    })).toBe('Peak 20:45–21:10 · 9 bookings · 28 guests')
    expect(formatNextBookingLine('19:30')).toBe('Next booking 19:30')
    expect(formatNextBookingLine('')).toBe('')
    expect(formatReservationPeakLine(null)).toBe('')
  })
})
