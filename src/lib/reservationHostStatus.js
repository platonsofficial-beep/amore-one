import { needsVenueCallConfirm, guestCallHref } from './onlineBooking'
import { t, liveLabels } from '../i18n/i18n'
export const HOST_RESERVATION_STATUSES = [
  {
    id: 'Pending',
    label: 'Pending',
    icon: '◷',
    tone: 'pending',
    groupId: 'upcoming',
    pickerGroupId: 'upcoming',
  },
  {
    id: 'Waiting',
    // Stored as 'Waiting'; the host menu, floor plan and list call it Arrived.
    label: 'Arrived',
    icon: '◴',
    tone: 'waiting',
    groupId: 'upcoming',
    pickerGroupId: 'arrived',
  },
  {
    id: 'Not Confirmed',
    label: 'Unconfirmed',
    icon: '🕐',
    tone: 'not-confirmed',
    groupId: 'upcoming',
    pickerGroupId: 'upcoming',
    // Platon t447u: no longer offered in the picker; existing bookings still show it.
    hiddenInPicker: true,
  },
  {
    id: 'Confirmed',
    label: 'Confirmed',
    icon: '●',
    tone: 'confirmed',
    groupId: 'upcoming',
    pickerGroupId: 'upcoming',
  },
  {
    id: 'Late Booking',
    label: 'Late',
    icon: '☾',
    tone: 'late-booking',
    groupId: 'upcoming',
    pickerGroupId: 'upcoming',
  },
  {
    id: 'Checked In (Partial)',
    // No seated-guest count is stored, so the partial seat gets a short hint.
    label: 'Seated · partly',
    icon: '✓',
    tone: 'checked-in-partial',
    groupId: 'in-house',
    pickerGroupId: 'arrived',
  },
  {
    id: 'Checked In',
    label: 'Seated',
    icon: '🍽',
    tone: 'checked-in',
    groupId: 'in-house',
    pickerGroupId: 'arrived',
  },
  {
    id: 'Walk In',
    label: 'Walk-in',
    icon: '→',
    tone: 'walk-in',
    groupId: 'in-house',
    pickerGroupId: 'arrived',
  },
  {
    id: 'Checked Out',
    label: 'Finished',
    icon: '✓',
    tone: 'checked-out',
    groupId: 'completed',
    pickerGroupId: 'finished',
  },
  {
    id: 'Cancelled',
    label: 'Cancelled',
    icon: '⊗',
    tone: 'cancelled',
    groupId: 'problems',
    pickerGroupId: 'problems',
  },
  {
    id: 'Not Shown',
    label: 'No-show',
    icon: '◌',
    tone: 'not-shown',
    groupId: 'problems',
    pickerGroupId: 'problems',
  },
  {
    id: 'Rejected',
    label: 'Rejected',
    icon: '✕',
    tone: 'rejected',
    groupId: 'problems',
    pickerGroupId: 'problems',
  },
]

// Display groups for the status picker (Platon t447u). Logic groups
// (HOST_LIST_GROUP_DEFS / groupId) stay unchanged: Waiting still counts as
// "upcoming" for late flags, counts and sorting.
export const HOST_STATUS_PICKER_GROUP_DEFS = [
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'arrived', label: 'Arrived' },
  { id: 'finished', label: 'Finished' },
  { id: 'problems', label: 'Problems' },
]

export function getHostStatusPickerGroups() {
  return HOST_STATUS_PICKER_GROUP_DEFS.map((group) => ({
    ...group,
    statuses: HOST_RESERVATION_STATUSES.filter(
      (status) => status.pickerGroupId === group.id && !status.hiddenInPicker,
    ),
  }))
}

export const HOST_LIST_GROUP_DEFS = [
  {
    id: 'upcoming',
    label: 'Upcoming',
    tone: 'booked',
    icon: '◆',
  },
  {
    id: 'in-house',
    label: 'Seated',
    tone: 'in-house',
    icon: '●',
  },
  {
    id: 'completed',
    label: 'Finished',
    tone: 'completed',
    icon: '✓',
  },
  {
    id: 'problems',
    label: 'Problems',
    tone: 'cancelled',
    icon: '×',
  },
]

