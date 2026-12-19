import { t, uiLocale } from '../i18n/i18n'
import { formatTime24, formatTimeRange24, normalizeTimeValue } from './timeFormatUtils'
import { calculateShiftDurationHours, parseTimeToMinutes } from './shiftHoursUtils'
import { getCurrentDateKey } from './currentDateUtils'
import { getWeekDateKeys } from './weekUtils'
import { getWorkspaceNowMinutes } from './employeeTodayStatusUtils'
import { classifyShiftObjectNow, selectServiceDayShifts } from './shiftActiveUtils'
import {
  countsTowardBookingsAndCovers,
  isOperationalReservation,
  isReservationInHouseStatus,
  normalizeReservationStatus,
} from './reservationHostStatus'

function normalizeDate(value) {
  if (!value) return ''
  const raw = `${value}`.trim()
  if (!raw) return ''
  if (raw.includes('T')) return raw.split('T')[0]
  return raw.slice(0, 10)
}

export function isModuleUnavailableMessage(message) {
  const lower = `${message ?? ''}`.toLowerCase()
  return lower.includes('not ready')
    || lower.includes('does not exist')
    || lower.includes('could not find the table')
}

/** Dashboard metrics always use draft shifts — never published snapshots. */
export function resolveLiveDraftShiftsForDashboard(draftShifts = []) {
  return Array.isArray(draftShifts) ? draftShifts : []
}

/** Same week-level draft filter used by the scheduler visibleWeekShifts. */
export function resolveLiveDraftShiftsForWeek(draftShifts = [], weekStartDate = '') {
  const normalizedWeekStart = `${weekStartDate ?? ''}`.trim()
  if (!normalizedWeekStart) return []

  const weekKeySet = new Set(getWeekDateKeys(normalizedWeekStart))
  return resolveLiveDraftShiftsForDashboard(
    (draftShifts ?? []).filter((shift) => weekKeySet.has(normalizeDate(shift.date))),
  )
}

export function resolveLiveDraftCapacitiesForWeek(
  draftCapacities = [],
  weekStartDate = '',
  { useSchedulerSource = false } = {},
) {
  if (useSchedulerSource) {
    return Array.isArray(draftCapacities) ? draftCapacities : []
  }

  const normalizedWeekStart = `${weekStartDate ?? ''}`.trim()
  if (!normalizedWeekStart) return []

  const weekKeySet = new Set(getWeekDateKeys(normalizedWeekStart))
  return (draftCapacities ?? []).filter((item) => weekKeySet.has(normalizeDate(item.shiftDate)))
}

function resolvePublishedShiftEmployeeName(shift, employee) {
  const joinedEmployee = Array.isArray(shift.employees) ? shift.employees[0] : shift.employees

  return `${employee?.name
    ?? joinedEmployee?.full_name
    ?? joinedEmployee?.name
    ?? shift.employeeName
    ?? ''}`.trim()
}

function resolveEmployeeShiftMember(shift, employeesById) {
  const employee = employeesById.get(String(shift.employeeId))
  const name = resolvePublishedShiftEmployeeName(shift, employee)
  const position = `${employee?.position ?? shift.role ?? ''}`.trim()
  const department = `${shift.area ?? ''}`.trim()
  const startTimeLabel = formatTime24(normalizeTimeValue(shift.startTime))
  const endTimeLabel = formatTime24(normalizeTimeValue(shift.endTime))

  return {
    shiftId: String(shift.id),
    name,
    position,
    department,
    startTime: shift.startTime,
    endTime: shift.endTime,
    startTimeLabel,
    endTimeLabel,
  }
}

/**
 * Live floor manager view — published shifts only, never draft assignments.
 *
 * todayKey is the SERVICE day shown on Today (before the 05:00 cutoff that
 * is yesterday's service); calendarDayKey is the real calendar date of now,
 * used only to decide who is actually working at this moment. Three states
 * stay distinct: unpublished / published with no shifts / nobody on now.
 */
