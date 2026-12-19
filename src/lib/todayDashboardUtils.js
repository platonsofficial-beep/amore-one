import { formatTime24, formatTimeRange24, normalizeTimeValue } from './timeFormatUtils'
import { isTerminalReservationStatus } from './reservationHostStatus'
import { parseTimeToMinutes } from './shiftHoursUtils'
import { getWorkspaceNowMinutes } from './employeeTodayStatusUtils'
import { sumAttentionItemCounts } from './todayAttentionPresentationUtils'
import { classifyShiftNow } from './shiftActiveUtils'
import { getCurrentDateKey } from './currentDateUtils'
import { SERVICE_DAY_CUTOFF_MINUTES } from './serviceDayUtils'
import { t, liveLabels } from '../i18n/i18n'

export function getTimelineNowMinutes(now = new Date(), timeZone = '') {
  const resolved = getWorkspaceNowMinutes(now, timeZone)
  const raw = Number.isFinite(resolved?.minutes) ? resolved.minutes : 0
  return ((raw % 1440) + 1440) % 1440
}

function formatTimelineNowLabel(minutes) {
  const hours = Math.floor(minutes / 60)
  const mins = minutes % 60
  return formatTime24(`${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`)
}

export const TIMELINE_PREVIEW_LIMIT = 10
export const TIMELINE_SCROLL_LIMIT = 10

const TIMELINE_GROUP_ORDER = [
  { type: 'shift', label: 'Team' },
  { type: 'reservation', label: 'Reservations' },
  { type: 'task', label: 'Tasks' },
]

function formatTeamTodayCoverageCopy(label = '') {
  const text = `${label ?? ''}`.trim()
  if (!text) return text

  return text
    .replace(/\b(\d+)\s+coverage gaps\b/gi, '$1 uncovered shifts')
    .replace(/\b1\s+coverage gap\b/gi, '1 uncovered shift')
    .replace(/\b(\d+)\s+gaps\b/gi, '$1 uncovered shifts')
    .replace(/\b1\s+gap\b/gi, '1 uncovered shift')
}

function getShiftTimelineState(event, nowMinutes, context = {}) {
  if (!Number.isFinite(nowMinutes)) return 'upcoming'
  const startMinutes = parseTimeToMinutes(normalizeTimeValue(event?.time ?? event?.startTime))
  const endMinutes = parseTimeToMinutes(normalizeTimeValue(event?.endTime))
  if (startMinutes === null || endMinutes === null || startMinutes === endMinutes) return 'upcoming'

  // With a real date on the event, classify against the calendar day:
  // tonight's 18:00–03:00 is upcoming at 02:04, yesterday's is working.
  if (event?.date && context?.calendarDayKey) {
    const classification = classifyShiftNow(
      { dateKey: event.date, startMinutes, endMinutes },
      { todayKey: context.calendarDayKey, nowMinutes },
    )
    if (classification === 'active') return 'working'
    if (classification === 'finished') return 'finished'
    return 'upcoming'
  }

  // No date: the event belongs to the service day being shown. Before the
  // early-morning cutoff an overnight shift that ends after now is the
  // night crew still working; later in the day it has not started yet.
  const overnight = endMinutes <= startMinutes
  if (overnight && nowMinutes < SERVICE_DAY_CUTOFF_MINUTES) {
    return nowMinutes < endMinutes ? 'working' : 'finished'
  }
  if (nowMinutes >= startMinutes && (overnight || nowMinutes < endMinutes)) return 'working'
  if (!overnight && nowMinutes >= endMinutes) return 'finished'
  return 'upcoming'
}

export function getTimelineEventStatus(event, nowMinutes = null, context = {}) {
  if (event?.type === 'shift') {
    const state = getShiftTimelineState(event, nowMinutes, context)
    if (state === 'working') {
      return { icon: '🟢', state: 'working', tone: 'live' }
    }
    if (state === 'finished') {
      return { icon: '⚫', state: 'finished', tone: 'completed' }
    }
    return { icon: '🟡', state: 'upcoming', tone: 'upcoming' }
  }

  if (event?.type === 'reservation') {
    if (isTimelineReservationFinished(event)) {
      return { icon: '⚫', state: 'completed', tone: 'completed' }
    }
    const isUpcoming = Number.isFinite(nowMinutes) && getEventSortMinutes(event) > nowMinutes
    return {
      icon: '🟡',
      state: isUpcoming ? 'upcoming' : 'active',
      tone: 'upcoming',
    }
  }

  if (event?.type === 'task') {
    if (event?.taskStatus === 'completed' || event?.isCompleted) {
      return { icon: '⚫', state: 'completed', tone: 'completed' }
    }
    if (event?.isOverdue || event?.taskStatus === 'overdue') {
      return { icon: '🔴', state: 'overdue', tone: 'attention' }
    }
    return { icon: '🟡', state: 'pending', tone: 'upcoming' }
  }

  return { icon: '🟡', state: 'neutral', tone: 'upcoming' }
}

