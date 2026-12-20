import { getDateKeyInTimeZone, getWeekDateKeys, getWeekStartDate } from './weekUtils'
import { translateKnownLabel } from './areaLabels'
import { getLocale, t } from '../i18n/i18n'

export const LOCATION_CONSENT_STORAGE_KEY = 'one.attendance.locationConsent.v1'

export const LOCATION_CONSENT_TEXT = 'When you press Clock in or Clock out, ONE checks your phone’s location once to confirm you are at the venue. We do not track you and we do not save where you are. We only keep whether you were inside or outside, and the distance in metres.'

export const OFFLINE_MESSAGE = 'Needs internet connection.'

export const NO_VENUE_LOCATION_MESSAGE = 'Venue location is not set yet. Ask the owner to set it in Settings > Venue.'

export const SET_VENUE_LOCATION_MESSAGE = 'Set your venue location so staff can clock in.'

export const SET_VENUE_LOCATION_ACTION = 'Set location'

export function venueLocationPrompt({ canEdit = false } = {}) {
  if (canEdit) {
    return {
      message: t(SET_VENUE_LOCATION_MESSAGE),
      action: t(SET_VENUE_LOCATION_ACTION),
    }
  }
  return {
    message: t(NO_VENUE_LOCATION_MESSAGE),
    action: '',
  }
}

export const LOCATION_OFF_MESSAGE = 'Location is off. Turn it on in your device settings, then try again.'

export const POOR_ACCURACY_MESSAGE = 'GPS is not accurate enough, move near a window or send a request.'

export const DEFAULT_RADIUS_M = 50
export const DEFAULT_LATE_GRACE_MINUTES = 10
export const RADIUS_CHOICES_M = [30, 50, 100, 200]

const MANAGER_REQUEST_REASONS = new Set(['outside', 'poor_accuracy', 'no_location', 'note_required'])

export function hasLocationConsent(storage = globalThis.localStorage) {
  try {
    return storage?.getItem(LOCATION_CONSENT_STORAGE_KEY) === 'agreed'
  } catch {
    return false
  }
}

export function saveLocationConsent(storage = globalThis.localStorage) {
  storage?.setItem(LOCATION_CONSENT_STORAGE_KEY, 'agreed')
}

export function isOffline(online = globalThis.navigator?.onLine) {
  return online === false
}

export function venueLocationIsSet(settings) {
  if (settings?.venue_lat == null || settings?.venue_lng == null) return false
  const lat = Number(settings.venue_lat)
  const lng = Number(settings.venue_lng)
  return Number.isFinite(lat) && Number.isFinite(lng)
}

/**
 * How a clock in/out must run for these settings:
 * - 'off': owner turned the location check off — never ask for GPS.
 * - 'no-venue': check is on but no venue pin — go to the approval
 *   request (note) path, never send empty coordinates as a normal stamp.
 * - 'check': read GPS and let the database judge the distance.
 */
export function clockLocationMode(settings) {
  if (settings?.require_location === false) return 'off'
  if (!venueLocationIsSet(settings)) return 'no-venue'
  return 'check'
}

/** True when the database refused a stamp because a note is required. */
export function isNoteRequiredError(error) {
  const message = `${error?.message ?? error?.reason ?? ''}`.toLowerCase()
  return message.includes('note_required') || message.includes('reason_required')
}

/**
 * Inside/outside + metres for one stamp of an entry, for the manager
 * board. Returns null when nothing was recorded (e.g. check was off).
 */
export function entryDistance(entry, stamp = 'in') {
  const inside = stamp === 'out' ? entry?.out_inside : entry?.in_inside
  const distance = stamp === 'out' ? entry?.out_distance_m : entry?.in_distance_m
  const metres = distance == null ? null : Number(distance)
  if (inside == null && (metres == null || !Number.isFinite(metres))) return null
  return {
    inside: inside == null ? null : Boolean(inside),
    metres: metres != null && Number.isFinite(metres) ? Math.round(metres) : null,
  }
}

/** The clock geofence is empty, but the business profile already has a pin. */
export function clockNeedsProfileLocation(settings, profileLat, profileLng) {
  if (venueLocationIsSet(settings)) return false
  return venueLocationIsSet({ venue_lat: profileLat, venue_lng: profileLng })
}

