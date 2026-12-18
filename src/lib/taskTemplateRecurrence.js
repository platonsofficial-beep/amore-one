function normalizeDateKey(value) {
  const raw = `${value ?? ''}`.trim()
  if (!raw) return ''
  return raw.includes('T') ? raw.split('T')[0] : raw.slice(0, 10)
}

function taskIdentity(title, department) {
  return `${`${title ?? ''}`.trim().toLowerCase()}::${`${department ?? ''}`.trim().toLowerCase()}`
}

function mondayKey(dateKey) {
  const [year, month, day] = dateKey.split('-').map(Number)
  if (!year || !month || !day) return ''
  const cursor = new Date(year, month - 1, day, 12, 0, 0, 0)
  const weekday = cursor.getDay()
  const diff = weekday === 0 ? -6 : 1 - weekday
  cursor.setDate(cursor.getDate() + diff)
  const nextMonth = String(cursor.getMonth() + 1).padStart(2, '0')
  const nextDay = String(cursor.getDate()).padStart(2, '0')
  return `${cursor.getFullYear()}-${nextMonth}-${nextDay}`
}

function samePeriod(recurrence, leftDate, rightDate) {
  if (!leftDate || !rightDate) return false
  if (recurrence === 'weekly') return mondayKey(leftDate) === mondayKey(rightDate)
  if (recurrence === 'monthly') return leftDate.slice(0, 7) === rightDate.slice(0, 7)
  return leftDate === rightDate
}

/** Dedupe key for one generated task: template + due date. */
export function templateTaskKey(templateId, dueDate) {
  const id = `${templateId ?? ''}`.trim()
  const date = normalizeDateKey(dueDate)
  return id && date ? `${id}::${date}` : ''
}

/** True when a tombstone covers this template for the period of dueDate. */
export function isTemplateSkippedForDate(skips = [], template, dueDate) {
  const recurrence = `${template?.recurrence ?? 'daily'}`.trim().toLowerCase()
  const templateId = `${template?.id ?? ''}`.trim()
  const date = normalizeDateKey(dueDate)
  if (!templateId || !date) return false
  return (skips ?? []).some((skip) => (
    `${skip?.templateId ?? skip?.template_id ?? ''}`.trim() === templateId
    && samePeriod(recurrence, normalizeDateKey(skip?.dueDate ?? skip?.due_date), date)
  ))
}

function taskTemplateId(task) {
  return `${task?.templateId ?? task?.template_id ?? ''}`.trim()
}

/**
 * Templates that still need a task for the selected date.
 * Daily templates are due when none exist today. Weekly and monthly templates
 * are due when none exist in the current week or month. Missed days are not
 * backfilled.
 *
 * Identity is template+date: a task generated from this template (linked by
 * templateId) blocks regeneration even if the template was renamed since.
 * Legacy tasks without the link fall back to title+department. A tombstone
 * skip (template deleted for that date) also blocks regeneration, so a
 * deleted generated task does not resurrect on the next board open.
 */
export function selectTemplatesDueForDate(templates = [], tasks = [], selectedDate = '', skips = []) {
  const dueDate = normalizeDateKey(selectedDate)
  if (!dueDate) return []

  const skipKeys = new Set(
    (skips ?? []).map((skip) => templateTaskKey(
      skip?.templateId ?? skip?.template_id,
      skip?.dueDate ?? skip?.due_date,
    )).filter(Boolean),
  )

  return (templates ?? []).filter((template) => {
    if (!template || template.isActive === false) return false
    const recurrence = `${template.recurrence ?? 'daily'}`.trim().toLowerCase()
    const identity = taskIdentity(template.title, template.department)
    const templateId = `${template.id ?? ''}`.trim()

    // Deleted for this period: weekly/monthly tombstones cover their period.
    const skipped = (skips ?? []).some((skip) => (
      `${skip?.templateId ?? skip?.template_id ?? ''}`.trim() === templateId
      && samePeriod(recurrence, normalizeDateKey(skip?.dueDate ?? skip?.due_date), dueDate)
    )) || skipKeys.has(templateTaskKey(templateId, dueDate))
    if (skipped) return false

    const alreadyExists = (tasks ?? []).some((task) => {
      const linkedId = taskTemplateId(task)
      if (linkedId) {
        if (linkedId !== templateId) return false
      } else if (taskIdentity(task?.title, task?.department) !== identity) {
        return false
      }
      return samePeriod(recurrence, normalizeDateKey(task?.dueDate ?? task?.due_date), dueDate)
    })
    return !alreadyExists
  })
}

/** Next due date for a repeating operations task, or '' when not repeating. */
export function nextRepeatDueDate(repeatRule, dueDate) {
  const rule = `${repeatRule ?? ''}`.trim().toLowerCase()
  const date = normalizeDateKey(dueDate)
  if (!date || !['daily', 'weekly', 'monthly'].includes(rule)) return ''
  const [year, month, day] = date.split('-').map(Number)
  const cursor = new Date(Date.UTC(year, month - 1, day))
  if (rule === 'daily') cursor.setUTCDate(cursor.getUTCDate() + 1)
  if (rule === 'weekly') cursor.setUTCDate(cursor.getUTCDate() + 7)
  if (rule === 'monthly') {
    // Keep the day of month, clamped to the next month's last day.
    const targetMonth = month % 12
    const targetYear = year + Math.floor(month / 12)
    const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate()
    cursor.setUTCFullYear(targetYear, targetMonth, Math.min(day, lastDay))
  }
  return cursor.toISOString().slice(0, 10)
}
