import { useEffect, useMemo, useState } from 'react'
import { isOwnerRole } from '../../lib/permissions'
import { t } from '../../i18n/i18n'
import {
  previewSubscriptionAccess,
  readSubscriptionPreview,
  resolveSubscriptionAccess,
  subscriptionBannerCopy,
  subscriptionTodayNotice,
  subscriptionsEnabled,
  venueOffersFreeMonth,
} from '../../lib/subscriptionAccess'
import { loadWorkspaceSubscription } from '../../services/billingService'

export function useSubscriptionUi({
  role,
  workspaceId,
  isAuthDisabled = false,
}) {
  const enabled = subscriptionsEnabled()
  const preview = enabled
    ? readSubscriptionPreview(typeof window !== 'undefined' ? window.location.search : '', {
      subscriptionsOn: true,
      authDisabled: isAuthDisabled,
    })
    : null
  const [remote, setRemote] = useState(null)
  const [statusError, setStatusError] = useState(false)

  useEffect(() => {
    if (!enabled || preview || isAuthDisabled || !workspaceId) return undefined
    let cancelled = false
    loadWorkspaceSubscription(workspaceId)
      .then((row) => {
        if (cancelled) return
        setRemote(row)
        setStatusError(false)
      })
      .catch(() => {
        // Keep the last known row: an error must neither silently unlock
        // a locked venue nor lock a paying one on a transient failure.
        // The owner sees a clear notice instead (below).
        if (!cancelled) setStatusError(true)
      })
    return () => {
      cancelled = true
    }
  }, [enabled, preview, isAuthDisabled, workspaceId])

  return useMemo(() => {
    // Billing/payments are owner-only (Platon, 2026-12-20): managers and
    // staff get no billing section, no payment banners, no pay actions.
    const owner = isOwnerRole(role)
    if (!enabled) {
      return {
        enabled: false,
        showBanner: false,
        bannerMessage: '',
        bannerAction: '',
        statusMessage: '',
        statusAction: '',
        todayNotice: false,
        todayMessage: '',
        todayAction: '',
        locked: false,
        owner,
        manager: false,
        hasStripeCustomer: false,
        freeMonthEligible: false,
        currentPlanId: '',
        statusError: false,
      }
    }
    const access = preview
      ? previewSubscriptionAccess(preview)
      : resolveSubscriptionAccess(remote)
    const copy = owner ? subscriptionBannerCopy(access) : null
    const today = owner ? subscriptionTodayNotice(access) : null
    const errorMessage = statusError && owner && !preview
      ? t("Couldn't load the subscription status. Check your connection and reopen the app.")
      : ''
    return {
      enabled: true,
      showBanner: false,
      bannerMessage: copy?.message ?? '',
      bannerAction: copy?.action ?? '',
      statusMessage: errorMessage || (copy?.message ?? ''),
      statusAction: errorMessage ? '' : (copy?.action ?? ''),
      todayNotice: Boolean(today),
      todayMessage: today?.message ?? '',
      todayAction: today?.action ?? '',
      locked: access.phase === 'locked',
      owner,
      manager: owner,
      hasStripeCustomer: owner && remote?.hasStripeCustomer === true,
      currentPlanId: ['start', 'pro', 'group'].includes(remote?.plan)
        && ['active', 'trialing', 'past_due'].includes(remote?.status)
        ? remote.plan
        : '',
      freeMonthEligible: venueOffersFreeMonth(preview ? null : remote, access),
      statusError,
    }
  }, [enabled, preview, remote, role, statusError])
}