export function failureMessage(result) {
  const reason = `${result?.reason ?? ''}`.trim()
  if (reason === 'outside') {
    const distance = Number(result?.distance_m)
    const shown = Number.isFinite(distance) ? distance : '—'
    return t("You're not at the venue (about {{distance}} m away).", { distance: shown })
  }
  if (reason === 'note_required' || reason === 'reason_required') return t('Add a short note for your manager.')
  if (reason === 'poor_accuracy') return t(POOR_ACCURACY_MESSAGE)
  if (reason === 'no_location') return t(LOCATION_OFF_MESSAGE)
  if (reason === 'already_clocked_in') return t("You are already clocked in.")
  if (reason === 'not_clocked_in') return t("Clock in before you clock out.")
  if (reason === 'already_on_break') return t("You are already on a break.")
  if (reason === 'not_on_break') return t("You are not on a break.")
  return t("Something went wrong. Try again.")
}

export function needsManagerRequest(result) {
  return result?.ok === false && MANAGER_REQUEST_REASONS.has(`${result?.reason ?? ''}`)
}

export function formatClockTime(date, timeZone = '') {
  const instant = date instanceof Date ? date : new Date(date)
  if (Number.isNaN(instant.getTime())) return ''
  const zone = `${timeZone ?? ''}`.trim()
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    ...(zone ? { timeZone: zone } : {}),
  }).format(instant)
}

export function clockInMessage(result, clockedAt = new Date(), timeZone = '') {
  if (!result?.ok) return failureMessage(result)
  const time = formatClockTime(result.clockedAt ?? clockedAt, timeZone)
  const parts = [t('You are clocked in at {{time}}.', { time })]
  if (result.is_late) {
    const late = Number(result.late_minutes) || 0
    if (late > 0) parts.push(t('Late by {{count}} min.', { count: late }))
  }
  if (result.pending_approval) parts.push(t('Sent to your manager for approval.'))
  return parts.join(' ')
}

export function clockOutMessage(result) {
  if (!result?.ok) return failureMessage(result)
  if (result.pending_approval) return t("You are clocked out. Sent to your manager for approval.")
  return t("You are clocked out.")
}

export function attendanceErrorMessage(error) {
  const message = `${error?.message ?? ''}`.trim()
  const lowered = message.toLowerCase()
  if (!message || lowered.includes('failed to fetch') || lowered.includes('network')) {
    return t(OFFLINE_MESSAGE)
  }
  if (lowered.includes('owner_only')) return t("Only the owner can save the venue location.")
  if (lowered.includes('note_required') || lowered.includes('reason_required')) {
    return t("Add a note so the change is recorded.")
  }
  if (lowered.includes('cannot_edit_own_entry')) return t("You cannot change your own time. The owner can.")
  if (lowered.includes('cannot_decide_own')) return t("You cannot approve your own request. The owner can.")
  if (lowered.includes('already_decided')) return t("This request was already decided.")
  if (lowered.includes('invalid_times')) return t("Clock out has to be after clock in.")
  if (lowered.includes('not_a_member') || lowered.includes('forbidden') || lowered.includes('not_allowed')) {
    return t("You cannot do that with your access.")
  }
  if (lowered.includes('still_clocked_in')) return t("Clock out before these hours can be approved.")
  if (lowered.includes('not_decided')) return t("These hours are still waiting.")
  if (/sqlstate|syntax error|does not exist|permission denied|violates|invalid input syntax|column |relation /i.test(message)) {
    return t("Something went wrong. Try again.")
  }
  return message
}

export function formatHoursMinutes(totalMinutes) {
  const rounded = Math.round(Number(totalMinutes) || 0)
  const sign = rounded < 0 ? '-' : ''
  const abs = Math.abs(rounded)
  const hours = Math.floor(abs / 60)
  const minutes = abs % 60
  const hourMark = getLocale() === 'el' ? 'ώ' : 'h'
  const minuteMark = getLocale() === 'el' ? 'λ' : 'm'
  if (hours === 0) return `${sign}${minutes}${minuteMark}`
  if (minutes === 0) return `${sign}${hours}${hourMark}`
  return `${sign}${hours}${hourMark} ${minutes}${minuteMark}`
}

