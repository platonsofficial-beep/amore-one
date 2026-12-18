import { getCurrentDateKey } from './currentDateUtils'
import { parseTimeToMinutes } from './shiftHoursUtils'
import {
  countsTowardBookingsAndCovers,
  getHostListGroupId,
  getHostStatusGroupId,
  getReservationDisplayStatus,
  isReservationInHouse,
  isReservationInHouseStatus,
  isReservationLate,
  isTerminalReservationStatus,
  isUpcomingReservationStatus,
  normalizeReservationStatus,
} from './reservationHostStatus'
import { t, uiLocale } from '../i18n/i18n'

export const WAITING_TOO_LONG_MINUTES = 15
export const TABLE_OCCUPIED_TOO_LONG_MINUTES = 120

export const HOST_ALERT_TYPES = {
  LATE: 'late',
  WAITING_LONG: 'waiting-long',
  OCCUPIED_LONG: 'occupied-long',
  STALE_SEATED: 'stale-seated',
  UNASSIGNED: 'unassigned',
  CAPACITY: 'capacity',
}

export function reservationDateKey(reservation, timeZone = '') {
  const rawText = `${reservation?.date ?? reservation?.reservation_date ?? ''}`.trim()
  if (timeZone && rawText.includes('T')) {
    const parsed = new Date(rawText)
    if (!Number.isNaN(parsed.getTime())) {
      return getCurrentDateKey(parsed, timeZone)
    }
  }
  return rawText.slice(0, 10)
}

export function formatStillSeatedReservationLabel(reservation, todayKey = '', timeZone = '') {
  const reservationDay = reservationDateKey(reservation, timeZone)
  const today = `${todayKey ?? ''}`.slice(0, 10)
  if (!reservationDay || !today || reservationDay >= today) return ''
  if (!isReservationInHouseStatus(reservation?.status)) return ''
  return t("still seated from {{date}}", { date: formatStaleSeatedDate(reservationDay) })
}

function reservationBelongsToDay(reservation, todayKey) {
  return reservationDateKey(reservation) === todayKey
}

function formatStaleSeatedDate(dateKey) {
  const [year, month, day] = `${dateKey ?? ''}`.split('-').map(Number)
  if (!year || !month || !day) return dateKey
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString(uiLocale('en-GB'), {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })
}

export function getReservationUpdatedAtMs(reservation) {
  const raw = reservation?.updatedAt ?? reservation?.updated_at
  if (!raw) return null

  const parsed = new Date(raw).getTime()
  return Number.isNaN(parsed) ? null : parsed
}

export function getMinutesSinceTimestamp(isoTimestamp, referenceDate = new Date()) {
  const ms = new Date(isoTimestamp).getTime()
  if (Number.isNaN(ms)) return null

  return Math.max(0, Math.floor((referenceDate.getTime() - ms) / 60000))
}

export function getReservationWaitingMinutes(reservation, nowMinutes, todayKey) {
  const status = normalizeReservationStatus(reservation?.status)
  if (status !== 'Waiting') return null
  if (!reservationBelongsToDay(reservation, todayKey)) return null

  const arrivalMinutes = parseTimeToMinutes(reservation?.time)
  if (arrivalMinutes === null) return null

  return Math.max(0, nowMinutes - arrivalMinutes)
}

export function getReservationOccupiedMinutes(reservation, referenceDate = new Date()) {
  if (!isReservationInHouseStatus(reservation?.status)) return null

  const updatedAtMs = getReservationUpdatedAtMs(reservation)
  if (updatedAtMs === null) return null

  return getMinutesSinceTimestamp(updatedAtMs, referenceDate)
}