export function isTimelineEventActiveNow(event, nowMinutes, context = {}) {
  if (event?.type === 'shift') {
    return getShiftTimelineState(event, nowMinutes, context) === 'working'
  }
  if (event?.type === 'task') {
    return Boolean(event?.isOverdue || event?.taskStatus === 'overdue')
  }
  return false
}

function isTimelineReservationFinished(event) {
  const status = `${event?.reservationStatus ?? ''}`.trim()
  if (!status) return false
  return isTerminalReservationStatus(status)
}

export function isTimelineEventCompleted(event, nowMinutes, context = {}) {
  if (event?.type === 'shift') {
    return getShiftTimelineState(event, nowMinutes, context) === 'finished'
  }
  if (event?.type === 'reservation') {
    if (`${event?.reservationStatus ?? ''}`.trim()) {
      return isTimelineReservationFinished(event)
    }
    return Number.isFinite(nowMinutes) && getEventSortMinutes(event) <= nowMinutes
  }
  if (event?.type === 'task') {
    return Boolean(event?.taskStatus === 'completed' || event?.isCompleted)
  }
  return false
}

export function formatTimelineEventRow(event, nowMinutes = null, context = {}) {
  const status = getTimelineEventStatus(event, nowMinutes, context)

  if (event?.type === 'shift') {
    const role = `${event.role ?? event.note ?? ''}`.trim()
    const area = `${event.area ?? ''}`.trim()
    const detail = role || area
    const startTime = normalizeTimeValue(event?.time ?? event?.startTime)
    const endTime = normalizeTimeValue(event?.endTime)
    const endLabel = event.endTimeLabel || formatTime24(endTime)
    const rangeLabel = formatTimeRange24(startTime, endTime, ' - ')

    if (status.state === 'finished') {
      return {
        key: event.key,
        type: event.type,
        timeLabel: '',
        title: event.title,
        meta: rangeLabel ? t('Completed shift · {{range}}', { range: rangeLabel }) : t("Completed shift"),
        status,
        isFinishedShift: true,
        isCompletedItem: true,
        isCompactRow: true,
      }
    }

    if (status.state === 'working') {
      return {
        key: event.key,
        type: event.type,
        timeLabel: event.timeLabel,
        title: event.title,
        detail,
        meta: endLabel ? t("Working · until {{time}}", { time: endLabel }) : t("Working"),
        status,
        isFinishedShift: false,
        isCompletedItem: false,
        isCompactRow: false,
      }
    }

    return {
      key: event.key,
      type: event.type,
      timeLabel: event.timeLabel,
      title: event.title,
      detail,
      meta: endLabel ? t('until {{time}}', { time: endLabel }) : '',
      status,
      isFinishedShift: false,
      isCompletedItem: false,
      isCompactRow: false,
    }
  }

  if (event?.type === 'reservation') {
    const guestName = `${event.guestName ?? event.title ?? t('Guest')}`.replace(/ reservation$/i, '').trim() || t('Guest')
    const guests = Number(event.guests)
    const guestsLabel = Number.isFinite(guests) && guests > 0 ? t('{{count}} guest', { count: guests }) : ''
    const tableNumber = `${event.tableNumber ?? ''}`.trim()
    const tableLabel = tableNumber ? t('Table {{table}}', { table: tableNumber }) : ''
    const subtitle = [guestsLabel, tableLabel].filter(Boolean).join(' · ') || event.note || ''
    const isCompletedItem = status.state === 'completed'

    return {
      key: event.key,
      type: event.type,
      timeLabel: isCompletedItem ? '' : event.timeLabel,
      title: guestName,
      meta: isCompletedItem ? subtitle : '',
      subtitle: isCompletedItem ? '' : subtitle,
      status,
      isCompletedItem,
      isCompactRow: isCompletedItem,
    }
  }

  if (event?.type === 'task') {
    const isCompletedItem = status.state === 'completed'
    const subtitle = isCompletedItem
      ? t('Completed')
      : event.isOverdue || event.taskStatus === 'overdue'
        ? t('Overdue')
        : `${event.note ?? t('Pending')}`.trim() || t('Pending')

    return {
      key: event.key,
      type: event.type,
      timeLabel: isCompletedItem ? '' : event.timeLabel,
      title: event.title,
      meta: isCompletedItem ? subtitle : '',
      subtitle: isCompletedItem ? '' : subtitle,
      status,
      isCompletedItem,
      isCompactRow: isCompletedItem,
    }
  }

  return {
    key: event.key,
    type: event.type,
    timeLabel: event.timeLabel,
    title: event.title,
    subtitle: event.note || '',
    status,
  }
}

