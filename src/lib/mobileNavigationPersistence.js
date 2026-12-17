import { addWeeks, getWeekStartDate } from './weekUtils'

const MOBILE_TAB_STORAGE_KEY = 'one.mobileTab.v1'
const MOBILE_MANAGER_TAB_STORAGE_KEY = 'one.mobileManagerTab.v1'
const DEFAULT_MOBILE_TAB = 'home'
const DEFAULT_HOST_MOBILE_TAB = 'reservations'
const DEFAULT_MANAGER_MOBILE_TAB = 'today'

const VALID_MOBILE_TABS = new Set(['home', 'schedule', 'availability', 'chat', 'team', 'tasks', 'menu'])
const VALID_HOST_MOBILE_TABS = new Set([
  'home',
  'schedule',
  'availability',
  'chat',
  'team',
  'tasks',
  'reservations',
  'menu',
])
const VALID_MANAGER_MOBILE_TABS = new Set([
  'today',
  'reservations',
  'chat',
  'team',
  'tasks',
  'more',
  'stock',
  'menu',
])

export function normalizeMobileTab(value, { variant = 'staff' } = {}) {
  const normalized = `${value ?? ''}`.trim().toLowerCase()

  if (variant === 'host') {
    if (normalized === 'host') return 'reservations'
    if (VALID_HOST_MOBILE_TABS.has(normalized)) return normalized
    return DEFAULT_HOST_MOBILE_TAB
  }

  return VALID_MOBILE_TABS.has(normalized) ? normalized : DEFAULT_MOBILE_TAB
}

export function readPersistedMobileTab(variant = 'staff') {
  if (typeof window === 'undefined') {
    return variant === 'host' ? DEFAULT_HOST_MOBILE_TAB : DEFAULT_MOBILE_TAB
  }

  try {
    const stored = window.localStorage.getItem(MOBILE_TAB_STORAGE_KEY)
    if (!stored) {
      return variant === 'host' ? DEFAULT_HOST_MOBILE_TAB : DEFAULT_MOBILE_TAB
    }
    return normalizeMobileTab(stored, { variant })
  } catch {
    return variant === 'host' ? DEFAULT_HOST_MOBILE_TAB : DEFAULT_MOBILE_TAB
  }
}

export function persistMobileTab(tab, variant = 'staff') {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(MOBILE_TAB_STORAGE_KEY, normalizeMobileTab(tab, { variant }))
  } catch {
    // Ignore storage failures.
  }
}

export function normalizeManagerMobileTab(value) {
  const normalized = `${value ?? ''}`.trim().toLowerCase()
  if (normalized === 'menu') return 'more'
  if (!VALID_MANAGER_MOBILE_TABS.has(normalized)) return DEFAULT_MANAGER_MOBILE_TAB
  return normalized === 'stock' ? 'more' : normalized
}

export function readPersistedManagerMobileTab() {
  if (typeof window === 'undefined') return DEFAULT_MANAGER_MOBILE_TAB

  try {
    const stored = window.localStorage.getItem(MOBILE_MANAGER_TAB_STORAGE_KEY)
    if (!stored) return DEFAULT_MANAGER_MOBILE_TAB
    return normalizeManagerMobileTab(stored)
  } catch {
    return DEFAULT_MANAGER_MOBILE_TAB
  }
}

export function persistManagerMobileTab(tab) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(MOBILE_MANAGER_TAB_STORAGE_KEY, normalizeManagerMobileTab(tab))
  } catch {
    // Ignore storage failures.
  }
}

const MOBILE_WEEK_START_STORAGE_KEY = 'one.mobileWeekStart.v1'

function normalizeWeekStartDate(value) {
  const normalized = `${value ?? ''}`.trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return ''
  return normalized
}

export function readPersistedMobileWeekStart(fallbackWeekStart = '') {
  if (typeof window === 'undefined') {
    return normalizeWeekStartDate(fallbackWeekStart)
  }

  try {
    const stored = normalizeWeekStartDate(window.sessionStorage.getItem(MOBILE_WEEK_START_STORAGE_KEY))
    return stored || normalizeWeekStartDate(fallbackWeekStart)
  } catch {
    return normalizeWeekStartDate(fallbackWeekStart)
  }
}

/**
 * My week declares availability for the NEXT week by default. A persisted
 * week from schedule browsing is honoured only when it is the current week
 * or later; a stale past week (e.g. left over from an old session) must not
 * stick and silently collect availability for a week that already passed.
 */
export function resolveAvailabilityWeekStart({
  persistedWeekStart = '',
  currentWeekStart = '',
} = {}) {
  const current = normalizeWeekStartDate(currentWeekStart)
    ? getWeekStartDate(currentWeekStart)
    : getWeekStartDate(new Date())
  const persisted = normalizeWeekStartDate(persistedWeekStart)
    ? getWeekStartDate(persistedWeekStart)
    : ''

  if (persisted && persisted >= current) return persisted
  return addWeeks(current, 1)
}

export function persistMobileWeekStart(weekStart) {
  if (typeof window === 'undefined') return

  const normalized = normalizeWeekStartDate(weekStart)
  if (!normalized) return

  try {
    window.sessionStorage.setItem(MOBILE_WEEK_START_STORAGE_KEY, normalized)
  } catch {
    // Ignore storage failures.
  }
}

export function clearMobileSessionState() {
  if (typeof window === 'undefined') return

  try {
    window.localStorage.removeItem(MOBILE_TAB_STORAGE_KEY)
    window.localStorage.removeItem(MOBILE_MANAGER_TAB_STORAGE_KEY)
  } catch {
    // Ignore storage failures.
  }

  try {
    const sessionKeysToRemove = []
    for (let index = 0; index < window.sessionStorage.length; index += 1) {
      const key = window.sessionStorage.key(index)
      if (!key) continue
      if (key === MOBILE_WEEK_START_STORAGE_KEY || key.startsWith('one.mobile')) {
        sessionKeysToRemove.push(key)
      }
    }

    sessionKeysToRemove.forEach((key) => {
      window.sessionStorage.removeItem(key)
    })
  } catch {
    // Ignore storage failures.
  }
}
