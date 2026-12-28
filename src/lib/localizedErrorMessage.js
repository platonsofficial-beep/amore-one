import { getLocale, t } from '../i18n/i18n'
import en from '../i18n/locales/en.json'
import el from '../i18n/locales/el.json'

/**
 * Central mapping from a raw error (server, database, or a thrown English
 * sentence) to a message that is safe to show in the current UI language.
 *
 * - A message that is already a catalog key is translated through t().
 * - A message already translated (it matches a Greek catalog value) is kept
 *   in Greek, and shown in English when the UI is English.
 * - Known error shapes (offline, permission, duplicate, not found, a stale
 *   version, an invalid quantity, a missing table/function, ...) map to a
 *   plain localized sentence.
 * - Anything else falls back to the caller's localized fallback, or to a
 *   generic localized sentence. Raw English server text is never returned
 *   for the Greek UI; the raw detail goes to the console only.
 */

const GREEK_TEXT = /[Α-ωΆ-ώϊϋΐΰ]/

let greekToKey = null

function keyForGreekText(text) {
  if (!greekToKey) {
    greekToKey = new Map()
    for (const [key, value] of Object.entries(el)) {
      if (typeof value === 'string' && value && !greekToKey.has(value)) {
        greekToKey.set(value, key)
      }
    }
  }
  return greekToKey.get(text) ?? ''
}

/** Resolve text that may already be a catalog key or a translated value. */
function resolveKnownText(text) {
  const trimmed = `${text ?? ''}`.trim()
  if (!trimmed) return ''
  if (Object.prototype.hasOwnProperty.call(en, trimmed)) return t(trimmed)
  const key = keyForGreekText(trimmed)
  if (key) return t(key)
  return ''
}

function resolveFallback(fallback) {
  const known = resolveKnownText(fallback)
  if (known) return known
  const trimmed = `${fallback ?? ''}`.trim()
  if (!trimmed) return t('Something went wrong. Try again.')
  // A caller fallback is normally already localized through t(). An
  // untranslated English fallback must not leak into the Greek UI.
  if (getLocale() === 'el' && !GREEK_TEXT.test(trimmed)) {
    return t('Something went wrong. Try again.')
  }
  return trimmed
}

const PLAN_CAP_PATTERNS = [
  [
    /plan_venue_cap/i,
    'Your plan does not include another venue. Upgrade your plan to add one.',
  ],
  [
    /plan_staff_cap/i,
    "Your plan's staff limit is full. Upgrade your plan to add more people.",
  ],
]

/**
 * Friendly localized sentence for a raw plan-cap refusal from the database
 * (`plan_venue_cap` / `plan_staff_cap`), or '' when the error is not one.
 * For call sites that show `error.message` directly and would otherwise
 * surface the raw code.
 */
export function localizedPlanCapMessage(error) {
  const raw = `${error?.message ?? error ?? ''}`
  const code = `${error?.code ?? error?.cause?.code ?? ''}`
  const combined = `${code} ${raw}`
  for (const [pattern, key] of PLAN_CAP_PATTERNS) {
    if (pattern.test(combined)) return t(key)
  }
  return ''
}

const KNOWN_PATTERNS = [
  ...PLAN_CAP_PATTERNS,
  [
    /skipped line.*must be counted before posting/i,
    'Skipped lines must be counted before posting. Skipped lines are not treated as zero.',
  ],
  [
    /failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout|timed out|taking too long|offline|err_internet|err_network/i,
    'Check your connection and try again.',
  ],
  [
    /jwt|refresh token|session.*expired|token.*expired|unauthenticated|not authenticated|sign in required|must be signed in|invalid login credentials/i,
    'Please sign in again to continue.',
  ],
  [
    /inventory_import_session_forbidden|only an owner, general manager, or manager can import/i,
    'Only an owner, general manager, or manager can import stock.',
  ],
  [
    /forbidden|not_allowed|not allowed|permission denied|row-level security|row level security|42501|do not have permission|manager-only|only (an? )?(owner|manager)/i,
    'You do not have permission to do that.',
  ],
  [
    /workspace.*(is required|required)|workspace_required/i,
    'Workspace is required.',
  ],
  [
    /already exists|duplicate|unique constraint|unique violation|23505/i,
    'This already exists.',
  ],
  [
    /not enough|insufficient|would make the balance negative|negative balance|cannot exceed/i,
    'There is not enough quantity in this storage.',
  ],
  [
    /quantity.*(invalid|must|greater|positive|non-negative|above 0)|invalid quantity|enter a (valid |positive )?quantity|count must be zero or greater/i,
    'Enter a valid quantity.',
  ],
  [
    /already (been )?(posted|cancelled|canceled|reversed|decided|undone|closed)|no longer open|not open anymore/i,
    'This has already changed. Refresh and try again.',
  ],
  [
    /changed.*refresh|refresh.*try again|version.*(mismatch|conflict|changed)|stale|conflict|409/i,
    'This changed while you were working. Refresh and try again.',
  ],
  [
    /not found|no longer exists|does not belong to this (workspace|session)/i,
    'This could not be found. Refresh and try again.',
  ],
  [
    /not ready yet|not available yet|not turned on yet|schema cache|could not find the function|function .* does not exist|table .* does not exist|relation .* does not exist|column .* does not exist|pgrst\d+|42p01|42703|run .*\.sql|migrations? in supabase/i,
    'This is not available yet. Try again later.',
  ],
]

/**
 * @param {unknown} error Error, `{ message, code }`, or a raw message string.
 * @param {string} [fallback] Already-localized sentence for unknown errors.
 * @param {{ log?: boolean }} [options] Pass `log: false` when mapping during
 *   render, so the same raw detail is not logged on every render.
 * @returns {string} Localized message, safe for the current UI language.
 */
export function localizedErrorMessage(error, fallback, options = {}) {
  const raw = `${error?.message ?? error ?? ''}`.trim()
  const code = `${error?.code ?? error?.cause?.code ?? ''}`.trim()
  const combined = `${code} ${raw}`.trim()

  if (raw && options.log !== false) {
    console.error('[localized-error]', error)
  }

  if (!raw && !code) return resolveFallback(fallback)

  const known = resolveKnownText(raw)
  if (known) return known

  const nameTooLong = raw.match(/^(storage|department) name must be (\d+) characters or fewer\.$/i)
  if (nameTooLong) {
    const key = nameTooLong[1].toLowerCase() === 'storage'
      ? 'Storage name must be {{count}} characters or fewer.'
      : 'Department name must be {{count}} characters or fewer.'
    return t(key, { count: Number(nameTooLong[2]) })
  }

  // Already in Greek and the UI is Greek: it was localized where it was
  // thrown, so keep that specific sentence.
  if (getLocale() === 'el' && GREEK_TEXT.test(raw)) return raw

  for (const [pattern, key] of KNOWN_PATTERNS) {
    if (pattern.test(combined)) return t(key)
  }

  return resolveFallback(fallback)
}