export function buildLiveFloorState({
  publishedShifts = [],
  isWeekPublished = false,
  employees = [],
  todayKey = getCurrentDateKey(),
  calendarDayKey = '',
  now = new Date(),
  timeZone = '',
} = {}) {
  const calendarKey = calendarDayKey || todayKey
  const nowMinutes = getWorkspaceNowMinutes(now, timeZone).minutes
    ?? (now.getHours() * 60 + now.getMinutes())
  const serviceDayShifts = selectServiceDayShifts(publishedShifts ?? [], {
    serviceDayKey: todayKey,
    todayKey: calendarKey,
    nowMinutes,
  })
  const employeesById = new Map(employees.map((employee) => [String(employee.id), employee]))
  const onShift = []
  const seenOnShift = new Set()
  const scheduledEmployeeIds = new Set()
  let nextStartMinutes = null
  let nextStartShiftIds = []

  serviceDayShifts.forEach((shift) => {
    if (!shift.employeeId) return
    scheduledEmployeeIds.add(String(shift.employeeId))

    const classification = classifyShiftObjectNow(shift, {
      todayKey: calendarKey,
      nowMinutes,
    })

    if (classification === 'active') {
      const shiftId = String(shift.id)
      if (seenOnShift.has(shiftId)) return
      seenOnShift.add(shiftId)
      onShift.push(resolveEmployeeShiftMember(shift, employeesById))
      return
    }

    if (classification === 'upcoming') {
      const startMinutes = parseTimeToMinutes(shift.startTime)
      if (startMinutes === null) return
      if (nextStartMinutes === null || startMinutes < nextStartMinutes) {
        nextStartMinutes = startMinutes
        nextStartShiftIds = [String(shift.id)]
      } else if (startMinutes === nextStartMinutes) {
        nextStartShiftIds.push(String(shift.id))
      }
    }
  })

  onShift.sort((left, right) => (
    (parseTimeToMinutes(left.startTime) ?? 0) - (parseTimeToMinutes(right.startTime) ?? 0)
  ))

  const nextShiftStartLabel = nextStartMinutes !== null
    ? formatTime24(`${String(Math.floor(nextStartMinutes / 60)).padStart(2, '0')}:${String(nextStartMinutes % 60).padStart(2, '0')}`)
    : null
  const nextShiftIdSet = new Set(nextStartShiftIds)
  const nextShifts = serviceDayShifts
    .filter((shift) => shift.employeeId && nextShiftIdSet.has(String(shift.id)))
    .map((shift) => resolveEmployeeShiftMember(shift, employeesById))

  const base = {
    eyebrow: t("Live floor"),
    heading: t("Staff on shift"),
    onShift,
    onShiftCount: onShift.length,
    nextShiftStartLabel,
    nextShifts,
    scheduledTodayCount: scheduledEmployeeIds.size,
    hasShiftsToday: serviceDayShifts.some((shift) => shift.employeeId),
  }

  if (!isWeekPublished && onShift.length === 0) {
    return {
      ...base,
      state: 'unpublished',
      title: t("No published schedule"),
      message: t("Publish today's schedule to monitor live operations."),
      onShift: [],
      onShiftCount: 0,
      nextShiftStartLabel: null,
      nextShifts: [],
    }
  }

  if (onShift.length > 0) {
    // Keep the next start while people are working, so Team › Today does not
    // say "No more shifts today" at 16:00 when the evening starts at 16:30.
    return {
      ...base,
      state: 'live',
      eyebrow: t("LIVE FLOOR"),
      title: t("LIVE FLOOR"),
      message: '',
    }
  }

  if (!base.hasShiftsToday) {
    return {
      ...base,
      state: 'idle',
      title: t("No shifts scheduled today"),
      message: t("No shifts scheduled today."),
    }
  }

  return {
    ...base,
    state: 'idle',
    title: t("No active shift"),
    message: nextShiftStartLabel
      ? t('Next shift starts at {{time}}', { time: nextShiftStartLabel })
      : t("No more shifts scheduled today."),
  }
}

