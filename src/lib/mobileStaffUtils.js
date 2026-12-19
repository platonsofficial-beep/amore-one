import { formatTime24, normalizeTimeValue } from './timeFormatUtils'
import { isTaskCompleted, isTaskOpen, isTaskOverdue } from './taskStatus'
import { compareOperationsTasksByWorkflow, isOperationsTaskOverdue } from './operationsBrowse'
import { isTaskPastDueDateTime } from './taskDueDisplay'
import { canStaffCompleteTask, getTaskAssigneeId, normalizeOperationsStatus } from './operationsUtils'
import { translateKnownLabel } from './areaLabels'
import { t } from '../i18n/i18n'
import { classifyShiftObjectNow, selectServiceDayShifts } from './shiftActiveUtils'
import { getWorkspaceNowMinutes } from './employeeTodayStatusUtils'

function normalizeShiftDate(value) {
  if (!value) return ''
  const raw = `${value}`.trim()
  if (!raw) return ''
  if (raw.includes('T')) return raw.split('T')[0]
  return raw.slice(0, 10)
}

function formatMobilePositionArea(position, area) {
  const normalizedPosition = `${position ?? ''}`.trim()
  const normalizedArea = translateKnownLabel(area)

  if (normalizedPosition && normalizedArea) {
    return `${normalizedPosition} · ${normalizedArea}`
  }

  return normalizedPosition || normalizedArea || '—'
}

function resolveMobileShiftPosition(shift, employee) {
  const role = `${shift?.role ?? ''}`.trim()
  if (role) return role

  return `${employee?.primaryPosition ?? employee?.position ?? ''}`.trim() || '—'
}

function mapMobileShiftEntry(shift, employee) {
  const position = resolveMobileShiftPosition(shift, employee)
  const area = `${shift?.area ?? ''}`.trim()

  return {
    shiftId: shift?.id ?? null,
    startTime: shift?.startTime ?? '',
    endTime: shift?.endTime ?? '',
    startTimeLabel: formatTime24(shift?.startTime),
    endTimeLabel: formatTime24(shift?.endTime),
    position,
    area,
    positionAreaLabel: formatMobilePositionArea(position, area),
  }
}

export function buildMobileEmployeeShiftSummary({
  employeeId = null,
  publishedShifts = [],
  isWeekPublished = false,
  todayKey = '',
  calendarDayKey = '',
  timeZone = '',
  now = new Date(),
  liveFloor = {},
} = {}) {
  const employeeKey = employeeId ? String(employeeId) : ''
  const calendarKey = calendarDayKey || todayKey
  const nowMinutes = getWorkspaceNowMinutes(now, timeZone).minutes
    ?? (now.getHours() * 60 + now.getMinutes())
  // todayKey is the service day: before 05:00 that is yesterday's service,
  // so the night crew still sees their shift. Carryover shifts from the
  // previous date that are still running are included too.
  const serviceShifts = selectServiceDayShifts(publishedShifts ?? [], {
    serviceDayKey: todayKey,
    todayKey: calendarKey,
    nowMinutes,
  })
    .filter((shift) => `${shift.employeeId ?? ''}` === employeeKey)
    .sort((left, right) => (
      `${left.startTime ?? ''}`.localeCompare(`${right.startTime ?? ''}`)
    ))

  const classify = (shift) => classifyShiftObjectNow(shift, {
    todayKey: calendarKey,
    nowMinutes,
  })
  const activeShift = serviceShifts.find((shift) => classify(shift) === 'active')

  // Someone actually working the night shift is told so even when the new
  // calendar week's schedule is not published yet.
  if (activeShift) {
    const endLabel = formatTime24(normalizeTimeValue(activeShift.endTime))
    return {
      tone: 'live',
      headline: t("On shift now"),
      detail: endLabel ? t("Until {{time}}", { time: endLabel }) : t("Currently working"),
    }
  }

  if (!isWeekPublished) {
    return {
      tone: 'neutral',
      headline: t("Schedule not published"),
      detail: t("Your manager has not published this week yet."),
    }
  }

  const upcomingShift = serviceShifts.find((shift) => classify(shift) === 'upcoming')

  if (upcomingShift) {
    const startLabel = formatTime24(normalizeTimeValue(upcomingShift.startTime))
    const endLabel = formatTime24(normalizeTimeValue(upcomingShift.endTime))
    return {
      tone: 'upcoming',
      headline: t("Next shift today"),
      detail: startLabel && endLabel ? `${startLabel} - ${endLabel}` : (startLabel || t("Scheduled later")),
    }
  }

  if (serviceShifts.length > 0) {
    return {
      tone: 'completed',
      headline: t("Shift completed"),
      detail: t("No more shifts scheduled today."),
    }
  }

  if (liveFloor?.state === 'live' && Number(liveFloor.onShiftCount) > 0 && !employeeKey) {
    return {
      tone: 'live',
      headline: t("Service is live"),
      detail: t("{{count}} team member on shift", { count: liveFloor.onShiftCount }),
    }
  }

  if (liveFloor?.nextShiftStartLabel) {
    return {
      tone: 'upcoming',
      headline: t("Next shift"),
      detail: liveFloor.nextShiftStartLabel,
    }
  }

  return {
    tone: 'neutral',
    headline: t("No shift today"),
    detail: t("You are not scheduled for today."),
  }
}

