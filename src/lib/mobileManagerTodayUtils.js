import {
  buildAnnouncementAttentionItems,
  buildReservationAttentionItems,
  buildTodayAttentionItems,
  sortTodayAttentionItems,
} from './todayViewUtils'
import { buildOperationsTaskAttentionItems } from './todayAttentionNavigation'
import { compareOperationsTasksByWorkflow } from './operationsBrowse'
import { isTaskCompleted, isTaskOpen } from './taskStatus'
import { t } from '../i18n/i18n'

export function buildManagerMobileAttentionItems({
  attentionItems = [],
  stockOrdersSummary = null,
  stockSummary = null,
  hasStockModuleData = false,
} = {}) {
  const items = [...attentionItems]
  const existingKeys = new Set(items.map((item) => item.key))

  const awaiting = Number(stockOrdersSummary?.awaitingDeliveryCount) || 0
  const partial = Number(stockOrdersSummary?.partialCount) || 0
  const drafts = Number(stockOrdersSummary?.draftCount) || 0

  if (awaiting > 0 && !existingKeys.has('orders:awaiting')) {
    items.unshift({
      key: 'orders:awaiting',
      category: 'stock',
      count: awaiting,
      tone: 'info',
      priority: 'urgent',
      label: t('{{count}} delivery awaiting receipt', { count: awaiting }),
      detail: t("Sent supplier orders waiting"),
      actionLabel: t("Receive delivery"),
    })
  }

  if (partial > 0 && !existingKeys.has('orders:partial')) {
    items.unshift({
      key: 'orders:partial',
      category: 'stock',
      count: partial,
      tone: 'info',
      priority: 'urgent',
      label: t('{{count}} partial order open', { count: partial }),
      detail: t("Continue receiving stock"),
      actionLabel: t("Receive delivery"),
    })
  }

  if (drafts > 0 && !existingKeys.has('orders:draft')) {
    items.push({
      key: 'orders:draft',
      category: 'stock',
      count: drafts,
      tone: 'warning',
      priority: 'reminder',
      label: t('{{count}} order to review', { count: drafts }),
      detail: t("Review before sending to supplier"),
    })
  }

  if (hasStockModuleData && stockSummary) {
    const outCount = Number(stockSummary.outOfStock) || 0
    const lowCount = Number(stockSummary.lowStock) || 0
    const hasStockAttention = items.some((item) => item.key.startsWith('stock:'))

    if (outCount > 0 && !hasStockAttention && !existingKeys.has('stock-module:out')) {
      items.unshift({
        key: 'stock-module:out',
        category: 'stock',
        count: outCount,
        stockState: 'out',
        tone: 'critical',
        priority: 'urgent',
        label: t('{{count}} item out', { count: outCount }),
        detail: t("Check stock levels"),
      })
    } else if (lowCount > 0 && !hasStockAttention && !existingKeys.has('stock-module:low')) {
      items.unshift({
        key: 'stock-module:low',
        category: 'stock',
        count: lowCount,
        stockState: 'low',
        tone: 'warning',
        priority: 'reminder',
        label: t('{{count}} item low', { count: lowCount }),
        detail: t("Check stock levels"),
      })
    }
  }

  return items
}

