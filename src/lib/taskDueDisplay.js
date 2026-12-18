import { parseTimeToMinutes } from './shiftHoursUtils'

function normalizeTaskDateKey(value) {
  if (!value) return ''
  const raw = `${value}`.trim()
  if (!raw) return ''
  if (raw.includes('T')) return raw.split('T')[0]
  return raw.slice(0, 10)
}

/**
 * Package F (display level): a task reads as overdue only once its due
 * date AND time have passed. Due earlier today at 18:00 is not overdue at
 * 15:00; it becomes overdue after 18:00 instead of waiting until tomorrow.
 * Tasks without a due time keep the date-only rule (overdue from the next
 * day). Shared count helpers (isTaskOverdue / isOperationsTaskOverdue) are
 * deliberately untouched — counts are the numbers package's area, so a
 * same-day past-due task can show «Εκπρόθεσμο» on its card before the
 * overdue counters include it.
 */
export function isTaskPastDueDateTime(task, { todayKey = '', now = new Date() } = {}) {
  const dueDate = normalizeTaskDateKey(task?.dueDate ?? task?.due_date)
  if (!dueDate || !todayKey) return false
  if (dueDate < todayKey) return true
  if (dueDate > todayKey) return false

  const dueMinutes = parseTimeToMinutes(task?.dueTime ?? task?.due_time)
  if (dueMinutes === null) return false
  const reference = now instanceof Date ? now : new Date(now)
  if (Number.isNaN(reference.getTime())) return false
  const nowMinutes = reference.getHours() * 60 + reference.getMinutes()
  return nowMinutes > dueMinutes
}