export function buildMobileEmployeeWeekSchedule({
  employeeId = null,
  employees = [],
  weekDays = [],
  publishedShifts = [],
  todayKey = '',
} = {}) {
  if (!employeeId) {
    return null
  }

  const employee = (employees ?? []).find((item) => `${item.id}` === `${employeeId}`)
  const employeeName = `${employee?.name ?? employee?.fullName ?? ''}`.trim() || t("You")

  const days = (weekDays ?? []).map((day) => {
    const dayShifts = (publishedShifts ?? [])
      .filter((shift) => (
        normalizeShiftDate(shift.date) === day.key
        && `${shift.employeeId ?? ''}` === `${employeeId}`
      ))
      .slice()
      .sort((left, right) => `${left.startTime ?? ''}`.localeCompare(`${right.startTime ?? ''}`))
      .map((shift) => mapMobileShiftEntry(shift, employee))

    return {
      date: day.key,
      dayLabel: day.label,
      shortDate: day.shortDate,
      isToday: Boolean(todayKey && day.key === todayKey),
      isDayOff: dayShifts.length === 0,
      shifts: dayShifts,
    }
  })

  return {
    employeeId,
    employeeName,
    days,
  }
}

export function partitionMobileTasks(tasks = [], todayKey = '') {
  const upcoming = []
  const pending = []
  const completed = []

  function normalizeTaskStatus(value) {
    const status = `${value ?? ''}`.trim().toLowerCase()
    return status === 'completed' ? 'completed' : 'active'
  }

  function normalizeTaskDateKey(value) {
    if (!value) return ''
    const raw = `${value}`.trim()
    if (!raw) return ''
    if (raw.includes('T')) return raw.split('T')[0]
    return raw.slice(0, 10)
  }

  ;(tasks ?? []).forEach((task) => {
    const status = normalizeTaskStatus(task?.status)
    if (status === 'completed') {
      completed.push(task)
      return
    }

    const dueDate = normalizeTaskDateKey(task?.dueDate ?? task?.due_date)
    if (!dueDate || dueDate > todayKey) {
      upcoming.push(task)
      return
    }

    pending.push(task)
  })

  const sortByDue = (left, right) => {
    const leftDate = normalizeTaskDateKey(left?.dueDate ?? left?.due_date) || '9999-12-31'
    const rightDate = normalizeTaskDateKey(right?.dueDate ?? right?.due_date) || '9999-12-31'
    if (leftDate !== rightDate) return leftDate.localeCompare(rightDate)
    return `${left?.title ?? ''}`.localeCompare(`${right?.title ?? ''}`)
  }

  upcoming.sort(sortByDue)
  pending.sort((left, right) => {
    const leftOverdue = isTaskOverdue(left, todayKey) ? 0 : 1
    const rightOverdue = isTaskOverdue(right, todayKey) ? 0 : 1
    if (leftOverdue !== rightOverdue) return leftOverdue - rightOverdue
    return sortByDue(left, right)
  })
  completed.sort((left, right) => {
    const leftCompleted = normalizeTaskDateKey(left?.completedAt ?? left?.completed_at) || ''
    const rightCompleted = normalizeTaskDateKey(right?.completedAt ?? right?.completed_at) || ''
    return rightCompleted.localeCompare(leftCompleted)
  })

  return { upcoming, pending, completed }
}

function normalizeMobileTaskDateKey(value) {
  if (!value) return ''
  const raw = `${value}`.trim()
  if (!raw) return ''
  if (raw.includes('T')) return raw.split('T')[0]
  return raw.slice(0, 10)
}

// Closed = not open (completed, skipped or cancelled): taskStatus.js.
function isMobileOperationsTaskDone(task) {
  return !isTaskOpen(task)
}

function isMobileOperationsTaskOverdue(task, todayKey) {
  return isOperationsTaskOverdue(task, todayKey)
}

// Package F (display): the card label/grouping follow the due date+time;
// the overdue counter below keeps the shared date-only helper.
function isMobileOperationsTaskPastDue(task, todayKey, now) {
  return isTaskPastDueDateTime(task, { todayKey, now })
}

export function getMobileOperationsTaskStatusLabel(task, todayKey = '', now = new Date()) {
  if (isMobileOperationsTaskDone(task)) return t("Completed")

  if (isMobileOperationsTaskPastDue(task, todayKey, now)) return t("Overdue")
  return t("Pending")
}