const LEGACY_STATUS_ALIASES = {
  Booked: 'Pending',
  Arrived: 'Waiting',
  Seated: 'Checked In',
  seated: 'Checked In',
  in_house: 'Checked In',
  checked_in: 'Checked In',
  Dining: 'Checked In',
  Completed: 'Checked Out',
  completed: 'Checked Out',
  finished: 'Checked Out',
  departed: 'Checked Out',
  closed: 'Checked Out',
  'No Show': 'Not Shown',
  pending: 'Pending',
  confirmed: 'Confirmed',
  cancelled: 'Cancelled',
}

const STATUS_BY_ID = Object.fromEntries(
  HOST_RESERVATION_STATUSES.map((entry) => [entry.id, entry]),
)

const UPCOMING_STATUS_IDS = new Set(
  HOST_RESERVATION_STATUSES.filter((entry) => entry.groupId === 'upcoming').map((entry) => entry.id),
)

const IN_HOUSE_STATUS_IDS = new Set(
  HOST_RESERVATION_STATUSES.filter((entry) => entry.groupId === 'in-house').map((entry) => entry.id),
)

const TERMINAL_STATUS_IDS = new Set(['Checked Out', 'Cancelled', 'Not Shown', 'Rejected'])

const TODAY_OPERATIONAL_EXCLUDED_STATUS_IDS = new Set([
  'Checked Out',
  'Cancelled',
  'Not Shown',
  'Rejected',
])

const FLOOR_OCCUPYING_STATUS_IDS = new Set([
  'Pending',
  'Waiting',
  'Not Confirmed',
  'Confirmed',
  'Late Booking',
  'Checked In (Partial)',
  'Checked In',
  'Walk In',
])

export function normalizeReservationStatus(status) {
  const raw = `${status || 'Pending'}`.trim()
  if (STATUS_BY_ID[raw]) return raw
  if (LEGACY_STATUS_ALIASES[raw]) return LEGACY_STATUS_ALIASES[raw]
  const folded = raw.toLowerCase()
  const alias = Object.entries(LEGACY_STATUS_ALIASES).find(([key]) => key.toLowerCase() === folded)
  if (alias) return alias[1]
  const canonical = HOST_RESERVATION_STATUSES.find((entry) => entry.id.toLowerCase() === folded)
  if (canonical) return canonical.id
  return 'Pending'
}

export function getHostStatusMeta(status) {
  const normalized = normalizeReservationStatus(status)
  const meta = STATUS_BY_ID[normalized] ?? STATUS_BY_ID.Pending
  // Label is display text (Pending, Seated, ...): localize here so every
  // surface that renders meta.label raw speaks the UI language. The stored
  // status id stays English.
  return { ...meta, label: t(meta.label) }
}

export function getHostStatusGroupId(status) {
  return getHostStatusMeta(status).groupId
}

export function getHostListGroupId(reservation) {
  return getHostStatusGroupId(reservation?.status)
}

export function isReservationCompletedStatus(status) {
  return getHostStatusGroupId(status) === 'completed'
}

export function groupHostListReservations(reservations) {
  const buckets = Object.fromEntries(
    HOST_LIST_GROUP_DEFS.map((group) => [group.id, []]),
  )

  reservations.forEach((reservation) => {
    const groupId = getHostListGroupId(reservation)
    buckets[groupId]?.push(reservation)
  })

  return HOST_LIST_GROUP_DEFS
    .map((group) => ({
      ...group,
      reservations: buckets[group.id] ?? [],
    }))
    .filter((group) => group.reservations.length > 0)
}

export function reservationOccupiesFloorTables(status) {
  return FLOOR_OCCUPYING_STATUS_IDS.has(normalizeReservationStatus(status))
}

export function isTerminalReservationStatus(status) {
  return TERMINAL_STATUS_IDS.has(normalizeReservationStatus(status))
}

export function isOperationalReservationStatus(status) {
  return !TODAY_OPERATIONAL_EXCLUDED_STATUS_IDS.has(normalizeReservationStatus(status))
}

export function isOperationalReservation(reservation) {
  return isOperationalReservationStatus(reservation?.status)
}

/**
 * The one bookings/guests/covers definition (Package F, 2026-12-18 audit).
 * A booking counts toward the day's bookings, guests and covers unless the
 * guest is not coming: Cancelled, Not Shown or Rejected. Checked Out
 * bookings DID come, so they stay in the count all day — Today, the
 * Reservations screens and Insights must all use this, never a local
 * status list. (isOperationalReservation above is a different question:
 * "still to serve", so it also drops Checked Out.)
 */
const NOT_COMING_STATUS_IDS = new Set(['Cancelled', 'Not Shown', 'Rejected'])