export function getHostReservationAlertReasons(
  reservation,
  nowMinutes,
  todayKey,
  referenceDate = new Date(),
  options = {},
) {
  const {
    includeUnassigned = true,
    includeCapacity = true,
  } = options
  const reasons = []
  const status = normalizeReservationStatus(reservation?.status)

  if (isTerminalReservationStatus(status)) return reasons

  if (isReservationLate(reservation, nowMinutes, todayKey)) {
    const arrivalMinutes = parseTimeToMinutes(reservation?.time)
    // A manually-marked Late Booking whose time has not passed yet is late
    // with no minute count — never "late by 0 minutes" (Package F).
    const rawDelay = arrivalMinutes === null ? null : nowMinutes - arrivalMinutes
    reasons.push({
      type: HOST_ALERT_TYPES.LATE,
      tone: 'late',
      delayMinutes: rawDelay !== null && rawDelay > 0 ? rawDelay : null,
    })
  }

  const waitingMinutes = getReservationWaitingMinutes(reservation, nowMinutes, todayKey)
  if (waitingMinutes !== null && waitingMinutes >= WAITING_TOO_LONG_MINUTES) {
    reasons.push({
      type: HOST_ALERT_TYPES.WAITING_LONG,
      tone: 'waiting',
      delayMinutes: waitingMinutes,
    })
  }

  const reservationDay = reservationDateKey(reservation, options.timeZone)
  const isStaleSeated = Boolean(
    reservationDay
    && todayKey
    && reservationDay < todayKey
    && isReservationInHouseStatus(status),
  )

  if (isStaleSeated) {
    reasons.push({
      type: HOST_ALERT_TYPES.STALE_SEATED,
      tone: 'occupied',
      reservationDate: reservationDay,
    })
  } else {
    const occupiedMinutes = getReservationOccupiedMinutes(reservation, referenceDate)
    if (occupiedMinutes !== null && occupiedMinutes >= TABLE_OCCUPIED_TOO_LONG_MINUTES) {
      reasons.push({
        type: HOST_ALERT_TYPES.OCCUPIED_LONG,
        tone: 'occupied',
        delayMinutes: occupiedMinutes,
      })
    }
  }

  if (includeUnassigned && options.isUnassigned?.(reservation)) {
    reasons.push({
      type: HOST_ALERT_TYPES.UNASSIGNED,
      tone: 'unassigned',
    })
  }

  if (includeCapacity && options.hasCapacityWarning?.(reservation)) {
    reasons.push({
      type: HOST_ALERT_TYPES.CAPACITY,
      tone: 'capacity',
    })
  }

  return reasons
}

export function formatHostAlertLabel(reason, guestName = 'Guest') {
  const name = guestName || t("Guest")
  switch (reason.type) {
    case HOST_ALERT_TYPES.LATE:
      return reason.delayMinutes !== null && reason.delayMinutes > 0
        ? t("{{name}} is {{count}} min late", { name, count: reason.delayMinutes })
        : t("{{name}} is late", { name })
    case HOST_ALERT_TYPES.WAITING_LONG:
      return t("{{name}} waiting {{count}} min", { name, count: reason.delayMinutes })
    case HOST_ALERT_TYPES.OCCUPIED_LONG:
      return t("{{name}} seated {{count}} min", { name, count: reason.delayMinutes })
    case HOST_ALERT_TYPES.STALE_SEATED:
      return t("{{name}} still seated from {{date}}", { name, date: formatStaleSeatedDate(reason.reservationDate) })
    case HOST_ALERT_TYPES.UNASSIGNED:
      return t("{{name}} needs a table", { name })
    case HOST_ALERT_TYPES.CAPACITY:
      return t("{{name}} over table capacity", { name })
    default:
      return t("{{name}} needs attention", { name })
  }
}

export function buildHostReservationAlerts(
  reservations = [],
  nowMinutes,
  todayKey,
  referenceDate = new Date(),
  options = {},
) {
  const alerts = []

  reservations.forEach((reservation) => {
    const reasons = getHostReservationAlertReasons(
      reservation,
      nowMinutes,
      todayKey,
      referenceDate,
      options,
    )

    reasons.forEach((reason, index) => {
      const guestName = `${reservation?.guestName ?? ''}`.trim() || 'Guest'
      alerts.push({
        id: `alert-${reason.type}-${reservation.id}-${index}`,
        type: reason.type,
        tone: reason.tone,
        reservation,
        reservationId: reservation.id,
        reservationDate: reason.reservationDate ?? reservationDateKey(reservation, options.timeZone),
        label: formatHostAlertLabel(reason, guestName),
        delayMinutes: reason.delayMinutes ?? null,
        severity: reason.type === HOST_ALERT_TYPES.LATE ? 0 : 1,
      })
    })
  })

  return alerts.sort((left, right) => {
    const severityDiff = left.severity - right.severity
    if (severityDiff !== 0) return severityDiff

    const leftDelay = left.delayMinutes ?? 0
    const rightDelay = right.delayMinutes ?? 0
    return rightDelay - leftDelay
  })
}

