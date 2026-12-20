import { isOperationsTaskOverdue } from './operationsBrowse'
import { normalizeOperationsTaskDate } from './operationsUtils'
import { isTaskOpen } from './taskStatus'
import { t } from '../i18n/i18n'

export const TODAY_ATTENTION_DESTINATION_VIEWS = new Set([
  'today',
  'stock',
  'operations',
  'team',
  'reservations',
  'time-clock',
])

const DUE_TODAY_OPERATIONS_TASK_LIMIT = 3

function extractAttentionKeyId(key, prefix) {
  const raw = `${key ?? ''}`.slice(prefix.length).trim()
  return raw || null
}

export function resolveTodayAttentionDestination(item, permissions = {}) {
  const key = `${item?.key ?? ''}`

  if (key.startsWith('stock:') || key.startsWith('stock-module:')) {
    if (!permissions.canViewStock) return null
    return { view: 'stock', section: 'dashboard' }
  }

  if (key === 'orders:awaiting' || key === 'orders:partial') {
    if (!permissions.canViewStock) return null
    return { view: 'stock', section: 'orders', action: 'receive-deliveries' }
  }

  if (key === 'orders:draft') {
    if (!permissions.canViewStock) return null
    return { view: 'stock', section: 'orders' }
  }

  if (key.startsWith('task:') || key.startsWith('task-due:')) {
    if (!permissions.canViewTasks) return null
    // Remainder rows ("+N more overdue tasks") open the task list itself.
    if (key === 'task:more-overdue' || key === 'task-due:more') {
      return { view: 'operations', section: 'dashboard' }
    }
    const taskId = extractAttentionKeyId(
      key,
      key.startsWith('task-due:') ? 'task-due:' : 'task:',
    )
    return { view: 'operations', section: 'dashboard', taskId }
  }

  if (key === 'schedule-unpublished') {
    if (!permissions.canViewSchedule) return null
    return { view: 'team', section: 'schedule', action: 'publish' }
  }

  if (key.startsWith('leave:')) {
    // Leave approvals live in the manager leave inbox. Readers who may
    // not see the queue get no row and no action. (Legacy callers that
    // do not pass canViewLeaveQueue fall back to schedule access.)
    const allowed = permissions.canViewLeaveQueue ?? permissions.canViewSchedule
    if (!allowed) return null
    return { view: 'team', section: 'members', action: 'leave-inbox' }
  }

  if (key === 'clock:forgotten') {
    // Forgotten clock-outs are fixed on the attendance board.
    const allowed = permissions.canManageAttendance ?? permissions.canViewSchedule
    if (!allowed) return null
    if (permissions.canManageAttendance) {
      return { view: 'time-clock', section: 'today', action: 'attendance' }
    }
    return { view: 'team', section: 'today' }
  }

  if (key.startsWith('clock:')) {
    if (!permissions.canViewSchedule) return null
    return { view: 'team', section: 'today' }
  }

  if (key === 'schedule-issues') {
    if (!permissions.canViewSchedule) return null
    return { view: 'team', section: 'schedule' }
  }

  if (key.startsWith('reservation:')) {
    if (!permissions.canViewReservations) return null
    const reservationId = item?.reservationId ?? null
    if (reservationId) {
      const dateKey = `${item?.reservationDate ?? ''}`.slice(0, 10)
      return {
        view: 'reservations',
        action: 'host',
        reservationId,
        ...(dateKey ? { dateKey } : {}),
      }
    }
    return { view: 'reservations' }
  }

  if (key.startsWith('announcement:')) {
    const announcementId = extractAttentionKeyId(key, 'announcement:')
    return {
      view: 'today',
      action: 'announcements',
      announcementId,
    }
  }

  return null
}

export function isTodayAttentionItemActionable(item, permissions = {}) {
  return resolveTodayAttentionDestination(item, permissions) !== null
}

function formatDestinationAction(destination) {
  if (!destination) return 'Open'

  if (destination.view === 'stock') {
    if (destination.action === 'receive-deliveries') return t("Receive delivery")
    if (destination.section === 'orders') return t("Open stock orders")
    return t("Open stock")
  }

  if (destination.view === 'operations' && destination.section === 'dashboard' && destination.taskId) {
    return t("Open task")
  }

  if (destination.view === 'team' && destination.section === 'schedule') {
    return t("Open schedule")
  }

  if (destination.action === 'leave-inbox') {
    return t("Leave inbox")
  }

  if (destination.view === 'time-clock') {
    return t("Fix time")
  }

  if (destination.view === 'reservations') {
    return destination.action === 'host' ? t("Open reservation in host view") : t("Open reservations")
  }

  if (destination.view === 'today' && destination.action === 'announcements') {
    return t("View announcement")
  }

  return 'Open'
}

export function formatTodayAttentionActionLabel(item, destination = null) {
  const label = `${item?.label ?? t("Attention item")}`.trim() || t("Attention item")
  const detail = `${item?.detail ?? ''}`.trim()
  const action = formatDestinationAction(destination)

  return detail ? `${action}: ${label}. ${detail}` : `${action}: ${label}`
}

export function buildOperationsTaskAttentionItems(tasks = [], todayKey = '') {
  const items = []
  let dueTodayCount = 0
  let dueTodayTotal = 0

  ;(tasks ?? []).forEach((task) => {
    if (!isTaskOpen(task)) return

    const dueDate = normalizeOperationsTaskDate(task?.dueDate ?? task?.due_date)
    const title = `${task?.title ?? ''}`.trim() || 'Task'

    if (isOperationsTaskOverdue(task, todayKey)) {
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
      if (dueTodayCount < DUE_TODAY_OPERATIONS_TASK_LIMIT) {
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

  return items
}

export function getTodayAttentionItemA11y(item, permissions = {}) {
  const destination = resolveTodayAttentionDestination(item, permissions)
  const isActionable = destination !== null

  return {
    destination,
    isActionable,
    actionLabel: isActionable ? formatTodayAttentionActionLabel(item, destination) : '',
  }
}
