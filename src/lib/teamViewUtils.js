import { formatTime24, normalizeTimeValue } from './timeFormatUtils'
import { parseTimeToMinutes } from './shiftHoursUtils'
import { getCurrentDateKey } from './currentDateUtils'
import { getWorkspaceNowMinutes } from './employeeTodayStatusUtils'
import { classifyShiftNow } from './shiftActiveUtils'
import { SERVICE_DAY_CUTOFF_MINUTES } from './serviceDayUtils'
import { t } from '../i18n/i18n'

function normalizeDate(value) {
  if (!value) return ''
  const raw = `${value}`.trim()
  if (!raw) return ''
  if (raw.includes('T')) return raw.split('T')[0]
  return raw.slice(0, 10)
}

export function resolveTeamMemberShiftState({
  startMinutes = null,
  endMinutes = null,
  nowMinutes = 0,
  isOnShift = false,
  dateKey = '',
  calendarDayKey = '',
} = {}) {
  if (isOnShift) {
    return { shiftState: 'working', shiftStateLabel: t("Working now") }
  }

  if (startMinutes === null || endMinutes === null) {
    return { shiftState: 'scheduled', shiftStateLabel: t("Scheduled") }
  }

  // Date-aware when the shift date is known: tonight's night shift is
  // upcoming at 02:04, yesterday's is still working. Without a date, the
  // member belongs to the service day being shown.
  let classification = null
  if (dateKey && calendarDayKey) {
    classification = classifyShiftNow(
      { dateKey, startMinutes, endMinutes },
      { todayKey: calendarDayKey, nowMinutes },
    )
  } else if (endMinutes <= startMinutes && nowMinutes < SERVICE_DAY_CUTOFF_MINUTES) {
    classification = nowMinutes < endMinutes ? 'active' : 'finished'
  } else if (nowMinutes >= startMinutes && (endMinutes <= startMinutes || nowMinutes < endMinutes)) {
    classification = 'active'
  } else if (endMinutes > startMinutes && nowMinutes >= endMinutes) {
    classification = 'finished'
  } else {
    classification = 'upcoming'
  }

  if (classification === 'active') {
    return { shiftState: 'working', shiftStateLabel: t("Working now") }
  }

  if (classification === 'upcoming') {
    const startLabel = formatTime24(
      `${String(Math.floor(startMinutes / 60)).padStart(2, '0')}:${String(startMinutes % 60).padStart(2, '0')}`,
    )
    return {
      shiftState: 'upcoming',
      shiftStateLabel: startLabel ? t("Starts {{time}}", { time: startLabel }) : t("Upcoming"),
    }
  }

  if (classification === 'finished') {
    return { shiftState: 'finished', shiftStateLabel: t("Finished") }
  }

  return { shiftState: 'scheduled', shiftStateLabel: t("Scheduled") }
}

export function enrichTeamTodayGroups(
  groups = [],
  { liveFloor = {}, now = new Date(), timeZone = '', calendarDayKey = '' } = {},
) {
  const onShiftShiftIds = new Set(
    (liveFloor.onShift ?? []).map((member) => String(member.shiftId)),
  )
  const nowMinutes = getWorkspaceNowMinutes(now, timeZone).minutes
    ?? (now.getHours() * 60 + now.getMinutes())

  return (groups ?? []).map((group) => ({
    ...group,
    members: (group.members ?? []).map((member) => ({
      ...member,
      ...resolveTeamMemberShiftState({
        startMinutes: member.startMinutes,
        endMinutes: member.endMinutes,
        nowMinutes,
        dateKey: member.shiftDate ?? member.date ?? '',
        calendarDayKey,
        isOnShift: onShiftShiftIds.has(String(member.shiftId)),
      }),
    })),
  }))
}