export function groupTimelineEvents(events = []) {
  const groups = TIMELINE_GROUP_ORDER.map((group) => ({
    ...group,
    label: t(group.label),
    events: [],
  }))

  const groupByType = new Map(groups.map((group) => [group.type, group]))

  ;(events ?? []).forEach((event) => {
    const group = groupByType.get(event?.type)
    if (group) {
      group.events.push(event)
    }
  })

  return groups.filter((group) => group.events.length > 0)
}

export function formatTodayTimelineCollapsedSummary(events = [], { isLoading = false, now = new Date(), timeZone = '' } = {}) {
  if (isLoading) return t('Loading…')
  if (!events.length) return t("No events today")

  const nowMinutes = getTimelineNowMinutes(now, timeZone)
  const shiftEvents = events.filter((event) => event.type === 'shift')
  const reservationEvents = events.filter((event) => event.type === 'reservation')
  const taskEvents = events.filter((event) => event.type === 'task')

  const workingCount = shiftEvents.filter((event) => getShiftTimelineState(event, nowMinutes, { calendarDayKey: getCurrentDateKey(now, timeZone) }) === 'working').length
  const staffLabel = workingCount > 0
    ? t('{{count}} staff member working', { count: workingCount })
    : t('{{count}} shift scheduled', { count: shiftEvents.length })

  let reservationLabel = ''
  const upcomingReservation = reservationEvents.find((event) => {
    const minutes = parseTimeToMinutes(normalizeTimeValue(event.time))
    return minutes === null || minutes >= nowMinutes
  }) ?? reservationEvents[0]

  if (upcomingReservation?.timeLabel) {
    reservationLabel = t('Next reservation {{time}}', { time: upcomingReservation.timeLabel })
  }

  const pendingTasks = taskEvents.filter((event) => !event.isCompleted && event.taskStatus !== 'completed').length
  const taskLabel = pendingTasks > 0
    ? t('{{count}} task', { count: pendingTasks })
    : ''

  return [staffLabel, reservationLabel, taskLabel].filter(Boolean).join(' · ')
}

export function formatTeamTodayCollapsedSummary({
  groups = [],
  teamStatus = {},
  isLoading = false,
} = {}) {
  if (isLoading) return t('Loading…')

  const memberCount = groups.reduce((sum, group) => sum + group.members.length, 0)
  if (memberCount === 0) return t("No shifts scheduled today")

  const workingMatch = `${teamStatus.scheduleValue ?? ''}`.match(/(\d+)/)
  const workingCount = workingMatch ? Number(workingMatch[1]) : 0
  const workingLabel = workingCount > 0
    ? t('{{count}} working now (summary)', { count: workingCount })
    : t("No one on shift yet")

  const coverageLabel = teamStatus.coverageTone === 'ok'
    ? t("Service covered")
    : formatTeamTodayCoverageCopy(teamStatus.coverageDetail || teamStatus.coverageValue || t("Review coverage"))

  return `${workingLabel} · ${coverageLabel}`
}

export function formatAttentionCollapsedSummary(items = []) {
  if (!items.length) return t("Nothing needs attention")

  // Counts are underlying things, not rows: "4 schedule issues" is 4.
  const urgentItems = items.filter((item) => item.priority === 'urgent' || item.tone === 'critical')
  const reminderItems = items.filter((item) => !(item.priority === 'urgent' || item.tone === 'critical'))
  const urgentCount = sumAttentionItemCounts(urgentItems)
  const reminderCount = sumAttentionItemCounts(reminderItems)

  const parts = []
  if (urgentCount > 0) {
    parts.push(t('{{count}} needs attention', { count: urgentCount }))
  }
  if (reminderCount > 0) {
    parts.push(t('{{count}} reminder', { count: reminderCount }))
  }

  return parts.join(' · ') || t("All clear for now")
}

export function formatQuickActionsCollapsedSummary(actions = []) {
  const labels = (actions ?? [])
    .filter((action) => action.available)
    .map((action) => {
      if (action.id === 'add-reservation') return t("Create reservation")
      if (action.id === 'add-task') return t("Add task")
      return action.label
    })

  return labels.join(' · ') || t("Quick actions")
}

export function hasUrgentAttentionItems(items = []) {
  return (items ?? []).some((item) => item.priority === 'urgent' || item.tone === 'critical')
}

export const TIMELINE_LEGEND_ITEMS = liveLabels(() => ([
  { key: 'live', label: 'Live', icon: '🟢', tone: 'live' },
  { key: 'upcoming', label: 'Upcoming', icon: '🟡', tone: 'upcoming' },
  { key: 'completed', label: 'Completed', icon: '⚫', tone: 'completed' },
  { key: 'attention', label: t("Needs attention"), icon: '🔴', tone: 'attention' },
]))

