import { formatOnShiftSummary } from './onShiftText'
import { formatSharedStockHealthLine } from './stockUtils'
import { formatTime24, normalizeTimeValue } from './timeFormatUtils'
import { parseTimeToMinutes } from './shiftHoursUtils'
import { getCurrentDateKey } from './currentDateUtils'
import { buildScheduleAttentionDetail } from './operationalSnapshotUtils'
import { isTaskOpen, isTaskOverdue } from './taskStatus'
import {
  buildHostReservationAlerts,
  HOST_ALERT_TYPES,
} from './reservationServiceIntelligence'
import {
  filterAnnouncementsForUser,
  normalizeAnnouncementPriority,
} from './operationsAnnouncementUtils'
import { t } from '../i18n/i18n'
import { selectServiceDayShifts } from './shiftActiveUtils'
import { formatNextBookingLine, formatReservationPeakLine } from './reservationPeakUtils'

const DUE_TODAY_TASK_LIMIT = 3
const RESERVATION_ALERT_LIMIT = 3
const ANNOUNCEMENT_ATTENTION_LIMIT = 2

const TODAY_ATTENTION_TONE_RANK = {
  critical: 0,
  warning: 1,
  info: 2,
  default: 3,
}

const TODAY_ATTENTION_PRIORITY_RANK = {
  urgent: 0,
  reminder: 1,
}

export function getTodayAttentionBucket(item) {
  const key = `${item?.key ?? ''}`
  const tone = item?.tone ?? 'default'
  const priority = item?.priority ?? 'reminder'

  if (
    key.startsWith('reservation:')
    && (tone === 'critical' || priority === 'urgent')
  ) {
    return 0
  }

  // Root cause first: an unpublished schedule explains the gaps below it.
  if (key === 'schedule-unpublished') {
    return -1
  }

  if (key === 'schedule-issues' || key.startsWith('clock:') || key.startsWith('leave:')) {
    return 0
  }

  if (key.startsWith('task:') && priority === 'urgent') {
    return 0
  }

  if (tone === 'critical' || key === 'stock-module:out') {
    return 0
  }

  if (key.startsWith('reservation:')) {
    return 1
  }

  if (key.startsWith('orders:awaiting') || key.startsWith('orders:partial')) {
    return 1
  }

  if (key.startsWith('task-due:')) {
    return 1
  }

  if (
    key.startsWith('stock:')
    || key.startsWith('stock-module:')
    || key.startsWith('orders:')
  ) {
    return 1
  }

  return 2
}

export function sortTodayAttentionItems(items = []) {
  return [...items].sort((left, right) => {
    const bucketDiff = getTodayAttentionBucket(left) - getTodayAttentionBucket(right)
    if (bucketDiff !== 0) return bucketDiff

    const toneDiff = (
      (TODAY_ATTENTION_TONE_RANK[left.tone] ?? 3)
      - (TODAY_ATTENTION_TONE_RANK[right.tone] ?? 3)
    )
    if (toneDiff !== 0) return toneDiff

    const priorityDiff = (
      (TODAY_ATTENTION_PRIORITY_RANK[left.priority] ?? 2)
      - (TODAY_ATTENTION_PRIORITY_RANK[right.priority] ?? 2)
    )
    if (priorityDiff !== 0) return priorityDiff

    return `${left.label ?? ''}`.localeCompare(`${right.label ?? ''}`)
  })
}

function normalizeDate(value) {
  if (!value) return ''
  const raw = `${value}`.trim()
  if (!raw) return ''
  if (raw.includes('T')) return raw.split('T')[0]
  return raw.slice(0, 10)
}

function normalizeTaskDateKey(value) {
  if (!value) return ''
  const raw = `${value}`.trim()
  if (!raw) return ''
  if (raw.includes('T')) return raw.split('T')[0]
  return raw.slice(0, 10)
}

function resolveEmployeeRoleLabel(employee, shift) {
  const shiftRole = `${shift.role ?? ''}`.trim()
  if (shiftRole) return shiftRole

  const positionNames = Array.isArray(employee?.positions)
    ? employee.positions.map((position) => position.name).filter(Boolean)
    : []

  if (positionNames.length > 0) return positionNames.join(' · ')
  if (employee?.position) return `${employee.position}`.trim()
  return ''
}