export function countsTowardBookingsAndCovers(reservation) {
  return !NOT_COMING_STATUS_IDS.has(normalizeReservationStatus(reservation?.status))
}

export function isNotComingReservationStatus(status) {
  return NOT_COMING_STATUS_IDS.has(normalizeReservationStatus(status))
}

export function isReservationInHouseStatus(status) {
  return IN_HOUSE_STATUS_IDS.has(normalizeReservationStatus(status))
}

export function isUpcomingReservationStatus(status) {
  return UPCOMING_STATUS_IDS.has(normalizeReservationStatus(status))
}

export function getReservationDisplayStatusTone(status) {
  return getHostStatusMeta(status).tone
}

export function getHostListStatusLabel(status) {
  return t(getHostStatusMeta(status).label)
}

const HOST_LIST_COMPACT_STATUS_LABELS = {
  Pending: 'Pending',
  Waiting: 'Arrived',
  'Not Confirmed': 'Unconfirmed',
  Confirmed: 'Confirmed',
  'Late Booking': 'Late',
  'Checked In (Partial)': 'Seated · partly',
  'Checked In': 'Seated',
  'Walk In': 'Walk-in',
  'Checked Out': 'Finished',
  Cancelled: 'Cancelled',
  'Not Shown': 'No-show',
  Rejected: 'Rejected',
}

/**
 * Partial seat count (Platon t453u). Returns null unless the reservation is
 * "Checked In (Partial)" with a valid count of 1..party-1.
 */
export function getPartialSeatCount(reservation) {
  if (normalizeReservationStatus(reservation?.status) !== 'Checked In (Partial)') return null
  const party = Number(reservation?.guests) || 0
  const seated = reservation?.seatedGuests
  if (seated === null || seated === undefined) return null
  const count = Math.trunc(Number(seated))
  if (!Number.isFinite(count) || count < 1 || count >= party) return null
  return { seated: count, party, remaining: party - count }
}

/** "Seated 2/4" when the count is known, otherwise "Seated · partly". */
export function formatPartialSeatLabel(reservation) {
  const count = getPartialSeatCount(reservation)
  return count ? t("Seated {{seated}}/{{party}}", { seated: count.seated, party: count.party }) : t("Seated · partly")
}

/** "2 to come" when the count is known, otherwise ''. */
export function formatPartialSeatRemaining(reservation) {
  const count = getPartialSeatCount(reservation)
  return count ? t("{{count}} to come", { count: count.remaining }) : ''
}

export function getHostListCompactStatusLabel(status) {
  const normalized = normalizeReservationStatus(status)
  return t(HOST_LIST_COMPACT_STATUS_LABELS[normalized] ?? getHostStatusMeta(normalized).label)
}

export function getReservationLateDelayMinutes(reservation, nowMinutes, todayKey) {
  if (`${reservation?.date ?? ''}`.slice(0, 10) !== `${todayKey ?? ''}`.slice(0, 10)) {
    return null
  }

  const arrivalMinutes = parseTimeToMinutes(reservation?.time)
  if (arrivalMinutes === null) return null

  const delay = nowMinutes - arrivalMinutes
  return delay > 0 ? delay : null
}

export function getHostListCompactStatusPresentation(
  reservation,
  nowMinutes,
  todayKey,
) {
  const displayStatus = getReservationDisplayStatus(reservation, nowMinutes, todayKey)
  const label = displayStatus === 'Checked In (Partial)'
    ? formatPartialSeatLabel(reservation)
    : getHostListCompactStatusLabel(displayStatus)

  if (displayStatus === 'Late Booking') {
    const delayMinutes = getReservationLateDelayMinutes(reservation, nowMinutes, todayKey)
    if (delayMinutes != null) {
      return {
        label: t("Late {{count}}m", { count: delayMinutes }),
        delayMinutes,
        severity: delayMinutes >= 20 ? 'severe' : 'mild',
      }
    }
  }

  return {
    label,
    delayMinutes: null,
    severity: null,
  }
}

const HOST_FLOOR_SELECTION_STATUS_LABELS = {
  'Checked In': 'Seated',
  'Checked In (Partial)': 'Seated · partly',
  'Walk In': 'Walk-in',
  'Not Shown': 'No-show',
  'Checked Out': 'Finished',
}

