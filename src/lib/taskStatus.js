/**
 * The one task definition (Package F, 2026-12-18 audit).
 *
 * Open: the task still needs doing. Completed, skipped and cancelled
 * tasks are closed — every open/active count (Today, Task boards,
 * Operations, Insights, mobile, notifications) uses isTaskOpen, never a
 * local status check. Board tasks say 'active', operations tasks say
 * 'pending'; both are open.
 *
 * Overdue: open and the due date/time has passed. A task due today at
 * 18:00 is not overdue at 10:00, and is overdue at 19:00. A task due
 * today with no time is overdue only from tomorrow.
 */

const CLOSED_TASK_STATUSES = new Set(['completed', 'skipped', 'cancelled', 'canceled'])

export function normalizeTaskStatusValue(value) {
  return `${value ?? ''}`.trim().toLowerCase()
}

export function isTaskOpen(task) {
  return !CLOSED_TASK_STATUSES.has(normalizeTaskStatusValue(task?.status))
}

export function isTaskCompleted(task) {
  return normalizeTaskStatusValue(task?.status) === 'completed'
}

export function taskDueDateKey(task) {
  const raw = `${task?.dueDate ?? task?.due_date ?? ''}`.trim()
  if (!raw) return ''
  return raw.includes('T') ? raw.split('T')[0] : raw.slice(0, 10)
}

function taskDueMinutes(task) {
  const raw = `${task?.dueTime ?? task?.due_time ?? ''}`.trim()
  const match = raw.match(/^(\d{1,2}):(\d{2})/)
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 23 || minutes > 59) return null
  return hours * 60 + minutes
}

function localTodayKey(now = new Date()) {
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * @param {object} task
 * @param {string} todayKey venue calendar day (YYYY-MM-DD)
 * @param {number|null} [nowMinutes] minutes since midnight at the venue.
 *   When omitted, the local clock is used only if todayKey is the local
 *   today; otherwise same-day tasks are judged by date alone, so a task
 *   is never marked overdue before its time.
 */
export function isTaskOverdue(task, todayKey = '', nowMinutes = null) {
  if (!isTaskOpen(task)) return false
  const dueDate = taskDueDateKey(task)
  const today = `${todayKey ?? ''}`.trim() || localTodayKey()
  if (!dueDate) return false
  if (dueDate < today) return true
  if (dueDate > today) return false

  const dueMinutes = taskDueMinutes(task)
  if (dueMinutes === null) return false

  let now = nowMinutes
  if (now === null || now === undefined || !Number.isFinite(now)) {
    const localNow = new Date()
    if (localTodayKey(localNow) !== today) return false
    now = localNow.getHours() * 60 + localNow.getMinutes()
  }
  return dueMinutes < now
}