function resolveShiftMember(shift, employeesById) {
  const employee = employeesById.get(String(shift.employeeId))
  const joinedEmployee = Array.isArray(shift.employees) ? shift.employees[0] : shift.employees
  const name = `${employee?.full_name ?? employee?.name ?? joinedEmployee?.full_name ?? joinedEmployee?.name ?? shift.employeeName ?? ''}`.trim()
  const startTimeLabel = formatTime24(normalizeTimeValue(shift.startTime))
  const endTimeLabel = formatTime24(normalizeTimeValue(shift.endTime))
  const department = `${shift.area ?? employee?.department ?? employee?.position ?? 'Other'}`.trim() || 'Other'
  const roleLabel = resolveEmployeeRoleLabel(employee, shift)

  return {
    shiftId: String(shift.id),
    shiftDate: normalizeDate(shift.date),
    employeeId: String(shift.employeeId),
    name: name || t('Unassigned'),
    department,
    roleLabel,
    shiftLabel: startTimeLabel && endTimeLabel ? `${startTimeLabel} - ${endTimeLabel}` : startTimeLabel || t('Scheduled'),
    startMinutes: parseTimeToMinutes(shift.startTime),
    endMinutes: parseTimeToMinutes(shift.endTime),
  }
}

export function buildTeamTodayGroups({
  shifts = [],
  employees = [],
  todayKey = getCurrentDateKey(),
  calendarDayKey = '',
  nowMinutes = null,
} = {}) {
  const employeesById = new Map((employees ?? []).map((employee) => [String(employee.id), employee]))
  const todayShifts = selectServiceDayShifts(shifts ?? [], {
    serviceDayKey: todayKey,
    todayKey: calendarDayKey || todayKey,
    nowMinutes,
  }).filter((shift) => shift.employeeId)
  const groups = new Map()

  todayShifts.forEach((shift) => {
    const member = resolveShiftMember(shift, employeesById)
    const departmentKey = member.department.toUpperCase()
    if (!groups.has(departmentKey)) {
      groups.set(departmentKey, [])
    }
    groups.get(departmentKey).push(member)
  })

  return Array.from(groups.entries())
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([department, members]) => ({
      department,
      members: members.sort((left, right) => {
        const leftStart = left.startMinutes ?? Number.POSITIVE_INFINITY
        const rightStart = right.startMinutes ?? Number.POSITIVE_INFINITY
        if (leftStart !== rightStart) {
          return leftStart - rightStart
        }
        return left.name.localeCompare(right.name)
      }),
    }))
}