export function buildTodayTimeline({
  shifts = [],
  employees = [],
  todayKey = getCurrentDateKey(),
  calendarDayKey = '',
  nowMinutes = null,
} = {}) {
  const todayShifts = selectServiceDayShifts(shifts ?? [], {
    serviceDayKey: todayKey,
    todayKey: calendarDayKey || todayKey,
    nowMinutes,
  })
  const employeesById = new Map(
    (employees ?? []).map((employee) => [String(employee.id), employee]),
  )

  const events = []

  todayShifts.forEach((shift) => {
    const startTime = normalizeTimeValue(shift.startTime)
    const endTime = normalizeTimeValue(shift.endTime)
    if (!startTime) return

    const member = resolveEmployeeShiftMember(shift, employeesById)
    const employeeName = member.name
    const role = `${shift.role ?? member.position ?? ''}`.trim()
    const area = `${shift.area ?? member.department ?? ''}`.trim()
    const timeRange = formatTimeRange24(startTime, endTime, '-')

    let title = t('Shift')
    let note = ''

    if (employeeName) {
      title = employeeName
      note = role || area
    } else if (role) {
      title = role
      note = area
    } else if (area) {
      title = area
    }

    events.push({
      key: `shift:${shift.id ?? `${startTime}:${shift.employeeId ?? 'open'}`}`,
      time: startTime,
      timeLabel: formatTime24(startTime),
      title,
      note,
      timeRange,
      endTime,
      endTimeLabel: formatTime24(endTime),
      area,
      role,
      date: normalizeDate(shift.date),
      type: 'shift',
    })
  })

  events.sort((left, right) => (
    (parseTimeToMinutes(left.time) ?? 0) - (parseTimeToMinutes(right.time) ?? 0)
  ))

  return events
}

export function buildTodayCommandTimeline({
  shifts = [],
  employees = [],
  reservations = [],
  todayKey = getCurrentDateKey(),
  calendarDayKey = '',
  nowMinutes = null,
  reservationsConnected = false,
} = {}) {
  const events = buildTodayTimeline({ shifts, employees, todayKey, calendarDayKey, nowMinutes })

  if (reservationsConnected) {
    getOperationalTodayReservations(reservations, todayKey).forEach((reservation) => {
      const time = normalizeTimeValue(reservation.time)
      if (!time) return

      const guestName = `${reservation.guestName ?? t('Guest')}`.trim() || t('Guest')
      const guests = Number(reservation.guests)
      const guestNote = Number.isFinite(guests) && guests > 0 ? t('{{count}} guest', { count: guests }) : ''
      const tableNumber = `${reservation.tableNumber ?? ''}`.trim()
      const tableNote = tableNumber ? t('Table {{table}}', { table: tableNumber }) : ''

      events.push({
        key: `reservation:${reservation.id ?? `${guestName}-${time}`}`,
        time,
        timeLabel: formatTime24(time),
        title: guestName,
        guestName,
        guests: Number.isFinite(guests) ? guests : null,
        tableNumber,
        reservationStatus: reservation.status ?? '',
        note: [guestNote, tableNote].filter(Boolean).join(' · '),
        type: 'reservation',
      })
    })
  }

  return events.sort((left, right) => (
    (parseTimeToMinutes(left.time) ?? 0) - (parseTimeToMinutes(right.time) ?? 0)
  ))
}

// Bookings/guests definition lives in reservationHostStatus
// (countsTowardBookingsAndCovers) so Today, Reservations and Insights agree.
export function countsTowardTodayBookings(reservation) {
  return countsTowardBookingsAndCovers(reservation)
}

export function buildTodayReservationsSummary(reservations = [], todayKey = getCurrentDateKey()) {
  const todayReservations = getTodayReservations(reservations, todayKey).filter(countsTowardTodayBookings)
  const tableNumbers = new Set()
  let guests = 0

  todayReservations.forEach((reservation) => {
    const partySize = Number(reservation.guests)
    if (Number.isFinite(partySize) && partySize > 0) {
      guests += partySize
    }

    const tableNumber = `${reservation.tableNumber ?? ''}`.trim()
    if (tableNumber) {
      tableNumbers.add(tableNumber.toLowerCase())
    }
  })

  return {
    bookings: todayReservations.length,
    tables: tableNumbers.size,
    guests,
  }
}

export function countTodayReservations(reservations = [], todayKey = getCurrentDateKey()) {
  return buildTodayReservationsSummary(reservations, todayKey).bookings
}