export function formatSignedHours(differenceMinutes) {
  const rounded = Math.round(Number(differenceMinutes) || 0)
  if (rounded > 0) return `+${formatHoursMinutes(rounded)}`
  return formatHoursMinutes(rounded)
}

export function formatWorkingLabel(totalMinutes) {
  return t('Working {{duration}}', { duration: formatHoursMinutes(totalMinutes) })
}

function timeToMinutes(value) {
  const match = `${value ?? ''}`.trim().match(/^(\d{1,2}):(\d{2})/)
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 23 || minutes > 59) return null
  return hours * 60 + minutes
}

export function isOvernightShift(startTime, endTime) {
  const start = timeToMinutes(startTime)
  const end = timeToMinutes(endTime)
  if (start == null || end == null) return false
  return end < start
}

export function shiftDurationMinutes(startTime, endTime) {
  const start = timeToMinutes(startTime)
  const end = timeToMinutes(endTime)
  if (start == null || end == null || start === end) return 0
  if (end < start) return (24 * 60 - start) + end
  return end - start
}

export function shiftDateKey(shift) {
  return `${shift?.shift_date ?? shift?.date ?? ''}`.trim().slice(0, 10)
}

export function shiftStartTime(shift) {
  return `${shift?.start_time ?? shift?.startTime ?? ''}`.trim().slice(0, 5)
}

export function shiftEndTime(shift) {
  return `${shift?.end_time ?? shift?.endTime ?? ''}`.trim().slice(0, 5)
}

export function shiftPlaceLabel(shift) {
  const area = `${shift?.area ?? ''}`.trim()
  if (area) return area
  const role = `${shift?.role ?? ''}`.trim()
  return role
}

export function breakMinutes(breaks, now = new Date()) {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime()
  return (breaks ?? []).reduce((sum, item) => {
    const start = new Date(item?.start_at ?? item?.startAt ?? '').getTime()
    if (!Number.isFinite(start)) return sum
    const endRaw = item?.end_at ?? item?.endAt
    const end = endRaw ? new Date(endRaw).getTime() : nowMs
    if (!Number.isFinite(end) || end < start) return sum
    return sum + Math.round((end - start) / 60000)
  }, 0)
}

export function actualWorkedMinutes(entry, breaks = [], now = new Date()) {
  if (!entry?.clock_in_at) return 0
  const start = new Date(entry.clock_in_at).getTime()
  if (!Number.isFinite(start)) return 0
  const end = entry.clock_out_at ? new Date(entry.clock_out_at).getTime() : (now instanceof Date ? now.getTime() : new Date(now).getTime())
  if (!Number.isFinite(end) || end < start) return 0
  const gross = Math.round((end - start) / 60000)
  return Math.max(0, gross - breakMinutes(breaks, now))
}

export function isOpenEntry(entry) {
  return Boolean(entry) && !entry.clock_out_at
}

// Same rule as the server job attendance_flag_missed_clock_outs (16h).
export const FORGOTTEN_CLOCK_OUT_HOURS = 16

/** An open clock-in that is flagged for review or older than 16 hours. */
export function isForgottenClockIn(entry, now = new Date()) {
  if (!isOpenEntry(entry) || !entry?.clock_in_at) return false
  if (entry.status === 'needs_review') return true
  const startedAt = new Date(entry.clock_in_at).getTime()
  if (!Number.isFinite(startedAt)) return false
  return now.getTime() - startedAt > FORGOTTEN_CLOCK_OUT_HOURS * 60 * 60 * 1000
}

/**
 * Forgotten clock-outs awaiting a fix: open entries flagged for review or
 * open past 16 hours (isForgottenClockIn). Counts entries, matching the
 * attendance board's forgotten list, so Today and the board agree.
 */
export function countForgottenClockOuts(entries = [], now = new Date()) {
  return (entries ?? []).filter((entry) => isForgottenClockIn(entry, now)).length
}

/** People clocked in right now; forgotten clock-ins do not count. */
export function countClockedInNow(entries = [], now = new Date()) {
  const people = new Set()
  for (const entry of entries ?? []) {
    if (!isOpenEntry(entry) || !entry?.clock_in_at || isForgottenClockIn(entry, now)) continue
    people.add(`${entry.employee_id || entry.member_id || entry.id}`)
  }
  return people.size
}