export function buildTodayStatusSummary({
  liveFloor = {},
  snapshot = {},
  reservationsSummary = {},
  reservationsConnected = false,
  reservationsFooter = {},
  reservationsPeak = undefined,
  serviceSnapshot = null,
  tasksOverview = {},
  tasksConnected = false,
  operationsOpenCount = 0,
  stockSummary = null,
  stockOrdersSummary = null,
  stockConnected = false,
  hasStockModuleData = false,
  parsReady: _parsReady = false,
  belowParCount: _belowParCount = 0,
  clockedInCount = null,
} = {}) {
  void _parsReady
  void _belowParCount
  const workingCount = liveFloor.state === 'live' ? Number(liveFloor.onShiftCount) || 0 : 0
  // Scheduled now and who has actually started, side by side.
  const clockedIn = Number.isFinite(clockedInCount) ? clockedInCount : null
  let onShiftSummary = t("No one on shift now")
  if (liveFloor.state === 'unpublished') {
    onShiftSummary = clockedIn
      ? `${t("Schedule not published")} · ${t('{{count}} clocked in', { count: clockedIn })}`
      : t("Schedule not published")
  } else if (workingCount > 0 || clockedIn) {
    onShiftSummary = formatOnShiftSummary(workingCount, clockedIn)
  }

  const scheduledStaff = Number(snapshot.scheduledStaff) || 0
  const coverageGaps = Number(snapshot.coverageGaps) || 0
  let teamScheduledSummary = t("No shifts scheduled today")
  if (scheduledStaff > 0) {
    const scheduledLabel = t('{{count}} scheduled today', { count: scheduledStaff })
    teamScheduledSummary = coverageGaps > 0
      ? `${t('{{count}} scheduled', { count: scheduledStaff })} · ${t('{{count}} uncovered shift', { count: coverageGaps })}`
      : scheduledLabel
  }

  // Next arrival + peak come from the service-day-aware peak helper when
  // the caller computed it (undefined = not computed, fall back to the
  // footer; null = computed, nothing still expected).
  const nextBookingTime = reservationsPeak !== undefined
    ? `${reservationsPeak?.nextTime ?? ''}`.trim()
    : (reservationsFooter?.type === 'next' ? `${reservationsFooter.time ?? ''}`.trim() : '')
  const reservationPeakLine = formatReservationPeakLine(reservationsPeak ?? null)

  let reservationsSummaryLine = reservationsConnected ? t("No reservations today") : t("Reservations not connected")
  if (reservationsConnected) {
    const bookings = Number(reservationsSummary.bookings) || 0
    const guests = Number(serviceSnapshot?.totalCovers ?? reservationsSummary.guests) || 0
    if (bookings > 0) {
      const guestLabel = guests > 0
        ? t('{{count}} guest', { count: guests })
        : ''
      reservationsSummaryLine = guestLabel
        ? `${t('{{count}} booking', { count: bookings })} · ${guestLabel}`
        : t('{{count}} booking today', { count: bookings })
    }
    if (nextBookingTime) {
      reservationsSummaryLine = `${reservationsSummaryLine} · ${formatNextBookingLine(nextBookingTime)}`
    }
  }

  const operationsOpen = Math.max(0, Number(operationsOpenCount) || 0)
  const openChecklistRuns = Math.max(0, Number(tasksOverview.openChecklistRuns) || 0)
  const pastDueChecklistRuns = Math.max(0, Number(tasksOverview.pastDueChecklistRuns) || 0)
  let tasksSummary = tasksConnected ? t("No open tasks today") : t("Tasks not connected")
  const boardHasTasks = tasksConnected && !tasksOverview.showEmptyToday
  if (boardHasTasks || operationsOpen > 0) {
    const active = (tasksConnected ? (Number(tasksOverview.active) || 0) : 0) + operationsOpen
    const overdue = tasksConnected ? (Number(tasksOverview.overdue) || 0) : 0
    const completedToday = tasksConnected ? (Number(tasksOverview.completedToday) || 0) : 0
    // Checklist runs are open work but live in Checklists, not on the task
    // boards. Say the split ("26 open tasks · 5 checklists") so Home
    // reconciles with the boards instead of contradicting them.
    const openChecklists = Math.min(active, openChecklistRuns)
    const overdueChecklists = Math.min(overdue, pastDueChecklistRuns)
    const openTasksOnly = active - openChecklists
    const overdueTasksOnly = overdue - overdueChecklists

    if (active > 0) {
      const parts = []
      if (openTasksOnly > 0 || openChecklists === 0) {
        parts.push(t('{{count}} open task', { count: openTasksOnly }))
      }
      if (openChecklists > 0) {
        parts.push(t('{{count}} checklist', { count: openChecklists }))
      }
      if (overdueChecklists > 0 && overdueTasksOnly > 0) {
        parts.push(t('{{count}} overdue task', { count: overdueTasksOnly }))
        parts.push(t('{{count}} overdue checklist', { count: overdueChecklists }))
      } else if (overdueChecklists > 0) {
        parts.push(t('{{count}} overdue checklist', { count: overdueChecklists }))
      } else if (overdue > 0) {
        parts.push(t('{{count}} overdue', { count: overdue }))
      }
      tasksSummary = parts.join(' · ')
      if (completedToday > 0) {
        tasksSummary = `${tasksSummary} · ${t('{{count}} done today', { count: completedToday })}`
      }
    } else if (overdue > 0) {
      tasksSummary = t('{{count}} overdue task', { count: overdue })
    } else if (completedToday > 0) {
      tasksSummary = t('{{count}} completed today', { count: completedToday })
    }
  }

  let stockSummaryLine = ''
  if (stockConnected) {
    const outCount = Number(stockSummary?.outOfStock) || 0
    const lowCount = Number(stockSummary?.lowStock) || 0
    const pendingDeliveries = (Number(stockOrdersSummary?.awaitingDeliveryCount) || 0)
      + (Number(stockOrdersSummary?.partialCount) || 0)

    const toOrder = Math.max(0, Number(stockSummary?.toOrder) || 0)
    const toOrderLabel = t('{{count}} to order', { count: toOrder })

    if (hasStockModuleData || pendingDeliveries > 0) {
      if (outCount > 0 || lowCount > 0) {
        stockSummaryLine = formatSharedStockHealthLine({ outOfStock: outCount, lowStock: lowCount, toOrder })
      } else if (toOrder > 0) {
        stockSummaryLine = toOrderLabel
      } else if (pendingDeliveries > 0) {
        stockSummaryLine = t('{{count}} delivery pending', { count: pendingDeliveries })
      } else {
        stockSummaryLine = t("Stock levels OK")
      }
    } else {
      stockSummaryLine = t("No products yet")
    }
  }

  // Number-first cards for the redesigned Today: one card per area, the
  // number that matters first, detail second, tone from the data (never
  // from matching words in a sentence). Definitions stay Package F's.
  const nextShiftLabel = `${liveFloor.nextShiftStartLabel ?? ''}`.trim()
  let teamTodayCard
  if (liveFloor.state === 'unpublished') {
    teamTodayCard = {
      primary: t("Schedule not published"),
      secondary: clockedIn ? t('{{count}} clocked in', { count: clockedIn }) : '',
      tone: 'warning',
    }
  } else if (workingCount > 0) {
    teamTodayCard = {
      primary: t('{{count}} on shift', { count: workingCount }),
      secondary: [
        clockedIn !== null ? t('{{count}} clocked in', { count: clockedIn }) : '',
        scheduledStaff > 0 ? t('{{count}} scheduled today', { count: scheduledStaff }) : '',
        coverageGaps > 0 ? t('{{count}} uncovered shift', { count: coverageGaps }) : '',
      ].filter(Boolean).join(' · '),
      tone: coverageGaps > 0 ? 'warning' : 'live',
    }
  } else if (scheduledStaff > 0) {
    teamTodayCard = {
      primary: t("No one on shift now"),
      secondary: [
        nextShiftLabel ? t('Next shift starts at {{time}}', { time: nextShiftLabel }) : '',
        t('{{count}} scheduled today', { count: scheduledStaff }),
        coverageGaps > 0 ? t('{{count}} uncovered shift', { count: coverageGaps }) : '',
      ].filter(Boolean).join(' · '),
      tone: coverageGaps > 0 ? 'warning' : 'default',
    }
  } else {
    teamTodayCard = {
      primary: t("No shifts scheduled today"),
      secondary: '',
      tone: 'muted',
    }
  }

  const cardBookings = reservationsConnected ? (Number(reservationsSummary.bookings) || 0) : 0
  const cardCovers = reservationsConnected
    ? (Number(serviceSnapshot?.totalCovers ?? reservationsSummary.guests) || 0)
    : 0
  // Platon's card (2026-12-19): «14 κρατήσεις · 46 άτομα» together on the
  // main line, then «Επόμενη κράτηση 19:30», then the peak line. No fake
  // next time and no empty peak when nothing is still expected.
  const reservationsCardLines = cardBookings > 0
    ? [
      nextBookingTime ? formatNextBookingLine(nextBookingTime) : t("No upcoming reservations"),
      reservationPeakLine,
    ].filter(Boolean)
    : []
  const reservationsCard = !reservationsConnected
    ? { primary: '—', secondary: t("Reservations not connected"), lines: [], tone: 'muted' }
    : cardBookings > 0
      ? {
        primary: [
          t('{{count}} booking', { count: cardBookings }),
          cardCovers > 0 ? t('{{count}} guest', { count: cardCovers }) : '',
        ].filter(Boolean).join(' · '),
        secondary: reservationsCardLines.join(' · '),
        lines: reservationsCardLines,
        tone: 'default',
      }
      : { primary: t("No reservations today"), secondary: '', lines: [], tone: 'muted' }

  const cardActive = (tasksOverview.showEmptyToday && operationsOpen <= 0)
    ? 0
    : (tasksConnected ? (Number(tasksOverview.active) || 0) : 0) + operationsOpen
  const cardOverdue = tasksConnected ? (Number(tasksOverview.overdue) || 0) : 0
  const cardDone = tasksConnected ? (Number(tasksOverview.completedToday) || 0) : 0
  const cardOpenChecklists = Math.min(cardActive, openChecklistRuns)
  const cardOverdueChecklists = Math.min(cardOverdue, pastDueChecklistRuns)
  const cardOverdueTasksOnly = cardOverdue - cardOverdueChecklists
  let tasksCard
  if (!tasksConnected) {
    tasksCard = { primary: '—', secondary: t("Tasks not connected"), tone: 'muted' }
  } else if (cardOverdue > 0) {
    const split = cardOverdueChecklists > 0 && cardOverdueTasksOnly > 0
      ? ` (${t('{{count}} task', { count: cardOverdueTasksOnly })} + ${t('{{count}} checklist', { count: cardOverdueChecklists })})`
      : ''
    tasksCard = {
      primary: `${t('{{count}} overdue', { count: cardOverdue })}${split}`,
      secondary: [
        t('{{count}} open task', { count: cardActive - cardOpenChecklists }),
        cardOpenChecklists > 0 ? t('{{count}} checklist', { count: cardOpenChecklists }) : '',
        cardDone > 0 ? t('{{count}} done today', { count: cardDone }) : '',
      ].filter(Boolean).join(' · '),
      tone: 'warning',
    }
  } else if (cardActive > 0) {
    tasksCard = {
      primary: t('{{count}} open task', { count: cardActive - cardOpenChecklists }),
      secondary: [
        cardOpenChecklists > 0 ? t('{{count}} checklist', { count: cardOpenChecklists }) : '',
        cardDone > 0 ? t('{{count}} done today', { count: cardDone }) : '',
      ].filter(Boolean).join(' · '),
      tone: 'default',
    }
  } else {
    tasksCard = {
      primary: t("No open tasks today"),
      secondary: cardDone > 0 ? t('{{count}} done today', { count: cardDone }) : '',
      tone: 'muted',
    }
  }

  const cardOut = Number(stockSummary?.outOfStock) || 0
  const cardLow = Number(stockSummary?.lowStock) || 0
  const cardToOrder = Math.max(0, Number(stockSummary?.toOrder) || 0)
  const cardPendingDeliveries = (Number(stockOrdersSummary?.awaitingDeliveryCount) || 0)
    + (Number(stockOrdersSummary?.partialCount) || 0)
  let stockCard
  if (!stockConnected || (!hasStockModuleData && cardPendingDeliveries <= 0)) {
    stockCard = { primary: t("No products yet"), secondary: '', tone: 'muted', quiet: true }
  } else if (cardOut > 0) {
    stockCard = {
      primary: t('{{count}} out', { count: cardOut }),
      secondary: [
        cardLow > 0 ? t('{{count}} low', { count: cardLow }) : '',
        cardToOrder > 0 ? t('{{count}} to order', { count: cardToOrder }) : '',
      ].filter(Boolean).join(' · '),
      tone: 'critical',
      quiet: false,
    }
  } else if (cardLow > 0) {
    stockCard = {
      primary: t('{{count}} low', { count: cardLow }),
      secondary: cardToOrder > 0 ? t('{{count}} to order', { count: cardToOrder }) : '',
      tone: 'warning',
      quiet: false,
    }
  } else if (cardToOrder > 0) {
    stockCard = {
      primary: t('{{count}} to order', { count: cardToOrder }),
      secondary: '',
      tone: 'default',
      quiet: false,
    }
  } else if (cardPendingDeliveries > 0) {
    stockCard = {
      primary: t('{{count}} delivery pending', { count: cardPendingDeliveries }),
      secondary: '',
      tone: 'default',
      quiet: false,
    }
  } else {
    stockCard = { primary: t("Stock levels OK"), secondary: '', tone: 'muted', quiet: true }
  }


  return {
    onShiftSummary,
    onShiftScheduledCount: workingCount,
    clockedInCount: clockedIn,
    scheduleState: liveFloor.state ?? '',
    scheduledStaff,
    coverageGaps,
    reservationsConnected,
    reservationBookings: reservationsConnected ? (Number(reservationsSummary.bookings) || 0) : 0,
    reservationCovers: reservationsConnected
      ? (Number(serviceSnapshot?.totalCovers ?? reservationsSummary.guests) || 0)
      : 0,
    reservationNextTime: nextBookingTime,
    reservationPeak: reservationsPeak ?? null,
    reservationPeakLine,
    tasksConnected,
    tasksOpen: (tasksOverview.showEmptyToday && operationsOpen <= 0)
      ? 0
      : (tasksConnected ? (Number(tasksOverview.active) || 0) : 0) + operationsOpen,
    tasksOverdue: tasksConnected ? (Number(tasksOverview.overdue) || 0) : 0,
    tasksOpenChecklists: tasksConnected ? openChecklistRuns : 0,
    tasksOverdueChecklists: tasksConnected ? pastDueChecklistRuns : 0,
    tasksDone: tasksConnected ? (Number(tasksOverview.completedToday) || 0) : 0,
    stockOut: Number(stockSummary?.outOfStock) || 0,
    stockLow: Number(stockSummary?.lowStock) || 0,
    stockEmpty: stockConnected && !hasStockModuleData && ((Number(stockOrdersSummary?.awaitingDeliveryCount) || 0) + (Number(stockOrdersSummary?.partialCount) || 0)) <= 0,
    teamScheduledSummary,
    teamTodayCard,
    reservationsCard,
    tasksCard,
    stockCard,
    nextShiftStartLabel: nextShiftLabel,
    reservationsSummaryLine,
    tasksSummary,
    stockSummaryLine,
  }
}

