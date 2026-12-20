import { liveLabels, t } from '../i18n/i18n'
/** Single grace length for a lapsed trial or a failed payment. Default 7 days. */
export const SUBSCRIPTION_GRACE_DAYS = 7

export const SUBSCRIPTION_DAY_MS = 24 * 60 * 60 * 1000

export const SUBSCRIPTION_PRICES = {
  start: { month: 29, month3: 78, month6: 139, year: 261 },
  pro: { month: 59, month3: 159, month6: 283, year: 531 },
  group: { month: 129, month3: 348, month6: 619, year: 1161 },
  extra: {
    pro: { month: 20, month3: 54, month6: 96, year: 180 },
    group: { month: 15, month3: 40.5, month6: 72, year: 135 },
  },
}

export const BILLING_INTERVALS = liveLabels(() => ([
  { id: 'month', label: t('Monthly'), shortLabel: t('Monthly'), suffix: t('/ month'), months: 1, saving: '' },
  { id: 'month3', label: t('3 months'), shortLabel: t('3 mo'), suffix: t('/ 3 months'), months: 3, saving: '−10%' },
  { id: 'month6', label: t('6 months'), shortLabel: t('6 mo'), suffix: t('/ 6 months'), months: 6, saving: '−20%' },
  { id: 'year', label: t('Yearly'), shortLabel: t('Yearly'), suffix: t('/ year'), months: 12, saving: '−25%' },
]))

const FREE_MONTH_CLOSED_PHASES = new Set(['trial', 'grace', 'locked', 'active'])
const FREE_MONTH_CLOSED_STATUSES = new Set(['trialing', 'past_due', 'locked', 'canceled', 'active'])

/**
 * Start and Pro include one free month only for a venue that has not started
 * a trial. The lock screen, grace, a failed payment, and a trial that already
 * ended are not eligible.
 */
export function venueOffersFreeMonth(row, access, now = new Date()) {
  const phase = `${access?.phase ?? ''}`
  if (FREE_MONTH_CLOSED_PHASES.has(phase)) return false
  if (row?.freeForever) return false
  const status = `${row?.status ?? ''}`
  if (FREE_MONTH_CLOSED_STATUSES.has(status)) return false
  const trialEnd = `${row?.trialEndsAt ?? ''}`.trim()
  if (trialEnd) {
    const end = new Date(trialEnd).getTime()
    const nowMs = new Date(now).getTime()
    if (!Number.isFinite(end) || end <= nowMs) return false
    return false
  }
  return true
}

export function perMonthEquivalent(amount, months) {
  const count = Number(months) || 0
  const total = Number(amount)
  if (count <= 1 || !Number.isFinite(total)) return null
  return Math.round((total / count) * 100) / 100
}

const PREVIEW_STATES = new Set(['trial', 'grace-trial', 'grace-payment', 'locked', 'plans'])

export function subscriptionsEnabled(env = import.meta.env) {
  return env?.VITE_SUBSCRIPTIONS_ENABLED === 'true'
}

export function formatEuro(amount) {
  const cents = Math.round(Number(amount) * 100)
  const whole = cents % 100 === 0
  const value = whole ? String(cents / 100) : (cents / 100).toFixed(2)
  return `€${value}`
}

export function addSubscriptionDays(date, days) {
  return new Date(new Date(date).getTime() + days * SUBSCRIPTION_DAY_MS)
}

export function daysLeftUntil(end, now) {
  const endMs = new Date(end).getTime()
  const nowMs = new Date(now).getTime()
  if (!Number.isFinite(endMs) || !Number.isFinite(nowMs) || nowMs >= endMs) return 0
  return Math.ceil((endMs - nowMs) / SUBSCRIPTION_DAY_MS)
}

function access(phase, allowsWrites, daysLeft, audience, reason) {
  return { phase, allowsWrites, daysLeft, audience, reason }
}

/**
 * Decide whether a venue can still be used, and what owners should see.
 * Day 0 is the moment the trial ends or the payment fails: the app still
 * works, and `daysLeft` is the full grace length. The day the grace window
 * ends (`now` equal to the end) locks. A paid `active` period in the future
 * unlocks immediately, including a payment that arrives during grace.
 * No billing row stays open so an unenrolled venue is not locked.
 */