export function buildTodayCommandCenterAttentionItems({
  stockAlerts = [],
  inventoryConnected = false,
  operationsTasks = [],
  todayKey = '',
  issuesSummary = {},
  snapshot = {},
  reservations = [],
  reservationsConnected = false,
  nowMinutes = 0,
  now = new Date(),
  serviceSnapshot = null,
  timeZone = '',
  stockOrdersSummary = null,
  stockSummary = null,
  hasStockModuleData = false,
  coverageBreakdown = null,
  announcements = [],
  announcementRole = '',
  announcementEmployeeDepartment = '',
  scheduleState = '',
  // null = not loaded yet / load failed / not visible to this reader:
  // no row is invented, and the caller must not claim «All quiet» either
  // (see isTodayAllQuiet + the attention load status).
  pendingLeaveCount = null,
  forgottenClockOutCount = null,
  lateCount = 0,
} = {}) {
  const baseItems = buildTodayAttentionItems({
    stockAlerts,
    inventoryConnected,
    hasStockModuleData,
    tasks: [],
    todayKey,
    issuesSummary,
    snapshot,
    coverageBreakdown,
  })

  const taskItems = buildOperationsTaskAttentionItems(operationsTasks, todayKey)

  const reservationItems = buildReservationAttentionItems({
    reservations,
    reservationsConnected,
    nowMinutes,
    todayKey,
    now,
    serviceSnapshot,
    timeZone,
  })

  const announcementItems = buildAnnouncementAttentionItems({
    announcements,
    role: announcementRole,
    employeeDepartment: announcementEmployeeDepartment,
    now,
  })

  const rootItems = []
  if (scheduleState === 'unpublished') {
    rootItems.push({
      key: 'schedule-unpublished',
      category: 'schedule',
      count: 1,
      tone: 'warning',
      priority: 'urgent',
      label: t("Schedule not published"),
      detail: t("Publish it so the team can see their shifts"),
      actionLabel: t("Publish"),
    })
  }
  if (Number(forgottenClockOutCount) > 0) {
    rootItems.push({
      key: 'clock:forgotten',
      category: 'schedule',
      count: Number(forgottenClockOutCount),
      tone: 'critical',
      priority: 'urgent',
      label: t('{{count}} forgotten clock-out', { count: Number(forgottenClockOutCount) }),
      detail: t("Fix the time so hours are counted right"),
      actionLabel: t("Fix time"),
    })
  }
  if (Number(lateCount) > 0) {
    rootItems.push({
      key: 'clock:late',
      category: 'schedule',
      count: Number(lateCount),
      tone: 'warning',
      priority: 'urgent',
      label: t('{{count}} not clocked in yet', { count: Number(lateCount) }),
      detail: t("Their shift has started"),
      actionLabel: t("View team"),
    })
  }
  if (Number(pendingLeaveCount) > 0) {
    rootItems.push({
      key: 'leave:pending',
      category: 'schedule',
      count: Number(pendingLeaveCount),
      tone: 'warning',
      priority: 'reminder',
      label: t('{{count}} leave request to approve', { count: Number(pendingLeaveCount) }),
      detail: t("Leave"),
      actionLabel: t("Review"),
    })
  }

  const merged = buildManagerMobileAttentionItems({
    attentionItems: [...rootItems, ...reservationItems, ...baseItems, ...taskItems, ...announcementItems],
    stockOrdersSummary,
    stockSummary,
    hasStockModuleData,
  })

  return sortTodayAttentionItems(merged)
}

/**
 * «Όλα ήσυχα ✓» may only be claimed when there is truly nothing to do
 * AND every source behind the list has actually loaded. While a source
 * is still loading or failed (attentionStatus !== 'ready') the day is
 * unknown, not quiet.
 */
export function isTodayAllQuiet(attentionItems = [], attentionStatus = 'ready') {
  return (attentionItems ?? []).length === 0 && attentionStatus === 'ready'
}

export function sortManagerMobileAttentionFeed(items = []) {
  return sortTodayAttentionItems(items)
}

export function buildManagerMobileStockStatusLine(
  stockSummary = null,
  stockOrdersSummary = null,
  hasStockModuleData = false,
) {
  const outCount = Number(stockSummary?.outOfStock) || 0
  const lowCount = Number(stockSummary?.lowStock) || 0
  const pendingDeliveries = (Number(stockOrdersSummary?.awaitingDeliveryCount) || 0)
    + (Number(stockOrdersSummary?.partialCount) || 0)

  if (!hasStockModuleData && pendingDeliveries === 0) {
    return t("No products yet")
  }

  if (outCount > 0 && lowCount > 0) {
    return `${t('{{count}} out', { count: outCount })} · ${t('{{count}} low', { count: lowCount })}`
  }

  if (outCount > 0) return t('{{count}} item out', { count: outCount })

  if (lowCount > 0) return t('{{count}} item low', { count: lowCount })

  if (pendingDeliveries > 0) return t('{{count}} delivery pending', { count: pendingDeliveries })

  return t("Stock levels OK")
}

function normalizeManagerTaskDateKey(value) {
  if (!value) return ''
  const raw = `${value}`.trim()
  if (!raw) return ''
  if (raw.includes('T')) return raw.split('T')[0]
  return raw.slice(0, 10)
}

// Closed = not open (completed, skipped or cancelled): taskStatus.js.
function isManagerMobileTaskDone(task) {
  return !isTaskOpen(task)
}

function sortManagerMobileTasks(left, right) {
  const leftDate = normalizeManagerTaskDateKey(left?.dueDate ?? left?.due_date) || '9999-12-31'
  const rightDate = normalizeManagerTaskDateKey(right?.dueDate ?? right?.due_date) || '9999-12-31'
  if (leftDate !== rightDate) return leftDate.localeCompare(rightDate)
  return `${left?.title ?? ''}`.localeCompare(`${right?.title ?? ''}`)
}