export function buildReservationAttentionItems({
  reservations = [],
  reservationsConnected = false,
  nowMinutes = 0,
  todayKey = getCurrentDateKey(),
  now = new Date(),
  serviceSnapshot = null,
  timeZone = '',
} = {}) {
  if (!reservationsConnected) return []

  const snapshot = serviceSnapshot ?? {
    waitingLateCount: 0,
    lateCount: 0,
    waitingCount: 0,
  }
  const items = []

  if (snapshot.waitingLateCount > 0) {
    items.push({
      key: 'reservation:service-pressure',
      category: 'reservation',
      count: snapshot.waitingLateCount,
      tone: snapshot.lateCount > 0 ? 'critical' : 'warning',
      priority: 'urgent',
      label: t('{{count}} guest needs attention', { count: snapshot.waitingLateCount }),
      detail: [
        snapshot.lateCount > 0 ? t('{{count}} late', { count: snapshot.lateCount }) : '',
        snapshot.waitingCount > 0 ? t('{{count}} waiting', { count: snapshot.waitingCount }) : '',
      ].filter(Boolean).join(' · ') || t('{{count}} waiting in lobby', { count: snapshot.waitingCount }),
    })
  }

  const alerts = buildHostReservationAlerts(reservations, nowMinutes, todayKey, now, { timeZone })
  const filteredAlerts = snapshot.waitingLateCount > 0
    ? alerts.filter((alert) => (
      alert.type !== HOST_ALERT_TYPES.LATE
      && alert.type !== HOST_ALERT_TYPES.WAITING_LONG
    ))
    : alerts

  filteredAlerts.slice(0, RESERVATION_ALERT_LIMIT).forEach((alert) => {
    items.push({
      key: `reservation:${alert.id}`,
      category: 'reservation',
      count: 1,
      tone: alert.type === HOST_ALERT_TYPES.LATE ? 'critical' : 'warning',
      priority: alert.type === HOST_ALERT_TYPES.LATE ? 'urgent' : 'reminder',
      label: alert.label,
      detail: alert.type === HOST_ALERT_TYPES.STALE_SEATED
        ? t("Still seated from an earlier date")
        : t("Reservation service"),
      reservationId: alert.reservationId ?? alert.reservation?.id ?? null,
      reservationDate: alert.reservationDate ?? `${alert.reservation?.date ?? ''}`.slice(0, 10),
      canComplete: alert.type === HOST_ALERT_TYPES.STALE_SEATED,
    })
  })

  const hiddenAlerts = filteredAlerts.length - RESERVATION_ALERT_LIMIT
  if (hiddenAlerts > 0) {
    items.push({
      key: 'reservation:more',
      category: 'reservation',
      count: hiddenAlerts,
      tone: 'warning',
      priority: 'reminder',
      label: t('+{{count}} more reservation needs attention', { count: hiddenAlerts }),
      detail: t("Reservation service"),
    })
  }

  return items
}