export function getTodayReservations(reservations = [], todayKey = getCurrentDateKey()) {
  return reservations
    .filter((reservation) => {
      const raw = reservation?.date ?? reservation?.reservation_date ?? ''
      return normalizeDate(raw) === todayKey
    })
    .sort((left, right) => (
      (parseTimeToMinutes(left.time ?? left.reservation_time) ?? 0)
        - (parseTimeToMinutes(right.time ?? right.reservation_time) ?? 0)
    ))
}

export function getOperationalTodayReservations(reservations = [], todayKey = getCurrentDateKey()) {
  return getTodayReservations(reservations, todayKey).filter(isOperationalReservation)
}

export function countLowStockAlerts(inventoryItems = []) {
  return inventoryItems.filter((item) => (
    item.status === 'Low Stock' || item.status === 'Out of Stock'
  )).length
}

export function getLowStockAlertItems(inventoryItems = [], limit = 5) {
  return inventoryItems
    .filter((item) => item.status === 'Low Stock' || item.status === 'Out of Stock')
    .sort((left, right) => {
      if (left.status === right.status) {
        return `${left.name ?? ''}`.localeCompare(`${right.name ?? ''}`)
      }
      return left.status === 'Out of Stock' ? -1 : 1
    })
    .slice(0, limit)
    .map((item) => ({
      id: String(item.id),
      name: `${item.itemName ?? item.name ?? item.item_name ?? ''}`.trim() || t('Item'),
      status: item.status,
      severity: item.status === 'Out of Stock' ? 'critical' : 'low',
      quantity: item.quantity,
      unit: item.unit,
    }))
}

export function buildDashboardIssuesSummary(snapshot = {}) {
  const issueCount = Number(snapshot.issues) || 0

  if (issueCount === 0) {
    return {
      count: 0,
      severity: 'info',
      title: t("All clear"),
      message: '',
      tone: 'ready',
    }
  }

  const severity = issueCount >= 3 ? 'critical' : 'warning'

  return {
    count: issueCount,
    severity,
    title: issueCount === 1 ? '1 issue needs attention' : `${issueCount} issues need attention`,
    message: severity === 'critical' ? t("Act now.") : t("Review schedule."),
    tone: 'attention',
  }
}

export function buildExecutiveLabourSummary({
  snapshot = {},
  todayShifts = [],
  employees = [],
} = {}) {
  const hoursLabel = `${snapshot.labourHoursLabel ?? '0'}`.trim() || '0'

  const hourlyRateByEmployeeId = new Map()
  employees.forEach((employee) => {
    const hourlyRate = resolveEmployeeHourlyRate(employee)
    if (hourlyRate !== null) {
      hourlyRateByEmployeeId.set(String(employee.id), hourlyRate)
    }
  })

  if (hourlyRateByEmployeeId.size === 0) {
    return {
      hoursLabel,
      costConnected: false,
      costDisplay: null,
      costHint: t("Labour Cost not connected"),
    }
  }

  let totalCost = 0
  let canCalculate = false
  const seenShiftIds = new Set()

  todayShifts.forEach((shift) => {
    const shiftId = String(shift.id)
    if (seenShiftIds.has(shiftId)) return
    seenShiftIds.add(shiftId)

    if (!shift.employeeId) return

    const hourlyRate = hourlyRateByEmployeeId.get(String(shift.employeeId))
    if (hourlyRate === undefined) return

    canCalculate = true
    totalCost += calculateShiftDurationHours(shift.startTime, shift.endTime) * hourlyRate
  })

  if (!canCalculate || totalCost <= 0) {
    return {
      hoursLabel,
      costConnected: false,
      costDisplay: null,
      costHint: t("Labour Cost not connected"),
    }
  }

  return {
    hoursLabel,
    costConnected: true,
    costDisplay: formatEuroAmount(totalCost),
    costHint: t("Today's Labour Cost"),
  }
}

function resolveEmployeeHourlyRate(employee) {
  const candidates = [
    employee?.hourlyRate,
    employee?.hourly_rate,
    employee?.hourlyWage,
    employee?.hourly_wage,
  ]

  for (const candidate of candidates) {
    const parsed = parsePositiveNumber(candidate)
    if (parsed !== null) return parsed
  }

  return null
}