const HOST_FLOOR_SELECTION_STATUS_ICONS = {
  Pending: '⏳',
  Waiting: '👋',
  'Not Confirmed': '🕐',
  Confirmed: '✓',
  'Late Booking': '⏰',
  'Checked In': '🍽',
  'Checked In (Partial)': '🍽',
  'Walk In': '🍽',
  'Checked Out': '✓',
  Cancelled: '❌',
  'Not Shown': '⚠',
  Rejected: '❌',
}

export function getHostFloorSelectionStatusPresentation(
  reservation,
  nowMinutes,
  todayKey,
) {
  const displayStatus = getReservationDisplayStatus(reservation, nowMinutes, todayKey)
  const compact = getHostListCompactStatusPresentation(reservation, nowMinutes, todayKey)
  const tone = getHostStatusMeta(displayStatus).tone
  const icon = HOST_FLOOR_SELECTION_STATUS_ICONS[displayStatus] ?? '•'

  let label = t(HOST_FLOOR_SELECTION_STATUS_LABELS[displayStatus]
    ?? getHostListCompactStatusLabel(displayStatus))

  if (displayStatus === 'Late Booking') {
    label = compact.label
  }
  if (displayStatus === 'Checked In (Partial)') {
    label = formatPartialSeatLabel(reservation)
  }

  return {
    label,
    icon,
    tone,
    severity: compact.severity,
  }
}

export function getHostReservationStatusOptions() {
  return HOST_RESERVATION_STATUSES.map((entry) => ({
    value: entry.id,
    label: entry.label,
  }))
}

/** Simplified status menu for Host Station tablet list rows. */
export const HOST_STATION_STATUS_MENU_OPTIONS = liveLabels(() => ([
  { status: 'Pending', menuLabel: 'Pending' },
  { status: 'Confirmed', menuLabel: 'Confirmed' },
  { status: 'Waiting', menuLabel: 'Arrived' },
  { status: t("Checked In"), menuLabel: 'Seated' },
  { status: t("Checked Out"), menuLabel: 'Finished' },
  { status: t("Not Shown"), menuLabel: 'No-show' },
  { status: 'Cancelled', menuLabel: 'Cancelled' },
]))

export function getHostStationStatusMenuOptions() {
  return HOST_STATION_STATUS_MENU_OPTIONS.map((entry) => {
    const meta = getHostStatusMeta(entry.status)
    return {
      ...meta,
      status: entry.status,
      menuLabel: t(entry.menuLabel),
      label: t(entry.menuLabel),
    }
  })
}

export function isReservationLateByTime(reservation, nowMinutes, todayKey) {
  if (`${reservation?.date ?? ''}`.slice(0, 10) !== todayKey) return false

  const status = normalizeReservationStatus(reservation?.status)
  if (!UPCOMING_STATUS_IDS.has(status) || status === 'Late Booking') return false
  if (TERMINAL_STATUS_IDS.has(status) || IN_HOUSE_STATUS_IDS.has(status)) return false

  const minutes = parseTimeToMinutes(reservation?.time)
  return minutes !== null && minutes < nowMinutes
}

function parseTimeToMinutes(value) {
  const raw = `${value ?? ''}`.trim()
  if (!raw) return null

  const match = raw.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/)
  if (!match) return null

  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null

  return hours * 60 + minutes
}

export function getReservationDisplayStatus(reservation, nowMinutes, todayKey) {
  const status = normalizeReservationStatus(reservation?.status)
  if (status === 'Late Booking') return t("Late Booking")
  // An Arrived guest is already here: show Arrived, never Late (Platon t447u).
  // Late/waiting counts in the service snapshot are unchanged.
  if (status === 'Waiting') return status
  if (isReservationLateByTime(reservation, nowMinutes, todayKey)) return t("Late Booking")
  return status
}

export function isReservationLate(reservation, nowMinutes, todayKey) {
  const status = normalizeReservationStatus(reservation?.status)
  if (status === 'Late Booking') return true
  return isReservationLateByTime(reservation, nowMinutes, todayKey)
}

export function isReservationInHouse(reservation) {
  return isReservationInHouseStatus(reservation?.status)
}

export function isReservationWaiting(reservation, todayKey, nowMinutes) {
  const dateKey = `${reservation?.date ?? ''}`.slice(0, 10)
  if (dateKey !== todayKey) return false

  const status = normalizeReservationStatus(reservation?.status)
  if (status === 'Waiting') return true
  if (status === 'Confirmed') {
    const minutes = parseTimeToMinutes(reservation?.time)
    return minutes !== null && minutes <= nowMinutes
  }
  return false
}