export function isOpenBreak(item) {
  return Boolean(item) && !item.end_at
}

export function addDaysToDateKey(dateKey, days) {
  const [year, month, day] = `${dateKey ?? ''}`.split('-').map(Number)
  if (!year || !month || !day) return ''
  const date = new Date(Date.UTC(year, month - 1, day))
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function zonedDateTime(dateKey, time, timeZone = 'Europe/Nicosia') {
  const [year, month, day] = `${dateKey ?? ''}`.split('-').map(Number)
  const [hour, minute] = `${time ?? ''}`.split(':').map(Number)
  if (!year || !month || !day || !Number.isFinite(hour) || !Number.isFinite(minute)) return null

  const zone = `${timeZone ?? ''}`.trim() || 'Europe/Nicosia'
  let guess = Date.UTC(year, month - 1, day, hour, minute)
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(guess))
    const map = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]))
    const seen = Date.UTC(Number(map.year), Number(map.month) - 1, Number(map.day), Number(map.hour), Number(map.minute))
    const wanted = Date.UTC(year, month - 1, day, hour, minute)
    const delta = wanted - seen
    if (delta === 0) break
    guess += delta
  }
  return new Date(guess)
}

export function shiftBounds(shift, timeZone = 'Europe/Nicosia') {
  const dateKey = shiftDateKey(shift)
  const start = zonedDateTime(dateKey, shiftStartTime(shift), timeZone)
  let end = zonedDateTime(dateKey, shiftEndTime(shift), timeZone)
  if (!start || !end) return null
  if (end.getTime() <= start.getTime()) {
    end = new Date(end.getTime() + 24 * 60 * 60 * 1000)
  }
  return { start, end }
}

function instantMs(now) {
  return now instanceof Date ? now.getTime() : new Date(now).getTime()
}

export function countsForLateToday(shift, todayKey) {
  const dateKey = shiftDateKey(shift)
  return Boolean(dateKey && todayKey && dateKey === todayKey)
}

// Shifts that started before clock in/out was live are not late or no-shows.
// No settings row yet: nothing older than today in the venue timezone.
// A settings row uses created_at when present, otherwise the earliest clock entry.
export function attendanceLiveCutoffMs({
  settings = null,
  entries = [],
  todayKey = '',
  timeZone = 'Europe/Nicosia',
} = {}) {
  const startOfToday = zonedDateTime(todayKey, '00:00', timeZone)?.getTime() ?? null
  if (settings == null) return startOfToday

  const stamps = []
  for (const raw of [settings.created_at, settings.createdAt]) {
    const ms = Date.parse(`${raw ?? ''}`)
    if (Number.isFinite(ms)) stamps.push(ms)
  }
  if (stamps.length === 0) {
    for (const entry of entries ?? []) {
      for (const raw of [entry?.created_at, entry?.createdAt, entry?.clock_in_at, entry?.clockInAt]) {
        const ms = Date.parse(`${raw ?? ''}`)
        if (Number.isFinite(ms)) stamps.push(ms)
      }
    }
  }
  if (stamps.length === 0) return startOfToday
  return Math.min(...stamps)
}

export function shiftStartsBeforeAttendanceLive(shift, options = {}) {
  const cutoff = attendanceLiveCutoffMs(options)
  if (cutoff == null) return false
  const bounds = shiftBounds(shift, options.timeZone || 'Europe/Nicosia')
  if (!bounds) return false
  return bounds.start.getTime() < cutoff
}

export function minutesAfterShiftStart(shift, now = new Date(), timeZone = 'Europe/Nicosia') {
  const bounds = shiftBounds(shift, timeZone)
  if (!bounds) return 0
  return Math.floor((instantMs(now) - bounds.start.getTime()) / 60000)
}

// Flag only after start + grace, with no clock-in.
// Still running: not-clocked-in. Ended: no-show. Not started or inside grace: hidden.
export function classifyUnclockedShift(shift, {
  now = new Date(),
  graceMinutes = DEFAULT_LATE_GRACE_MINUTES,
  timeZone = 'Europe/Nicosia',
} = {}) {
  const bounds = shiftBounds(shift, timeZone)
  if (!bounds) return 'upcoming'
  const nowMs = instantMs(now)
  const startMs = bounds.start.getTime()
  const graceMs = Math.max(0, Number(graceMinutes) || 0) * 60000
  if (nowMs <= startMs + graceMs) return nowMs < startMs ? 'upcoming' : 'within-grace'
  if (nowMs >= bounds.end.getTime()) return 'no-show'
  return 'not-clocked-in'
}