export function buildDailyServiceSnapshot(
  reservations = [],
  nowMinutes,
  todayKey,
  referenceDate = new Date(),
) {
  let totalCovers = 0
  let bookings = 0
  let upcomingArrivals = 0
  let upcomingCovers = 0
  let seatedGuests = 0
  let seatedTables = 0
  let waitingGuests = 0
  let waitingCount = 0
  let lateCount = 0
  let lateGuests = 0
  let waitingLateCount = 0
  let waitingLateGuests = 0
  let completedTables = 0
  let completedCovers = 0
  let activeReservations = 0
  let unassignedTables = 0
  let walkIns = 0
  const occupiedTables = new Set()

  reservations.forEach((reservation) => {
    if (!reservationBelongsToDay(reservation, todayKey)) return

    const status = normalizeReservationStatus(reservation?.status)
    const guests = Number(reservation?.guests) || 0
    const arrivalMinutes = parseTimeToMinutes(reservation?.time)
    const groupId = getHostListGroupId(reservation)

    // Same bookings/covers definition as Today and Insights
    // (countsTowardBookingsAndCovers): Checked Out stays counted.
    if (countsTowardBookingsAndCovers(reservation)) {
      bookings += 1
      totalCovers += guests
    }

    if (!isTerminalReservationStatus(status)) {
      activeReservations += 1
    }

    if (status === 'Walk In') {
      walkIns += 1
    }

    if (isReservationInHouse(reservation)) {
      seatedGuests += guests
      seatedTables += 1
      const table = `${reservation.tableNumber ?? ''}`.trim()
      if (table) occupiedTables.add(table)
    }

    if (
      isUpcomingReservationStatus(status)
      && arrivalMinutes !== null
      && arrivalMinutes >= nowMinutes
    ) {
      upcomingArrivals += 1
      upcomingCovers += guests
    }

    if (status === 'Waiting') {
      waitingCount += 1
      waitingGuests += guests
    }

    const isLate = isReservationLate(reservation, nowMinutes, todayKey)
    if (isLate) {
      lateCount += 1
      lateGuests += guests
    }

    if (status === 'Waiting' || isLate) {
      waitingLateCount += 1
      waitingLateGuests += guests
    }

    if (status === 'Checked Out') {
      completedTables += 1
      completedCovers += guests
    }

    if (
      groupId === 'upcoming'
      && !`${reservation.tableNumber ?? ''}`.trim()
      && !isTerminalReservationStatus(status)
    ) {
      unassignedTables += 1
    }
  })

  let overallStatus = 'On track'
  let overallTone = 'calm'

  if (lateCount >= 3 || waitingLateCount >= 4) {
    overallStatus = 'Under pressure'
    overallTone = 'alert'
  } else if (waitingLateCount >= 1) {
    overallStatus = 'Attention needed'
    overallTone = 'watch'
  } else if (upcomingArrivals >= 4 || seatedTables >= 8) {
    overallStatus = 'Busy service'
    overallTone = 'active'
  } else if (activeReservations === 0) {
    overallStatus = 'Quiet service'
    overallTone = 'calm'
  }

  return {
    totalCovers,
    bookings,
    upcomingArrivals,
    upcomingCovers,
    seatedGuests,
    seatedTables,
    waitingGuests,
    waitingCount,
    lateCount,
    lateGuests,
    waitingLateCount,
    waitingLateGuests,
    completedTables,
    completedCovers,
    activeReservations,
    unassignedTables,
    walkIns,
    tableOccupancy: occupiedTables.size > 0 ? occupiedTables.size : null,
    overallStatus,
    overallTone,
    referenceDate,
  }
}

