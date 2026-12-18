import {
  formatTime24,
  formatTimestampDayAndTime24,
  formatTimestampTime24,
} from './timeFormatUtils'
import { t } from '../i18n/i18n'

export const OPERATIONS_CATEGORIES = [
  'opening',
  'closing',
  'cleaning',
  'maintenance',
  'service',
  'bar',
  'kitchen',
  'other',
]

export const OPERATIONS_PRIORITIES = ['low', 'normal', 'high', 'urgent']
export const OPERATIONS_STATUSES = ['pending', 'completed', 'skipped']
export const OPERATIONS_LOG_TYPES = ['handover', 'incident', 'note']

const CATEGORY_LABELS = {
  opening: 'Category opening',
  closing: 'Closing',
  cleaning: 'Cleaning',
  maintenance: 'Category maintenance',
  service: 'Service',
  bar: 'Bar',
  kitchen: 'Kitchen',
  other: 'Other',
}

const PRIORITY_LABELS = {
  low: 'Task priority low',
  normal: 'Task priority normal',
  high: 'Task priority high',
  urgent: 'Task priority urgent',
}

const STATUS_LABELS = {
  pending: 'Pending',
  completed: 'Completed',
  skipped: 'Skipped',
}

const LOG_TYPE_LABELS = {
  handover: 'Handover',
  incident: 'Issue',
  note: 'Note',
}

const LOG_TYPE_BADGE_LABELS = LOG_TYPE_LABELS

const LOG_TYPE_ICONS = {
  handover: '🔁',
  incident: '⚠️',
  note: '📝',
}

const PRIORITY_TONES = {
  low: 'muted',
  normal: 'default',
  high: 'warning',
  urgent: 'danger',
}

const LOG_TYPE_TONES = {
  handover: 'info',
  incident: 'danger',
  note: 'gold',
}

export function normalizeOperationsCategory(value) {
  const normalized = `${value ?? ''}`.trim().toLowerCase()
  return OPERATIONS_CATEGORIES.includes(normalized) ? normalized : 'other'
}

export function normalizeOperationsPriority(value) {
  const normalized = `${value ?? ''}`.trim().toLowerCase()
  return OPERATIONS_PRIORITIES.includes(normalized) ? normalized : 'normal'
}

export function normalizeOperationsStatus(value) {
  const normalized = `${value ?? ''}`.trim().toLowerCase()
  return OPERATIONS_STATUSES.includes(normalized) ? normalized : 'pending'
}

export function normalizeOperationsLogType(value) {
  const normalized = `${value ?? ''}`.trim().toLowerCase()
  return OPERATIONS_LOG_TYPES.includes(normalized) ? normalized : 'note'
}

export function normalizeOperationsTaskDate(value) {
  if (!value) return ''
  const raw = `${value}`.trim()
  if (!raw) return ''
  if (raw.includes('T')) return raw.split('T')[0]
  return raw.slice(0, 10)
}

const WORD_KEYS = {
  opening: 'Category opening',
  closing: 'Closing',
  cleaning: 'Cleaning',
  maintenance: 'Category maintenance',
  service: 'Service',
  bar: 'Bar',
  kitchen: 'Kitchen',
  other: 'Other',
  management: 'Management',
  custom: 'Custom',
  unknown: 'Unknown',
  department: 'Department',
}

export function translateOperationsWord(value) {
  const raw = `${value ?? ''}`.trim()
  if (!raw) return ''
  const mapped = WORD_KEYS[raw.toLowerCase()]
  return t(mapped || raw)
}

export function getOperationsCategoryLabel(category) {
  return t(CATEGORY_LABELS[normalizeOperationsCategory(category)] ?? 'Other')
}

export function getOperationsPriorityLabel(priority) {
  return t(PRIORITY_LABELS[normalizeOperationsPriority(priority)] ?? 'Task priority normal')
}

export function getOperationsStatusLabel(status) {
  return t(STATUS_LABELS[normalizeOperationsStatus(status)] ?? 'Pending')
}

export function getOperationsLogTypeLabel(type) {
  return t(LOG_TYPE_LABELS[normalizeOperationsLogType(type)] ?? 'Note')
}

export function getOperationsLogTypeBadgeLabel(type) {
  return getOperationsLogTypeLabel(type)
}

export function getOperationsLogTypeIcon(type) {
  return LOG_TYPE_ICONS[normalizeOperationsLogType(type)] ?? '📝'
}

export function formatOperationsLogCardTime(value) {
  return formatTimestampTime24(value)
}

export function getOperationsShiftNoteHeadline(log) {
  const title = `${log?.title ?? ''}`.trim()
  const message = `${log?.message ?? ''}`.trim()
  if (title) return title
  return message
}

export function getOperationsShiftNoteDetail(log) {
  const title = `${log?.title ?? ''}`.trim()
  const message = `${log?.message ?? ''}`.trim()
  if (!message || message === title) return ''
  return message
}

export function getOperationsPriorityTone(priority) {
  return PRIORITY_TONES[normalizeOperationsPriority(priority)] ?? 'default'
}

