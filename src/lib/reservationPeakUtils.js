import {
  countsTowardBookingsAndCovers,
  isUpcomingReservationStatus,
  normalizeReservationStatus,
} from './reservationHostStatus'
import { SERVICE_DAY_CUTOFF_MINUTES } from './serviceDayUtils'
import { normalizeTimeValue } from './timeFormatUtils'
import { t } from '../i18n/i18n'

/**
 * Reservation peak for the Today card (Platon, 2026-12-19): when does the
 * biggest volume arrive, counting arrivals that fall within about
 * 15 minutes of each other?
 *
 * That is a rolling 30-minute window (±15 around the rush), never fixed
 * clock buckets: 20:52 and 21:07 are the same rush and must not split
 * across a :00 boundary. The window with the most guests wins (guests are
 * the kitchen/host load); ties break by most bookings, then earliest.
 *
 * Only upcoming expected arrivals count: not cancelled / no-show /
 * rejected (Package F definition), and not people already here (seated,
 * waiting/arrived, walk-in, checked out). Totals elsewhere keep using
 * countsTowardBookingsAndCovers — this helper never redefines them.
 *
 * Service-day aware: an arrival at 00:30 on the calendar day after the
 * service day belongs to the service evening and sorts AFTER 23:xx, not
 * before it. An early-morning time dated the service day itself belongs
 * to the previous night and is excluded.
 */

export const RESERVATION_PEAK_WINDOW_MINUTES = 30

function dateKeyToUtcDays(dateKey) {
  const match = `${dateKey ?? ''}`.trim().match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!match) return null
  const [, year, month, day] = match.map(Number)
  return Math.floor(Date.UTC(year, month - 1, day) / 86400000)
}

function reservationDateKey(reservation) {
  const raw = `${reservation?.date ?? reservation?.reservation_date ?? ''}`.trim()
  return raw ? raw.slice(0, 10) : ''
}

function reservationTimeLabel(reservation) {
  return normalizeTimeValue(reservation?.time ?? reservation?.reservation_time)
}

function reservationGuests(reservation) {
  const guests = Number(reservation?.guests ?? reservation?.party_size ?? reservation?.partySize)
  return Number.isFinite(guests) && guests > 0 ? guests : 0
}

/**
 * Minutes on the service-day clock: evening times as-is, after-midnight
 * arrivals (next calendar date, before the 05:00 cutoff) as 1440+time.
 * Returns null when the reservation does not belong to this service day.
 */
export function reservationServiceMinutes(reservation, serviceDayKey = '') {
  const timeLabel = reservationTimeLabel(reservation)
  if (!timeLabel) return null
  const [hours, minutes] = timeLabel.split(':').map(Number)
  const clockMinutes = hours * 60 + minutes
  const dateKey = reservationDateKey(reservation)
  const serviceDays = dateKeyToUtcDays(serviceDayKey)
  const reservationDays = dateKeyToUtcDays(dateKey)

  if (serviceDays === null || reservationDays === null) {
    // No dates to compare: an early-morning time is after midnight of the
    // service evening, so it sorts after 23:xx.
    return clockMinutes < SERVICE_DAY_CUTOFF_MINUTES ? clockMinutes + 1440 : clockMinutes
  }

  const dayDiff = reservationDays - serviceDays
  if (dayDiff === 0) {
    // Dated the service day: evening times belong to this service; an
    // early-morning time that day was the previous night.
    return clockMinutes >= SERVICE_DAY_CUTOFF_MINUTES ? clockMinutes : null
  }
  if (dayDiff === 1 && clockMinutes < SERVICE_DAY_CUTOFF_MINUTES) {
    return clockMinutes + 1440
  }
  return null
}

function nowServiceMinutes({ nowMinutes = null, isNightService = null } = {}) {
  if (!Number.isFinite(nowMinutes)) return null
  const night = isNightService ?? (nowMinutes < SERVICE_DAY_CUTOFF_MINUTES)
  return night && nowMinutes < SERVICE_DAY_CUTOFF_MINUTES
    ? nowMinutes + 1440
    : nowMinutes
}