export function buildAnnouncementAttentionItems({
  announcements = [],
  role = '',
  employeeDepartment = '',
  now = new Date(),
} = {}) {
  return filterAnnouncementsForUser(announcements, {
    role,
    employeeDepartment,
    unreadOnly: true,
    now,
  })
    .filter((announcement) => {
      const priority = normalizeAnnouncementPriority(announcement.priority)
      return priority === 'important' || priority === 'urgent'
    })
    .slice(0, ANNOUNCEMENT_ATTENTION_LIMIT)
    .map((announcement) => {
      const priority = normalizeAnnouncementPriority(announcement.priority)
      return {
        key: `announcement:${announcement.id}`,
        category: 'announcement',
        count: 1,
        tone: priority === 'urgent' ? 'warning' : 'info',
        priority: priority === 'urgent' ? 'urgent' : 'reminder',
        label: `${announcement.title ?? t('Announcement')}`.trim() || t('Announcement'),
        detail: priority === 'urgent' ? t("Urgent announcement") : t("Unread announcement"),
      }
    })
}

export function buildTodayAttentionItems({
  stockAlerts = [],
  inventoryConnected = false,
  hasStockModuleData = false,
  tasks = [],
  todayKey = getCurrentDateKey(),
  issuesSummary = {},
  snapshot = {},
  coverageBreakdown = null,
} = {}) {
  const items = []
  let dueTodayCount = 0
  let dueTodayTotal = 0
  const showStockAlerts = hasStockModuleData || inventoryConnected

  if (showStockAlerts) {
    stockAlerts.forEach((item) => {
      items.push({
        key: `stock:${item.id}`,
        category: 'stock',
        // How many underlying things this row represents; the Attention
        // header is the sum of these counts, not the number of rows.
        count: item.isOverflow ? Math.max(1, Number(item.overflowCount) || 1) : 1,
        // Machine-readable state so Insights never compares localized
        // detail text ('Low' vs 'Χαμηλά') to count shown rows.
        stockState: item.isOverflow ? 'overflow' : (item.severity === 'critical' ? 'out' : 'low'),
        tone: item.severity === 'critical' ? 'critical' : 'warning',
        priority: item.severity === 'critical' ? 'urgent' : 'reminder',
        label: item.name,
        detail: item.isOverflow ? t('To order') : (item.severity === 'critical' ? t("Out of stock") : t('Low')),
      })
    })
  }

  ;(tasks ?? []).forEach((task) => {
    if (!isTaskOpen(task)) return

    const dueDate = normalizeTaskDateKey(task?.dueDate ?? task?.due_date)
    const title = `${task?.title ?? task?.name ?? t('Task')}`.trim() || t('Task')

    if (isTaskOverdue(task, todayKey)) {
      items.push({
        key: `task:${task.id}`,
        category: 'task',
        count: 1,
        tone: 'warning',
        priority: 'urgent',
        label: title,
        detail: t("Overdue task"),
      })
      return
    }

    if (dueDate === todayKey) {
      dueTodayTotal += 1
      if (dueTodayCount < DUE_TODAY_TASK_LIMIT) {
        dueTodayCount += 1
        items.push({
          key: `task-due:${task.id}`,
          category: 'task',
          count: 1,
          tone: 'info',
          priority: 'reminder',
          label: title,
          detail: t("Due today"),
        })
      }
    }
  })

  const overdueTaskItems = items.filter((item) => item.key.startsWith('task:'))
  if (overdueTaskItems.length > 5) {
    const hiddenOverdue = overdueTaskItems.length - 5
    const keep = new Set(overdueTaskItems.slice(0, 5).map((item) => item.key))
    for (let index = items.length - 1; index >= 0; index -= 1) {
      const item = items[index]
      if (item.key.startsWith('task:') && !keep.has(item.key)) {
        items.splice(index, 1)
      }
    }
    items.push({
      key: 'task:more-overdue',
      category: 'task',
      count: hiddenOverdue,
      tone: 'warning',
      priority: 'urgent',
      label: t('+{{count}} more overdue task', { count: hiddenOverdue }),
      detail: t("Overdue task"),
    })
  }

  const hiddenDueToday = dueTodayTotal - dueTodayCount
  if (hiddenDueToday > 0) {
    items.push({
      key: 'task-due:more',
      category: 'task',
      count: hiddenDueToday,
      tone: 'info',
      priority: 'reminder',
      label: t('+{{count}} more task due today', { count: hiddenDueToday }),
      detail: t("Due today"),
    })
  }

  const issueCount = Number(issuesSummary.count ?? snapshot.issues) || 0
  if (issueCount > 0) {
    const scheduleDetail = buildScheduleAttentionDetail(snapshot, coverageBreakdown)
      || issuesSummary.message
      || t("Review today's schedule")

    items.push({
      key: 'schedule-issues',
      category: 'schedule',
      count: issueCount,
      tone: issueCount >= 3 ? 'critical' : 'warning',
      priority: issueCount >= 3 ? 'urgent' : 'reminder',
      label: t('{{count}} schedule issue', { count: issueCount }),
      detail: scheduleDetail,
    })
  }

  return items
}