export function applyCoverageHintsToGroups(groups = [], coverageBreakdown = {}) {
  const gaps = coverageBreakdown?.gaps ?? []
  if (!gaps.length) return groups

  const gapsByArea = new Map(
    gaps.map((gap) => [`${gap.area ?? ''}`.trim().toUpperCase(), gap]),
  )

  return (groups ?? []).map((group) => {
    const departmentKey = `${group.department ?? ''}`.trim().toUpperCase()
    const gap = gapsByArea.get(departmentKey)
      ?? gaps.find((entry) => departmentKey.includes(`${entry.area ?? ''}`.trim().toUpperCase()))

    if (!gap) return group

    const missing = Number(gap.missing) || 0
    return {
      ...group,
      coverageHint: missing > 0 ? t("Missing {{count}}", { count: missing }) : t("Understaffed"),
      coverageTone: 'warn',
    }
  })
}

export function buildTeamTodayStatus({
  liveFloor = {},
  snapshot = {},
  coverageBreakdown = null,
} = {}) {
  if (liveFloor.state === 'unpublished') {
    return {
      scheduleLabel: t("Working now"),
      scheduleValue: t("Schedule not published"),
      nextShiftLabel: t("Next shift"),
      nextShiftValue: t("No published shifts"),
      coverageLabel: t("Coverage"),
      coverageValue: t("Waiting for schedule"),
      coverageTone: 'neutral',
      coverageDetail: '',
    }
  }

  let workingNow = t("No one on shift")

  if (liveFloor.state === 'live') {
    const count = Number(liveFloor.onShiftCount) || 0
    workingNow = t("{{count}} team members on shift", { count })
  }

  let nextShift = t("No more shifts today")

  if (liveFloor.nextShiftStartLabel) {
    nextShift = t("Starts at {{time}}", { time: liveFloor.nextShiftStartLabel })
  }

  const gapCount = Number(coverageBreakdown?.gapCount ?? snapshot.coverageGaps) || 0
  const coverageDetail = `${coverageBreakdown?.summaryLine ?? ''}`.trim()

  let coverageValue = t("All covered")
  let coverageTone = 'ok'

  if (gapCount > 0) {
    coverageValue = coverageDetail || (gapCount === 1 ? t('1 uncovered shift') : t('{{count}} uncovered shifts', { count: gapCount }))
    coverageTone = 'warn'
  }

  return {
    scheduleLabel: t("Working now"),
    scheduleValue: workingNow,
    nextShiftLabel: t("Next shift"),
    nextShiftValue: nextShift,
    coverageLabel: t("Coverage"),
    coverageValue,
    coverageTone,
    coverageDetail,
  }
}

export function buildEmployeeTodayShiftLookup({
  shifts = [],
  todayKey = getCurrentDateKey(),
} = {}) {
  const lookup = new Map()
  const todayShifts = (shifts ?? []).filter(
    (shift) => normalizeDate(shift.date) === todayKey && shift.employeeId,
  )
  const shiftsByEmployee = new Map()

  todayShifts.forEach((shift) => {
    const employeeId = String(shift.employeeId)
    if (!shiftsByEmployee.has(employeeId)) {
      shiftsByEmployee.set(employeeId, [])
    }
    shiftsByEmployee.get(employeeId).push(shift)
  })

  shiftsByEmployee.forEach((employeeShifts, employeeId) => {
    const sortedShifts = [...employeeShifts].sort((left, right) => (
      (parseTimeToMinutes(left.startTime) ?? 0) - (parseTimeToMinutes(right.startTime) ?? 0)
    ))
    const shift = sortedShifts[0]
    const startTimeLabel = formatTime24(normalizeTimeValue(shift.startTime))
    const endTimeLabel = formatTime24(normalizeTimeValue(shift.endTime))
    const shiftLabel = startTimeLabel && endTimeLabel
      ? `${startTimeLabel} - ${endTimeLabel}`
      : startTimeLabel || t("Scheduled")

    lookup.set(employeeId, shiftLabel)
  })

  return lookup
}
