import { supabase } from '../lib/supabaseClient'
import { t } from '../i18n/i18n'

const BILLING_NOTICE = "Billing isn't connected yet."

function mapVenueRow(row) {
  if (!row) return null
  return {
    plan: row.plan,
    interval: row.billing_interval,
    status: row.status,
    trialEndsAt: row.trial_ends_at,
    currentPeriodEnd: row.current_period_end,
    graceStartedAt: row.grace_started_at,
    graceReason: row.grace_reason,
    freeForever: row.free_forever === true,
    // Boolean only: Stripe ids never travel to the client. The nested
    // fallback shape only exists pre-migration (see below).
    hasStripeCustomer: row.has_stripe_customer === true
      || Boolean(`${row.billing_accounts?.stripe_customer_id ?? ''}`.trim()),
  }
}

function isMissingRpcError(error) {
  const code = `${error?.code ?? ''}`
  const message = `${error?.message ?? ''}`.toLowerCase()
  return code === 'PGRST202'
    || code === '42883'
    || message.includes('could not find the function')
    || message.includes('does not exist')
}

/**
 * Plan/status for the workspace. Preferred path is the gated RPC in
 * supabase/billing_access.sql (members see plan/status; only owner/GM get
 * the has-stripe boolean; nobody gets Stripe ids). Before that SQL is
 * applied the RPC is missing and we fall back to today's direct select.
 * Deploy order: client first, then SQL.
 */
export async function loadWorkspaceSubscription(workspaceId) {
  const id = `${workspaceId ?? ''}`.trim()
  if (!id) return null

  if (typeof supabase.rpc === 'function') {
    const { data, error } = await supabase.rpc('get_workspace_billing_summary', {
      p_workspace_id: id,
    })
    if (!error) {
      const row = Array.isArray(data) ? data[0] : data
      return row ? mapVenueRow(row) : null
    }
    if (!isMissingRpcError(error)) {
      console.warn('[billingService] billing summary error:', error)
      return null
    }
  }

  const { data, error } = await supabase
    .from('billing_account_venues')
    .select('plan, billing_interval, status, trial_ends_at, current_period_end, grace_started_at, grace_reason, free_forever, billing_accounts(stripe_customer_id)')
    .eq('workspace_id', id)
    .maybeSingle()
  if (error || !data) return null
  return mapVenueRow(data)
}

async function invokeBilling(name, body) {
  const { data, error } = await supabase.functions.invoke(name, { body })
  if (error || !data?.url) {
    throw new Error(t(BILLING_NOTICE))
  }
  return data.url
}

export async function startSubscriptionCheckout({ plan, interval, workspaceId, extraVenueQty = 0 }) {
  return invokeBilling('create-checkout-session', {
    plan,
    interval,
    workspaceId,
    extraVenueQty,
  })
}

export async function startSubscriptionPortal({ workspaceId }) {
  return invokeBilling('customer-portal', { workspaceId })
}