export function getServiceOrderRank(reservation, nowMinutes, todayKey) {
  const displayStatus = getReservationDisplayStatus(reservation, nowMinutes, todayKey)
  const status = normalizeReservationStatus(reservation?.status)
  const dateKey = `${reservation.date ?? ''}`.slice(0, 10)
  const groupId = getHostStatusGroupId(status)

  if (displayStatus === 'Late Booking') return 0
  if (status === 'Waiting') return 1
  if (groupId === 'in-house') return 2
  if (groupId === 'upcoming') return dateKey > todayKey ? 3.5 : 3
  if (groupId === 'completed') return 5
  if (groupId === 'problems') return 6
  return 4
}

export function getHostListEmptyState({
  filter = 'All',
  searchTerm = '',
  snapshot = null,
  isViewingToday = true,
} = {}) {
  const trimmedSearch = `${searchTerm ?? ''}`.trim()

  if (trimmedSearch) {
    return {
      title: t("No matching reservations"),
      copy: t("Try another guest name, phone number, or table."),
    }
  }

  if (filter === 'Problems') {
    return {
      title: t("No current problems"),
      copy: t("Late arrivals, long waits, and other issues will appear here when they need attention."),
    }
  }

  if (filter === 'Completed') {
    return {
      title: t("No completed reservations"),
      copy: isViewingToday
        ? t("Checked-out reservations will show here as service progresses.")
        : t("No completed reservations for this date."),
    }
  }

  if (filter === 'Arrived') {
    return {
      title: t("No arrived guests"),
      copy: isViewingToday
        ? t("Mark guests as arrived from Upcoming when they check in.")
        : t("No arrived reservations for this date."),
    }
  }

  if (filter === 'Seated' || filter === 'In House') {
    return {
      title: t("No guests seated"),
      copy: isViewingToday
        ? t("Seat an arrival from Upcoming when guests are ready.")
        : t("No in-house reservations for this date."),
    }
  }

  if (filter === 'Upcoming') {
    if (snapshot?.upcomingArrivals === 0 && isViewingToday) {
      return {
        title: t("No upcoming arrivals"),
        copy: snapshot?.completedTables > 0
          ? t("Service is winding down. Add a walk-in if more guests arrive.")
          : t("The board is clear for now. Add a reservation or walk-in when guests arrive."),
      }
    }

    return {
      title: t("No upcoming reservations"),
      copy: t("Future arrivals for this date will appear here."),
    }
  }

  if (snapshot?.activeReservations === 0) {
    return {
      title: isViewingToday ? t("Quiet service right now") : t("No reservations this day"),
      copy: isViewingToday
        ? t("No active reservations on the board. Tap + Reservation when guests arrive.")
        : t("Switch dates or add a reservation to plan service."),
    }
  }

  if (snapshot?.seatedTables > 0 && snapshot?.upcomingArrivals === 0 && isViewingToday) {
    return {
      title: t("No more arrivals scheduled"),
      copy: `${snapshot.seatedTables} table${snapshot.seatedTables === 1 ? '' : 's'} in service. Watch seated guests for turnover.`,
    }
  }

  return {
    title: t("No reservations in this view"),
    copy: t("Adjust filters or add a reservation to continue."),
  }
}

export function getTimelineEmptyState({
  snapshot = null,
  isViewingToday = true,
} = {}) {
  if (snapshot?.activeReservations === 0) {
    return {
      title: isViewingToday ? t("Quiet service period") : t("No service scheduled"),
      copy: isViewingToday
        ? t("No arrivals on the timeline. The floor is open for walk-ins.")
        : t("No reservations on this date."),
      className: 'reservations-empty-state-upcoming',
    }
  }

  if (snapshot?.upcomingArrivals === 0 && snapshot?.seatedTables > 0) {
    return {
      title: t("Arrival board clear"),
      copy: `${snapshot.seatedGuests} guest${snapshot.seatedGuests === 1 ? '' : 's'} currently seated.`,
      className: 'reservations-empty-state-upcoming',
    }
  }

  return {
    title: t("No upcoming reservations"),
    copy: t("Your arrival board is clear for the selected filters."),
    className: '',
  }
}
