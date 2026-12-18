function normalizeNumericValue(value) {
  if (value === null || value === undefined || value === '') return null

  const trimmed = `${value}`.trim()
  if (!trimmed) return null
  if (trimmed.toLowerCase() === 'tbd' || trimmed.toLowerCase() === 'n/a') return null

  const cleaned = trimmed.replace(/[$,\s]/g, '')
  const parsed = Number(cleaned)
  return Number.isFinite(parsed) ? parsed : null
}

/** Unauthorized editors omit salary entirely; the database preserves it. */
export function resolveEmployeeSalaryForSave({
  canViewSalary = false,
  formSalary = '',
} = {}) {
  return canViewSalary ? normalizeNumericValue(formSalary) : undefined
}

const PRIVATE_TEXT_SENTINELS = new Set([
  'not provided', 'no notes yet', 'no notes yet.',
  'δεν έχει δοθεί', 'καμία σημείωση ακόμα', 'καμία σημείωση ακόμα.',
])

/**
 * Emergency contact / notes are private fields: when the editor could not
 * see the stored value, the form loads empty. Saving that empty form (or a
 * localized "Not provided" sentinel) would destroy the real value, so:
 * - editing + form empty + loaded value empty/hidden -> omit (undefined),
 *   the database keeps whatever it has;
 * - editing + loaded value present + form cleared -> '' (deliberate clear);
 * - a sentinel typed/loaded as the value is treated as empty, never stored;
 * - new employee -> trimmed value or ''.
 */
export function resolvePrivateTextForSave({
  formValue = '',
  loadedValue = '',
  isEditing = false,
} = {}) {
  const form = `${formValue ?? ''}`.trim()
  const loaded = `${loadedValue ?? ''}`.trim()
  const formIsSentinel = PRIVATE_TEXT_SENTINELS.has(form.toLowerCase())
  const loadedIsSentinel = PRIVATE_TEXT_SENTINELS.has(loaded.toLowerCase())
  if (form && !formIsSentinel) return form
  if (!isEditing) return ''
  if (loaded && !loadedIsSentinel) return ''
  return undefined
}