function isManagerMobileTaskCompletedToday(task, todayKey) {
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

  return normalizeManagerTaskDateKey(completedAt) === todayKey
}

function isManagerMobileTaskInTodayWorkload(task, todayKey) {
  const dueDate = normalizeManagerTaskDateKey(task?.dueDate ?? task?.due_date)

  if (isManagerMobileTaskDone(task)) {
    return isManagerMobileTaskCompletedToday(task, todayKey)
  }

  return Boolean(dueDate) && dueDate <= todayKey
}

function compareManagerTaskDueTime(left, right) {
  const leftTime = `${left?.dueTime ?? left?.due_time ?? ''}`.trim()
  const rightTime = `${right?.dueTime ?? right?.due_time ?? ''}`.trim()
  if (leftTime !== rightTime) return leftTime.localeCompare(rightTime)
  return sortManagerMobileTasks(left, right)
}

export function buildManagerMobileTodayTaskList(tasks = [], todayKey = '') {
  const todayTasks = (tasks ?? []).filter((task) => isManagerMobileTaskInTodayWorkload(task, todayKey))
  const active = []
  const completed = []

  todayTasks.forEach((task) => {
    if (isManagerMobileTaskDone(task)) {
      completed.push(task)
    } else {
      active.push(task)
    }
  })

  active.sort((left, right) => compareOperationsTasksByWorkflow(left, right, todayKey))

  completed.sort((left, right) => {
    const leftAt = `${left?.completedAt ?? left?.completed_at ?? ''}`
    const rightAt = `${right?.completedAt ?? right?.completed_at ?? ''}`
    return rightAt.localeCompare(leftAt)
  })

  return [...active, ...completed]
}

export function pickManagerMobileAttentionTasks(tasks = [], todayKey = '', limit = 3) {
  const activeTasks = (tasks ?? []).filter((task) => !isManagerMobileTaskDone(task))
  const overdue = []
  const dueSoon = []

  activeTasks.forEach((task) => {
    const dueDate = normalizeManagerTaskDateKey(task?.dueDate ?? task?.due_date)
    if (dueDate && dueDate < todayKey) {
      overdue.push({ task, attentionKind: 'overdue' })
      return
    }

    if (!dueDate || dueDate <= todayKey) {
      dueSoon.push({
        task,
        attentionKind: dueDate === todayKey ? 'due-soon' : 'open',
      })
    }
  })

  overdue.sort((left, right) => sortManagerMobileTasks(left.task, right.task))
  dueSoon.sort((left, right) => compareManagerTaskDueTime(left.task, right.task))

  return [...overdue, ...dueSoon].slice(0, limit)
}

export function buildManagerMobileTeamProgress(tasks = [], employees = [], todayKey = '') {
  const buckets = new Map()

  ;(tasks ?? []).forEach((task) => {
    if (!isManagerMobileTaskInTodayWorkload(task, todayKey)) return

    const employeeId = `${task?.assignedTo ?? task?.assigned_to ?? ''}`.trim()
    if (!employeeId) return

    const bucket = buckets.get(employeeId) ?? { employeeId, done: 0, total: 0 }
    bucket.total += 1
    if (isTaskCompleted(task)) {
      bucket.done += 1
    }
    buckets.set(employeeId, bucket)
  })

  return Array.from(buckets.values())
    .map((entry) => ({
      employeeId: entry.employeeId,
      name: `${employees.find((employee) => `${employee.id}` === entry.employeeId)?.name ?? ''}`.trim()
        || t("Team member"),
      done: entry.done,
      total: entry.total,
    }))
    .sort((left, right) => {
      const leftRate = left.total > 0 ? left.done / left.total : 1
      const rightRate = right.total > 0 ? right.done / right.total : 1
      if (leftRate !== rightRate) return leftRate - rightRate
      return left.name.localeCompare(right.name)
    })
}

export function pickManagerMobileTaskPreviewLists(tasks = [], todayKey = '', limit = 8) {
  const activeTasks = (tasks ?? []).filter((task) => !isManagerMobileTaskDone(task))
  const overdue = []
  const openToday = []

  activeTasks.forEach((task) => {
    const dueDate = normalizeManagerTaskDateKey(task?.dueDate ?? task?.due_date)
    if (dueDate && dueDate < todayKey) {
      overdue.push(task)
      return
    }

    if (!dueDate || dueDate <= todayKey) {
      openToday.push(task)
    }
  })

  overdue.sort(sortManagerMobileTasks)
  openToday.sort(sortManagerMobileTasks)

  return {
    overdue: overdue.slice(0, limit),
    openToday: openToday.slice(0, limit),
  }
}