export function lateTodayDetail(shift, status, lateMinutes = 0) {
  const place = translateKnownLabel(shiftPlaceLabel(shift))
  const range = `${shiftStartTime(shift)}–${shiftEndTime(shift)}${place ? `, ${place}` : ''}`
  if (status === 'no-show') return t("No-show · {{range}}", { range })
  if (status === 'not-clocked-in') {
    // Never "late by 0 minutes": inside the first minute there is no
    // minute count to show yet.
    return lateMinutes > 0
      ? t("Not clocked in (late by {{minutes}} min) · {{range}}", { minutes: lateMinutes, range })
      : t("Not clocked in · {{range}}", { range })
  }
  return ''
}

export function describeTodayShift(shifts, {
  employeeId = '',
  todayKey = '',
  now = new Date(),
  timeZone = 'Europe/Nicosia',
} = {}) {
  const employeeKey = `${employeeId ?? ''}`.trim()
  const yesterday = addDaysToDateKey(todayKey, -1)
  const mine = (shifts ?? []).filter((shift) => {
    if (!employeeKey) return false
    return `${shift?.employee_id ?? shift?.employeeId ?? ''}` === employeeKey
  })

  const covering = mine.find((shift) => {
    const dateKey = shiftDateKey(shift)
    if (dateKey !== todayKey && dateKey !== yesterday) return false
    if (dateKey === yesterday && !isOvernightShift(shiftStartTime(shift), shiftEndTime(shift))) return false
    const bounds = shiftBounds(shift, timeZone)
    if (!bounds) return false
    const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime()
    return nowMs >= bounds.start.getTime() && nowMs < bounds.end.getTime()
  })

  const todayShifts = mine
    .filter((shift) => shiftDateKey(shift) === todayKey)
    .sort((left, right) => shiftStartTime(left).localeCompare(shiftStartTime(right)))

  const chosen = covering ?? todayShifts[0] ?? null
  if (!chosen) {
    return { label: t("No shift today (Unscheduled)"), unscheduled: true, shift: null }
  }

  const place = shiftPlaceLabel(chosen)
  const placeLabel = place === 'Service' ? t("Service shift") : (place ? t(place) : '')
  const range = `${shiftStartTime(chosen)}–${shiftEndTime(chosen)}`
  return {
    label: placeLabel ? `${range}, ${placeLabel}` : range,
    unscheduled: false,
    shift: chosen,
  }
}

export function entryReviewStatus(entry) {
  const status = `${entry?.review_status ?? ''}`.trim()
  if (status === 'pending' || status === 'approved' || status === 'declined') return status
  return 'approved'
}

/**
 * Hour totals definition (Package F): an entry counts toward weekly /
 * monthly totals at its worked minutes, including a still-open entry's
 * elapsed time, so the week matches the "Working …" timer. The one
 * exception is a forgotten entry — open past 16 hours, flagged for
 * review, or closed longer than 16 hours (the 497-hour entry). Those
 * are excluded from totals and reported separately until the time is
 * corrected, on every surface that shows a total.
 */
export function isEntryExcludedFromHourTotals(entry, breaks = [], now = new Date()) {
  if (!entry?.clock_in_at) return false
  if (isForgottenClockIn(entry, now)) return true
  return actualWorkedMinutes(entry, breaks, now) > FORGOTTEN_CLOCK_OUT_HOURS * 60
}