export function getHostReservationVisualIndicator(reservation, nowMinutes, todayKey, options = {}) {
  if (options.needsCleaning) return 'cleaning'
  if (!reservation) return 'empty'

  const status = normalizeReservationStatus(reservation.status)
  if (status === 'Checked Out') return 'finished'
  if (!reservationOccupiesFloorTables(status)) return 'empty'

  if (['Checked In', 'Walk In', 'Checked In (Partial)'].includes(status)) return 'seated'
  if (status === 'Late Booking' || isReservationLateByTime(reservation, nowMinutes, todayKey)) return 'late'

  return 'confirmed'
}

export function getFloorTableVisualStatus(reservation, nowMinutes, todayKey, options = {}) {
  if (options.needsCleaning) return 'cleaning'
  if (!reservation) return 'available'

  const status = normalizeReservationStatus(reservation.status)
  if (!reservationOccupiesFloorTables(status)) return 'available'

  if (status === 'Checked In') return 'checked-in'
  if (status === 'Walk In') return 'checked-in'
  if (status === 'Checked In (Partial)') return 'checked-in-partial'
  if (status === 'Confirmed') return 'confirmed'
  if (status === 'Waiting') return 'arrived'
  if (status === 'Late Booking' || isReservationLateByTime(reservation, nowMinutes, todayKey)) {
    return 'arrived'
  }

  return 'booked'
}

export function getFloorTableStatusPriority(reservation) {
  const status = normalizeReservationStatus(reservation?.status)
  if (status === 'Checked In') return 6
  if (status === 'Walk In') return 6
  if (status === 'Checked In (Partial)') return 5
  if (status === 'Waiting') return 4
  if (status === 'Confirmed') return 3
  if (status === 'Late Booking') return 3
  return 2
}

export function getFloorAssignmentPriority(reservation) {
  return getFloorTableStatusPriority(reservation)
}

export function canMarkReservationArrived(reservation, nowMinutes, todayKey) {
  const status = normalizeReservationStatus(reservation?.status)
  if (status === 'Waiting') return false
  if (isReservationInHouseStatus(status)) return false
  if (TERMINAL_STATUS_IDS.has(status)) return false
  if (!isUpcomingReservationStatus(status) && status !== 'Late Booking') return false
  if (status === 'Late Booking' || isReservationLate(reservation, nowMinutes, todayKey)) return true
  return ['Pending', 'Not Confirmed', 'Confirmed'].includes(status)
}

export function canSeatReservation(reservation) {
  const status = normalizeReservationStatus(reservation?.status)
  if (isReservationInHouseStatus(status)) return false
  if (TERMINAL_STATUS_IDS.has(status)) return false
  return isUpcomingReservationStatus(status) || status === 'Late Booking' || status === 'Waiting'
}

export function canMarkReservationNoShow(reservation) {
  const status = normalizeReservationStatus(reservation?.status)
  if (TERMINAL_STATUS_IDS.has(status)) return false
  if (isReservationInHouseStatus(status)) return false
  return isUpcomingReservationStatus(status) || status === 'Late Booking' || status === 'Waiting'
}

export function canCompleteReservation(reservation) {
  return isReservationInHouseStatus(reservation?.status)
}

export function getHostReservationQuickActions(reservation, { nowMinutes = 0, todayKey = '' } = {}) {
  const groupId = getHostListGroupId(reservation)
  const actions = []

  if (needsVenueCallConfirm(reservation)) {
    actions.push({ id: 'confirm-online', label: t("Confirm"), status: 'Confirmed', variant: 'primary' })
    const href = guestCallHref(reservation)
    if (href) actions.push({ id: 'call-guest', label: t("Call"), href, variant: 'secondary' })
  }

  if (groupId === 'upcoming') {
    if (canMarkReservationArrived(reservation, nowMinutes, todayKey)) {
      actions.push({ id: 'arrived', label: t("Arrived"), status: 'Waiting', variant: 'primary' })
    }
    if (canSeatReservation(reservation)) {
      actions.push({ id: 'seat', label: t("Seat"), status: t("Checked In"), variant: 'primary' })
    }
    if (canMarkReservationNoShow(reservation)) {
      actions.push({ id: 'no-show', label: t("No-show"), status: t("Not Shown"), variant: 'danger' })
    }
  } else if (groupId === 'in-house' && canCompleteReservation(reservation)) {
    actions.push({ id: 'complete', label: t("Complete"), status: t("Checked Out"), variant: 'primary' })
  }

  return actions
}