export function getOperationsLogTypeTone(type) {
  return LOG_TYPE_TONES[normalizeOperationsLogType(type)] ?? 'default'
}

export function buildEmptyOperationsTaskForm(todayKey = '') {
  return {
    title: '',
    description: '',
    category: 'other',
    priority: 'normal',
    assignedTo: '',
    dueDate: todayKey,
    dueTime: '',
    repeatRule: '',
    steps: [],
  }
}

export function normalizeOperationsTaskFormSteps(steps = []) {
  return (steps ?? [])
    .map((step) => ({
      id: `${step?.id ?? ''}`.trim() || null,
      title: `${step?.title ?? ''}`.trim(),
    }))
    .filter((step) => step.title)
}

export function buildOperationsDashboardSummary(tasks = [], logs = [], todayKey = '') {
  const normalizedToday = normalizeOperationsTaskDate(todayKey)
  const todayTasks = tasks.filter((task) => normalizeOperationsTaskDate(task.dueDate) === normalizedToday)
  const pendingTasks = (tasks ?? []).filter((task) => normalizeOperationsStatus(task.status) === 'pending')

  const openTasks = todayTasks.filter((task) => normalizeOperationsStatus(task.status) === 'pending').length
  const completedToday = todayTasks.filter((task) => normalizeOperationsStatus(task.status) === 'completed').length
  const overdueTasks = pendingTasks.filter((task) => {
    const dueDate = normalizeOperationsTaskDate(task.dueDate ?? task?.due_date)
    return dueDate && todayKey && dueDate < normalizedToday
  }).length
  const urgentTaskCount = todayTasks.filter(
    (task) => normalizeOperationsPriority(task.priority) === 'urgent'
      && normalizeOperationsStatus(task.status) === 'pending',
  ).length
  const incidentNotes = logs.filter((log) => normalizeOperationsLogType(log.type) === 'incident').length
  const urgentIssues = urgentTaskCount + incidentNotes
  const teamNotes = logs.filter((log) => normalizeOperationsLogType(log.type) === 'note').length

  return {
    openTasks,
    completedToday,
    overdueTasks,
    urgentIssues,
    teamNotes,
  }
}

export function formatOperationsDueTime(dueTime) {
  if (!dueTime) return '—'
  return formatTime24(dueTime)
}

export function formatOperationsLogTimestamp(value) {
  return formatTimestampDayAndTime24(value, '—')
}

export function resolveEmployeeName(employeeId, employees = []) {
  if (!employeeId) return t('Unassigned')
  const match = employees.find((employee) => `${employee.id}` === `${employeeId}`)
  return match?.full_name ?? match?.name ?? t('Unassigned')
}

export function getTaskAssigneeId(task) {
  const assigneeId = task?.assignedTo
    ?? task?.assigned_to
    ?? task?.assignedEmployeeId
    ?? task?.assigned_employee_id
    ?? null

  const normalized = `${assigneeId ?? ''}`.trim()
  return normalized || null
}

export function canStaffCompleteTask(task, currentEmployeeId) {
  const assigneeId = getTaskAssigneeId(task)
  if (!assigneeId) return true
  if (!currentEmployeeId) return false
  return `${assigneeId}` === `${currentEmployeeId}`
}

export function validateOperationsTaskForm(form) {
  if (!`${form.title ?? ''}`.trim()) {
    return t("Please enter a task title.")
  }
  if (
    normalizeOperationsTaskFormSteps(form?.steps).length > 0
    && !normalizeOperationsTaskDate(form?.dueDate)
  ) {
    return t("Add a due date to save checklist steps.")
  }
  return ''
}

export function buildOperationsTaskSubmitPayload(form) {
  return {
    title: `${form.title ?? ''}`.trim(),
    description: `${form.description ?? ''}`.trim(),
    category: form.category,
    priority: form.priority,
    assignedTo: form.assignedTo || null,
    dueDate: form.dueDate || null,
    dueTime: form.dueTime || null,
    repeatRule: ['daily', 'weekly', 'monthly'].includes(`${form.repeatRule ?? ''}`.trim().toLowerCase())
      ? `${form.repeatRule}`.trim().toLowerCase()
      : '',
    steps: normalizeOperationsTaskFormSteps(form.steps),
  }
}

export function validateOperationsLogForm(form) {
  if (!`${form.message ?? ''}`.trim()) {
    return t("Please share what happened.")
  }
  return ''
}

export function operationsTaskToForm(task) {
  const steps = task?.checklistRun
    ? []
    : (task?.checklistSteps ?? []).map((step, index) => ({
      id: `${step.runStepId ?? step.id ?? ''}`,
      title: step.title ?? '',
      key: `${step.runStepId ?? step.id ?? index}`,
    }))

  return {
    title: task.title ?? '',
    description: task.description ?? '',
    category: normalizeOperationsCategory(task.category),
    priority: normalizeOperationsPriority(task.priority),
    assignedTo: task.assignedTo ? `${task.assignedTo}` : '',
    dueDate: normalizeOperationsTaskDate(task.dueDate),
    dueTime: task.dueTime ?? '',
    repeatRule: task.repeatRule ?? '',
    steps,
  }
}