export function getMobileOperationsStaffOwnershipLabel(task, currentEmployeeId = null) {
  const assigneeId = getTaskAssigneeId(task)
  if (!assigneeId) return t("Team task")
  if (currentEmployeeId && `${assigneeId}` === `${currentEmployeeId}`) return t("Assigned to you")
  return t("Assigned")
}

export function groupMobileStaffPendingTasks(pendingTasks = [], todayKey = '', now = new Date()) {
  const overdue = []
  const dueToday = []

  ;(pendingTasks ?? []).forEach((task) => {
    if (isMobileOperationsTaskPastDue(task, todayKey, now)) {
      overdue.push(task)
      return
    }
    dueToday.push(task)
  })

  return { overdue, dueToday }
}

export function getMobileStaffTaskTabEmptyState(tabId) {
  if (tabId === 'pending') {
    return {
      title: t("You are caught up"),
      message: t("No tasks need action today."),
    }
  }

  if (tabId === 'upcoming') {
    return {
      title: t("No upcoming tasks"),
      message: t("Future work will appear here when it is scheduled."),
    }
  }

  return {
    title: t("No completed tasks yet"),
    message: t("Finished work will show up in this list."),
  }
}

function isMobileOperationsTaskCompletedToday(task, todayKey) {
  // Completed today means completed — a skipped task is not a completion.
  if (!isTaskCompleted(task)) return false
  const completedAt = task?.completedAt ?? task?.completed_at ?? null
  if (!completedAt) return false

  const parsed = new Date(completedAt)
  if (!Number.isNaN(parsed.getTime())) {
    const year = parsed.getFullYear()
    const month = `${parsed.getMonth() + 1}`.padStart(2, '0')
    const day = `${parsed.getDate()}`.padStart(2, '0')
    return `${year}-${month}-${day}` === todayKey
  }

  return normalizeMobileTaskDateKey(completedAt) === todayKey
}

export function filterMobileStaffOperationsTasks(tasks = [], employeeId = null) {
  return (tasks ?? []).filter((task) => canStaffCompleteTask(task, employeeId))
}

export function partitionMobileOperationsTasks(tasks = [], todayKey = '') {
  const upcoming = []
  const pending = []
  const completed = []

  ;(tasks ?? []).forEach((task) => {
    if (isMobileOperationsTaskDone(task)) {
      completed.push(task)
      return
    }

    const dueDate = normalizeMobileTaskDateKey(task?.dueDate ?? task?.due_date)
    if (!dueDate || dueDate > todayKey) {
      upcoming.push(task)
      return
    }

    pending.push(task)
  })

  upcoming.sort((left, right) => compareOperationsTasksByWorkflow(left, right, todayKey))
  pending.sort((left, right) => compareOperationsTasksByWorkflow(left, right, todayKey))
  completed.sort((left, right) => {
    const leftCompleted = normalizeMobileTaskDateKey(left?.completedAt ?? left?.completed_at) || ''
    const rightCompleted = normalizeMobileTaskDateKey(right?.completedAt ?? right?.completed_at) || ''
    return rightCompleted.localeCompare(leftCompleted)
  })

  return { upcoming, pending, completed }
}

export function calculateMobileOperationsTaskOverview(tasks = [], todayKey = '') {
  const allTasks = tasks ?? []
  const activeTasks = allTasks.filter((task) => !isMobileOperationsTaskDone(task))
  const active = activeTasks.length
  const overdue = activeTasks.filter((task) => isMobileOperationsTaskOverdue(task, todayKey)).length
  const completedToday = allTasks.filter((task) => isMobileOperationsTaskCompletedToday(task, todayKey)).length

  const todayWorkload = allTasks.filter((task) => {
    const dueDate = normalizeMobileTaskDateKey(task?.dueDate ?? task?.due_date)

    if (isMobileOperationsTaskDone(task)) {
      return isMobileOperationsTaskCompletedToday(task, todayKey)
    }

    return Boolean(dueDate) && dueDate <= todayKey
  })

  const completedInTodayWorkload = todayWorkload.filter((task) => (
    isMobileOperationsTaskCompletedToday(task, todayKey)
  )).length
  const completionPercent = todayWorkload.length > 0
    ? Math.round((completedInTodayWorkload / todayWorkload.length) * 100)
    : 0

  const showEmptyToday = active === 0 && overdue === 0 && completedToday === 0

  let statusMessage = ''
  if (overdue > 0) {
    statusMessage = t("{{count}} overdue", { count: overdue })
  } else if (active === 0 && completedToday > 0) {
    statusMessage = t("All caught up today")
  } else if (active > 0) {
    statusMessage = t("{{count}} open", { count: active })
  }

  return {
    active,
    overdue,
    completedToday,
    completionPercent,
    showEmptyToday,
    todayTotal: todayWorkload.length,
    todayCompleted: completedInTodayWorkload,
    statusMessage,
  }
}