export function filterTimelineEventsForDayFlow(events = []) {
  return (events ?? []).filter((event) => {
    if (event?.type !== 'task') return true
    const label = `${event?.timeLabel ?? ''}`.trim().toLowerCase()
    return label !== 'today' && label !== t('Today').toLowerCase()
  })
}

function getEventSortMinutes(event) {
  const minutes = parseTimeToMinutes(normalizeTimeValue(event?.time ?? event?.startTime))
  if (minutes !== null) return minutes
  return 0
}

function compareTimelineEventsByTime(left, right) {
  const leftMinutes = getEventSortMinutes(left)
  const rightMinutes = getEventSortMinutes(right)
  if (leftMinutes !== rightMinutes) return leftMinutes - rightMinutes

  const typeOrder = { shift: 0, reservation: 1, task: 2 }
  const leftOrder = typeOrder[left?.type] ?? 9
  const rightOrder = typeOrder[right?.type] ?? 9
  if (leftOrder !== rightOrder) return leftOrder - rightOrder

  return `${left?.title ?? ''}`.localeCompare(`${right?.title ?? ''}`)
}

export function sortTimelineEventsChronologically(events = [], now = new Date(), timeZone = '', context = {}) {
  const filtered = filterTimelineEventsForDayFlow(events)
  const nowMinutes = getTimelineNowMinutes(now, timeZone)
  const activeNow = []
  const upcoming = []
  const completed = []

  filtered.forEach((event) => {
    if (isTimelineEventActiveNow(event, nowMinutes, context)) {
      activeNow.push(event)
      return
    }
    if (isTimelineEventCompleted(event, nowMinutes, context)) {
      completed.push(event)
      return
    }
    upcoming.push(event)
  })

  activeNow.sort(compareTimelineEventsByTime)
  upcoming.sort(compareTimelineEventsByTime)
  completed.sort(compareTimelineEventsByTime)

  return [...activeNow, ...upcoming, ...completed]
}

export function partitionTimelineEvents(events = [], now = new Date(), timeZone = '', context = {}) {
  const sorted = sortTimelineEventsChronologically(events, now, timeZone, context)
  const nowMinutes = getTimelineNowMinutes(now, timeZone)
  const activeAndUpcoming = sorted.filter((event) => !isTimelineEventCompleted(event, nowMinutes, context))
  const completed = sorted.filter((event) => isTimelineEventCompleted(event, nowMinutes, context))
  return { activeAndUpcoming, completed }
}

function isEventUpcoming(event, nowMinutes, context = {}) {
  if (isTimelineEventActiveNow(event, nowMinutes, context)) return false
  if (isTimelineEventCompleted(event, nowMinutes, context)) return false

  if (event?.type === 'shift') {
    return getShiftTimelineState(event, nowMinutes, context) === 'upcoming'
  }

  if (event?.type === 'reservation') {
    return getEventSortMinutes(event) > nowMinutes
  }

  if (event?.type === 'task') {
    return getEventSortMinutes(event) > nowMinutes
  }

  return getEventSortMinutes(event) > nowMinutes
}

export function buildTimelineEventRows(events = [], {
  now = new Date(),
  showNow = false,
  timeZone = '',
  calendarDayKey = '',
} = {}) {
  const context = { calendarDayKey }
  const nowMinutes = getTimelineNowMinutes(now, timeZone)
  const nowLabel = formatTimelineNowLabel(nowMinutes)
  const rows = []
  let nowInserted = false

  events.forEach((event) => {
    if (showNow && !nowInserted && isEventUpcoming(event, nowMinutes, context)) {
      rows.push({
        kind: 'now',
        key: `timeline-now-${rows.length}`,
        label: nowLabel,
      })
      nowInserted = true
    }

    rows.push({
      kind: 'event',
      key: event.key,
      event,
    })
  })

  if (showNow && !nowInserted && events.length > 0) {
    rows.push({
      kind: 'now',
      key: 'timeline-now-end',
      label: nowLabel,
    })
  }

  return rows
}

export function buildTimelineDisplayRows(events = [], {
  now = new Date(),
  showNow = false,
  timeZone = '',
} = {}) {
  const { activeAndUpcoming, completed } = partitionTimelineEvents(events, now, timeZone)

  return {
    activeRows: buildTimelineEventRows(activeAndUpcoming, { now, showNow, timeZone }),
    completedRows: buildTimelineEventRows(completed, { now, showNow: false, timeZone }),
    completedCount: completed.length,
    activeCount: activeAndUpcoming.length,
  }
}

export function shouldShowTimelineNowMarker({ todayKey = '', currentDateKey = '' } = {}) {
  if (!todayKey || !currentDateKey) return false
  return todayKey === currentDateKey
}