function parsePositiveNumber(value) {
  if (value === null || value === undefined || value === '') return null

  const trimmed = `${value}`.trim()
  if (!trimmed) return null

  const cleaned = trimmed.replace(/[€$,\s]/g, '')
  const parsed = Number(cleaned)
  if (!Number.isFinite(parsed) || parsed <= 0) return null

  return parsed
}

function formatEuroAmount(value) {
  const rounded = Math.round(value)
  return new Intl.NumberFormat(uiLocale('en-IE'), {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
  }).format(rounded)
}

export function buildBusinessHealthSummary({
  issuesSummary = {},
  stockAlerts = [],
  inventoryConnected = false,
} = {}) {
  const criticalStockCount = stockAlerts.filter((item) => item.severity === 'critical').length
  const hasScheduleCritical = issuesSummary.severity === 'critical'
  const hasScheduleWarning = issuesSummary.severity === 'warning'
  const hasStockAttention = inventoryConnected && stockAlerts.length > 0

  if (hasScheduleCritical || criticalStockCount > 0) {
    return {
      tone: 'critical',
      label: t('Critical'),
      icon: '✕',
      message: t("Immediate attention required."),
    }
  }

  if (hasScheduleWarning || hasStockAttention) {
    return {
      tone: 'attention',
      label: t('Attention'),
      icon: '⚠',
      message: t("Minor issues detected."),
    }
  }

  return {
    tone: 'healthy',
    label: t('Excellent'),
    icon: '✓',
    message: t("All systems operating normally."),
  }
}

function getMinutesUntilTimeLabel(timeLabel, now = new Date()) {
  const targetMinutes = parseTimeToMinutes(timeLabel)
  if (targetMinutes === null) return null

  const nowMinutes = now.getHours() * 60 + now.getMinutes()
  const diff = targetMinutes - nowMinutes
  return diff > 0 ? diff : null
}

export function buildDashboardContextMessage({
  snapshot = {},
  liveFloor = {},
  businessHealth = {},
  now = new Date(),
} = {}) {
  const issueCount = Number(snapshot.issues) || 0

  if (businessHealth.tone === 'critical') {
    return t("Immediate attention required before service.")
  }

  if (issueCount === 1) {
    return t("One issue needs your attention.")
  }

  if (issueCount > 1) {
    return t('{{count}} issue needs your attention.', { count: issueCount })
  }

  if (liveFloor.state === 'live' && liveFloor.onShiftCount > 0) {
    return liveFloor.onShiftCount === 1
      ? t("One team member is on the floor now.")
      : t('{{count}} team member is on the floor now.', { count: liveFloor.onShiftCount })
  }

  if (liveFloor.nextShiftStartLabel) {
    const minutesUntil = getMinutesUntilTimeLabel(liveFloor.nextShiftStartLabel, now)
    const hour = now.getHours()
    const eveningShift = hour >= 17

    if (minutesUntil !== null) {
      if (minutesUntil < 60) {
        return t('Next shift starts in {{count}} minute.', { count: minutesUntil })
      }

      const hoursUntil = Math.round(minutesUntil / 60)
      if (hoursUntil <= 6) {
        return eveningShift
          ? t("Tonight's shift starts in {{count}} hour.", { count: hoursUntil })
          : t('Next shift starts in {{count}} hour.', { count: hoursUntil })
      }
    }

    return t('Next shift starts at {{time}}.', { time: liveFloor.nextShiftStartLabel })
  }

  if (liveFloor.state === 'unpublished') {
    return t("Publish today's schedule to monitor live operations.")
  }

  return t("Everything is running smoothly today.")
}

function resolveVenueNowMinutes(now = new Date(), timeZone = '') {
  return getWorkspaceNowMinutes(now, timeZone).minutes
    ?? (now.getHours() * 60 + now.getMinutes())
}

function isNotYetArrivedReservation(reservation) {
  if (!isOperationalReservation(reservation)) return false
  const status = normalizeReservationStatus(reservation?.status)
  if (isReservationInHouseStatus(status) || status === 'Waiting') return false
  return true
}