export function buildTodayServiceTimeline({
  timelineEvents = [],
  tasks = [],
  todayKey = getCurrentDateKey(),
  tasksConnected = false,
} = {}) {
  // Actionable tasks only. Team updates and meetings belong in announcements.
  const events = [...(timelineEvents ?? [])]

  if (tasksConnected) {
    // Overdue tasks live in Attention and the Tasks card; the timeline
    // keeps ONE summary line instead of flooding the day with them.
    let overdueCount = 0
    ;(tasks ?? []).forEach((task) => {
      if (!isTaskOpen(task)) return

      const dueDate = normalizeTaskDateKey(task?.dueDate ?? task?.due_date)
      if (!dueDate || dueDate > todayKey) return

      const dueTime = normalizeTimeValue(task?.dueTime ?? task?.due_time)
      const title = `${task?.title ?? task?.name ?? t('Task')}`.trim() || t('Task')
      const isOverdue = isTaskOverdue(task, todayKey)
      const department = `${task?.department ?? 'Task'}`.trim() || 'Task'

      if (isOverdue) {
        overdueCount += 1
        return
      }

      events.push({
        key: `task:${task.id}`,
        time: dueTime || '23:59',
        timeLabel: dueTime ? formatTime24(dueTime) : t('Today'),
        title,
        note: department,
        isOverdue: false,
        taskStatus: 'pending',
        type: 'task',
      })
    })
    if (overdueCount > 0) {
      events.push({
        key: 'task:overdue-summary',
        time: '00:00',
        timeLabel: t('Today'),
        title: t('{{count}} overdue task', { count: overdueCount }),
        note: t("See Attention"),
        isOverdue: true,
        taskStatus: 'overdue',
        type: 'task',
      })
    }
  }

  return events.sort((left, right) => (
    (parseTimeToMinutes(left.time) ?? 0) - (parseTimeToMinutes(right.time) ?? 0)
  ))
}

/**
 * Today reads the same stock catalog and orders as the Stock screens.
 * Those screens load on visit; the dashboard has to request the same snapshot.
 *
 * @param {{
 *   canAccessStock?: boolean,
 *   activeView?: string,
 *   useMobileExperience?: boolean,
 *   isManagerMobileShell?: boolean,
 *   mobileExpandedView?: string,
 *   mobileManagerTab?: string,
 * }} [input]
 * @returns {boolean}
 */
export function shouldLoadOperationalStockSnapshot({
  canAccessStock = false,
  activeView = '',
  useMobileExperience = false,
  isManagerMobileShell = false,
  mobileExpandedView = '',
  mobileManagerTab = '',
} = {}) {
  if (!canAccessStock) return false
  const expanded = Boolean(`${mobileExpandedView ?? ''}`.trim())
  if (activeView === 'today' && !expanded) {
    if (!useMobileExperience || isManagerMobileShell) return true
  }
  return Boolean(
    isManagerMobileShell
    && !expanded
    && mobileManagerTab === 'today',
  )
}