function isExpectedArrival(reservation) {
  if (!countsTowardBookingsAndCovers(reservation)) return false
  const status = normalizeReservationStatus(reservation?.status)
  // Upcoming group minus Waiting: Waiting means the guest has arrived.
  return isUpcomingReservationStatus(status) && status !== 'Waiting'
}

/**
 * Upcoming expected arrivals for the service day, earliest first.
 * Each entry: { reservation, timeLabel, serviceMinutes, guests }.
 */
export function resolveUpcomingReservationArrivals(reservations = [], {
  serviceDayKey = '',
  nowMinutes = null,
  isNightService = null,
} = {}) {
  const now = nowServiceMinutes({ nowMinutes, isNightService })
  return (reservations ?? [])
    .filter(isExpectedArrival)
    .map((reservation) => ({
      reservation,
      timeLabel: reservationTimeLabel(reservation),
      serviceMinutes: reservationServiceMinutes(reservation, serviceDayKey),
      guests: reservationGuests(reservation),
    }))
    .filter((arrival) => arrival.serviceMinutes !== null)
    .filter((arrival) => now === null || arrival.serviceMinutes >= now)
    .sort((left, right) => (
      left.serviceMinutes - right.serviceMinutes
      || `${left.reservation?.id ?? ''}`.localeCompare(`${right.reservation?.id ?? ''}`)
    ))
}

/**
 * The busiest rolling 30-minute arrival window, or null when nothing is
 * still expected. A single upcoming booking is its own peak — simple and
 * consistent, and it tells the host when to be ready.
 *
 * Returns { startTime, endTime, bookings, guests, nextTime,
 * nextReservation, upcomingCount } with actual first–last arrival times.
 */
export function buildReservationPeak(reservations = [], options = {}) {
  const arrivals = resolveUpcomingReservationArrivals(reservations, options)
  if (arrivals.length === 0) return null

  let best = null
  arrivals.forEach((start, startIndex) => {
    const windowArrivals = []
    for (let index = startIndex; index < arrivals.length; index += 1) {
      const arrival = arrivals[index]
      if (arrival.serviceMinutes - start.serviceMinutes > RESERVATION_PEAK_WINDOW_MINUTES) break
      windowArrivals.push(arrival)
    }
    const candidate = {
      startMinutes: start.serviceMinutes,
      endMinutes: windowArrivals[windowArrivals.length - 1].serviceMinutes,
      startTime: start.timeLabel,
      endTime: windowArrivals[windowArrivals.length - 1].timeLabel,
      bookings: windowArrivals.length,
      guests: windowArrivals.reduce((sum, arrival) => sum + arrival.guests, 0),
    }
    if (
      !best
      || candidate.guests > best.guests
      || (candidate.guests === best.guests && candidate.bookings > best.bookings)
      || (candidate.guests === best.guests
        && candidate.bookings === best.bookings
        && candidate.startMinutes < best.startMinutes)
    ) {
      best = candidate
    }
  })

  return {
    ...best,
    nextTime: arrivals[0].timeLabel,
    nextReservation: arrivals[0].reservation,
    upcomingCount: arrivals.length,
  }
}

/** «Αιχμή 20:45–21:10 · 9 κρατήσεις · 28 άτομα» / "Peak 20:45–21:10 · 9 bookings · 28 guests". */
export function formatReservationPeakLine(peak) {
  if (!peak?.startTime) return ''
  const windowLabel = peak.endTime && peak.endTime !== peak.startTime
    ? `${peak.startTime}–${peak.endTime}`
    : peak.startTime
  return [
    t('Peak {{window}}', { window: windowLabel }),
    t('{{count}} booking', { count: Number(peak.bookings) || 0 }),
    Number(peak.guests) > 0 ? t('{{count}} guest', { count: Number(peak.guests) }) : '',
  ].filter(Boolean).join(' · ')
}

/** «Επόμενη κράτηση 19:30» / "Next booking 19:30". */
export function formatNextBookingLine(timeLabel) {
  const time = normalizeTimeValue(timeLabel)
  return time ? t('Next booking {{time}}', { time }) : ''
}