function findNextNotYetArrivedReservation(reservations = [], nowMinutes = 0) {
  return reservations.find((reservation) => {
    if (!isNotYetArrivedReservation(reservation)) return false
    const minutes = parseTimeToMinutes(reservation.time)
    return minutes !== null && minutes >= nowMinutes
  }) ?? null
}

export function buildReservationsContextLine(
  reservations = [],
  todayKey = getCurrentDateKey(),
  now = new Date(),
  { timeZone = '' } = {},
) {
  const todayReservations = getOperationalTodayReservations(reservations, todayKey)

  if (todayReservations.length === 0) {
    return t("No reservations booked today.")
  }

  const nowMinutes = resolveVenueNowMinutes(now, timeZone)
  const upcoming = findNextNotYetArrivedReservation(todayReservations, nowMinutes)
    ?? todayReservations[todayReservations.length - 1]

  const timeLabel = formatTime24(normalizeTimeValue(upcoming.time))
  if (!timeLabel || !isNotYetArrivedReservation(upcoming)) {
    return `${todayReservations.length === 1 ? '1 reservation' : `${todayReservations.length} reservations`} booked today.`
  }

  return `Next reservation at ${timeLabel}.`
}

export function buildReservationsFooter(
  reservations = [],
  todayKey = getCurrentDateKey(),
  now = new Date(),
  { timeZone = '' } = {},
) {
  const todayReservations = getOperationalTodayReservations(reservations, todayKey)

  if (todayReservations.length === 0) {
    return { type: 'empty', message: t("No upcoming reservations.") }
  }

  const nowMinutes = resolveVenueNowMinutes(now, timeZone)
  const upcoming = findNextNotYetArrivedReservation(todayReservations, nowMinutes)

  if (!upcoming) {
    return { type: 'empty', message: t("No upcoming reservations.") }
  }

  const timeLabel = formatTime24(normalizeTimeValue(upcoming.time))
  if (!timeLabel) {
    return { type: 'empty', message: t("No upcoming reservations.") }
  }

  return { type: 'next', label: t("Next reservation"), time: timeLabel }
}

export function buildDashboardOperationalSummary({
  snapshot = {},
  reservationsSummary = {},
  reservationsConnected = false,
  stockAlerts = [],
  inventoryConnected = false,
  issuesSummary = {},
  liveFloor = {},
  now = new Date(),
} = {}) {
  const hour = now.getHours()
  const isEvening = hour >= 17
  const dayPart = isEvening ? t('Tonight') : t('Today')
  const scheduledStaff = Number(snapshot.scheduledStaff) || 0
  const bookings = reservationsConnected ? Number(reservationsSummary.bookings) || 0 : null
  const issueCount = Number(issuesSummary.count) || 0
  const stockCount = inventoryConnected ? stockAlerts.length : 0

  if (stockCount > 0) {
    return stockCount === 1
      ? t("One stock item requires attention before service.")
      : t('{{count}} stock item requires attention before service.', { count: stockCount })
  }

  if (issueCount > 0) {
    return issueCount === 1
      ? t("One issue needs attention before service.")
      : t('{{count}} issue needs attention before service.', { count: issueCount })
  }

  if (bookings !== null && scheduledStaff > 0) {
    const reservationLabel = t('{{count}} reservation', { count: bookings })
    const staffLabel = t('{{count}} employee scheduled', { count: scheduledStaff })
    return t('{{dayPart}} has {{reservations}} and {{staff}}.', { dayPart, reservations: reservationLabel, staff: staffLabel })
  }

  if (bookings !== null && bookings > 0) {
    const reservationLabel = t('{{count}} reservation', { count: bookings })
    return t('{{dayPart}} has {{reservations}}.', { dayPart, reservations: reservationLabel })
  }

  if (scheduledStaff > 0) {
    const staffLabel = t('{{count}} employee scheduled', { count: scheduledStaff })
    return t('{{dayPart}} has {{staff}}.', { dayPart, staff: staffLabel })
  }

  if (liveFloor.state === 'unpublished') {
    return t("Publish today's schedule to prepare for service.")
  }

  if (isEvening) {
    return t("Everything is ready for today's evening shift.")
  }

  return t("Everything is running smoothly today.")
}