export function summarizeHours({
  shifts = [],
  entries = [],
  breaksByEntryId = {},
  now = new Date(),
} = {}) {
  const scheduled = shifts.reduce(
    (sum, shift) => sum + shiftDurationMinutes(shiftStartTime(shift), shiftEndTime(shift)),
    0,
  )
  let actual = 0
  let waiting = 0
  let forgottenCount = 0
  let forgottenMinutes = 0
  for (const entry of entries ?? []) {
    const status = entryReviewStatus(entry)
    if (status === 'declined') continue
    const breaks = breaksByEntryId[entry.id] ?? []
    const minutes = actualWorkedMinutes(entry, breaks, now)
    if (isEntryExcludedFromHourTotals(entry, breaks, now)) {
      forgottenCount += 1
      forgottenMinutes += minutes
      continue
    }
    if (status === 'approved') actual += minutes
    else if (status === 'pending') waiting += minutes
  }
  return {
    scheduled,
    actual,
    waiting,
    difference: actual - scheduled,
    forgottenCount,
    forgottenMinutes,
  }
}

export function weekDateKeys(now = new Date(), timeZone = '') {
  const start = getWeekStartDate(now, timeZone)
  return { weekStart: start, dates: getWeekDateKeys(start) }
}

export function indexBreaksByEntry(breaks) {
  const map = {}
  for (const item of breaks ?? []) {
    const entryId = `${item?.entry_id ?? ''}`
    if (!entryId) continue
    if (!map[entryId]) map[entryId] = []
    map[entryId].push(item)
  }
  return map
}

export function personKeyForEntry(entry) {
  return `${entry?.employee_id ?? entry?.member_id ?? entry?.id ?? ''}`
}

export function canDecideOwnAttendance({ isOwner = false, actorMemberId = '', targetMemberId = '' } = {}) {
  if (!`${targetMemberId ?? ''}`.trim()) return true
  if (`${actorMemberId ?? ''}` !== `${targetMemberId ?? ''}`) return true
  return Boolean(isOwner)
}

export function exceptionKindLabel(kind) {
  if (kind === 'outside_clock_in') return t("Outside clock in")
  if (kind === 'outside_clock_out') return t("Outside clock out")
  if (kind === 'missed_clock_out') return t("Missed clock out")
  if (kind === 'edit_request') return t("Time change")
  return t('Request')
}

export function validateVenueSettings({ lat, lng, radiusM, lateGraceMinutes }) {
  const latText = `${lat ?? ''}`.trim()
  const lngText = `${lng ?? ''}`.trim()
  const radius = Number(radiusM)
  const grace = Number(lateGraceMinutes)
  if ((latText && !lngText) || (!latText && lngText)) {
    return { ok: false, message: t("Enter both latitude and longitude.") }
  }
  const latNumber = latText ? Number(latText) : null
  const lngNumber = lngText ? Number(lngText) : null
  if (latNumber != null && (!Number.isFinite(latNumber) || latNumber < -90 || latNumber > 90)) {
    return { ok: false, message: t("Latitude must be between -90 and 90.") }
  }
  if (lngNumber != null && (!Number.isFinite(lngNumber) || lngNumber < -180 || lngNumber > 180)) {
    return { ok: false, message: t("Longitude must be between -180 and 180.") }
  }
  if (!Number.isInteger(radius) || radius < 25 || radius > 1000) {
    return { ok: false, message: t("Radius must be between 25 and 1000 metres.") }
  }
  if (!Number.isInteger(grace) || grace < 0 || grace > 120) {
    return { ok: false, message: t("Late grace must be between 0 and 120 minutes.") }
  }
  return {
    ok: true,
    lat: latNumber,
    lng: lngNumber,
    radiusM: radius,
    lateGraceMinutes: grace,
  }
}

export function dateKeyInZone(date, timeZone) {
  return getDateKeyInTimeZone(date instanceof Date ? date : new Date(date), timeZone || 'Europe/Nicosia')
}

export function toDateTimeLocalValue(iso, timeZone = '') {
  if (!iso) return ''
  const instant = new Date(iso)
  if (Number.isNaN(instant.getTime())) return ''
  const zone = `${timeZone ?? ''}`.trim()
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    ...(zone ? { timeZone: zone } : {}),
  }).formatToParts(instant)
  const map = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]))
  if (!map.year || !map.hour) return ''
  return `${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}`
}

export function fromDateTimeLocalValue(value, timeZone = '') {
  const [dateKey, time] = `${value ?? ''}`.trim().split('T')
  if (!dateKey || !time) return null
  const instant = zonedDateTime(dateKey, time, timeZone || 'Europe/Nicosia')
  return instant ? instant.toISOString() : null
}