export function resolveSubscriptionAccess(row, now = new Date(), graceDays = SUBSCRIPTION_GRACE_DAYS) {
  if (!row) return access('unenrolled', true, null, 'none', null)
  if (row.freeForever) return access('free_forever', true, null, 'none', null)

  const nowDate = new Date(now)
  const status = `${row.status ?? ''}`
  const periodEnd = row.currentPeriodEnd ? new Date(row.currentPeriodEnd) : null
  const trialEnd = row.trialEndsAt ? new Date(row.trialEndsAt) : null
  const graceStart = row.graceStartedAt ? new Date(row.graceStartedAt) : null
  const graceReason = row.graceReason ?? null
  // Live billing rows carry an explicit grace_until instead of
  // grace_started_at/grace_reason (verified live 2026-12-20).
  const graceUntil = row.graceUntil ? new Date(row.graceUntil) : null

  if (status === 'active' && periodEnd && nowDate < periodEnd) {
    return access('active', true, null, 'none', null)
  }

  if (status === 'trialing' && trialEnd && nowDate < trialEnd) {
    return access('trial', true, daysLeftUntil(trialEnd, nowDate), 'managers', 'trial')
  }

  if (graceUntil && nowDate < graceUntil
    && ['past_due', 'unpaid', 'incomplete', 'canceled'].includes(status)) {
    return access('grace', true, daysLeftUntil(graceUntil, nowDate), 'managers',
      status === 'canceled' ? 'trial' : 'payment')
  }

  if (graceStart && (graceReason === 'payment' || status === 'past_due')) {
    const end = addSubscriptionDays(graceStart, graceDays)
    if (nowDate < end) {
      return access('grace', true, daysLeftUntil(end, nowDate), 'managers', 'payment')
    }
  }

  if (status === 'active' && periodEnd && nowDate >= periodEnd) {
    const end = addSubscriptionDays(periodEnd, graceDays)
    if (nowDate < end) {
      return access('grace', true, daysLeftUntil(end, nowDate), 'managers', 'payment')
    }
  }

  if (
    trialEnd
    && graceReason !== 'payment'
    && status !== 'past_due'
    && status !== 'pending_payment'
    && status !== 'canceled'
  ) {
    const end = addSubscriptionDays(trialEnd, graceDays)
    if (nowDate < end) {
      return access('grace', true, daysLeftUntil(end, nowDate), 'managers', 'trial')
    }
  }

  const reason = graceReason === 'payment' || ['past_due', 'unpaid', 'incomplete', 'active'].includes(status)
    ? 'payment'
    : 'trial'
  return access('locked', false, 0, 'everyone', reason)
}

export function readSubscriptionPreview(search, { subscriptionsOn = false, authDisabled = false } = {}) {
  if (!subscriptionsOn || !authDisabled) return null
  const params = typeof search === 'string' ? new URLSearchParams(search) : search
  const value = `${params?.get?.('subscriptionPreview') ?? ''}`.trim()
  return PREVIEW_STATES.has(value) ? value : null
}

export function previewSubscriptionAccess(preview, now = new Date()) {
  const at = new Date(now)
  if (preview === 'trial') {
    return resolveSubscriptionAccess({
      status: 'trialing',
      trialEndsAt: addSubscriptionDays(at, 12).toISOString(),
    }, at)
  }
  if (preview === 'grace-trial') {
    return resolveSubscriptionAccess({
      status: 'trialing',
      trialEndsAt: addSubscriptionDays(at, -1).toISOString(),
    }, at)
  }
  if (preview === 'grace-payment') {
    return resolveSubscriptionAccess({
      status: 'past_due',
      graceReason: 'payment',
      graceStartedAt: addSubscriptionDays(at, -3).toISOString(),
      trialEndsAt: addSubscriptionDays(at, -40).toISOString(),
    }, at)
  }
  if (preview === 'locked') {
    return resolveSubscriptionAccess({
      status: 'trialing',
      trialEndsAt: addSubscriptionDays(at, -(SUBSCRIPTION_GRACE_DAYS + 1)).toISOString(),
    }, at)
  }
  if (preview === 'plans') {
    return resolveSubscriptionAccess({
      status: 'active',
      currentPeriodEnd: addSubscriptionDays(at, 20).toISOString(),
    }, at)
  }
  return resolveSubscriptionAccess(null, at)
}

function countedBanner(days, singularKey, pluralKey) {
  if (days === 1) return t(singularKey)
  return t(pluralKey, { count: days })
}

export const TRIAL_NOTICE_DAYS = 7

export function subscriptionTodayNotice(resolved) {
  if (!resolved) return null
  if (resolved.phase === 'trial' && Number(resolved.daysLeft) > 0 && Number(resolved.daysLeft) <= TRIAL_NOTICE_DAYS) {
    return subscriptionBannerCopy(resolved)
  }
  if (resolved.phase === 'grace') return subscriptionBannerCopy(resolved)
  return null
}

export function subscriptionBannerCopy(resolved) {
  if (!resolved) return null
  const days = resolved.daysLeft
  if (resolved.phase === 'trial') {
    return {
      message: countedBanner(
        days,
        '1 day left on your free month.',
        '{{count}} days left on your free month.',
      ),
      action: t("Choose plan"),
    }
  }
  if (resolved.phase === 'grace' && resolved.reason === 'payment') {
    return {
      message: countedBanner(
        days,
        "Payment didn't go through. 1 day left to update payment.",
        "Payment didn't go through. {{count}} days left to update payment.",
      ),
      action: t("Update payment"),
    }
  }
  if (resolved.phase === 'grace') {
    return {
      message: countedBanner(
        days,
        'Your free month has ended. You have 1 day left to choose a plan before ONE pauses.',
        'Your free month has ended. You have {{count}} days left to choose a plan before ONE pauses.',
      ),
      action: t("Choose plan"),
    }
  }
  return null
}
