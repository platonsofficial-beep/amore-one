import { supabase } from '../lib/supabaseClient'
import { t } from '../i18n/i18n'

const BILLING_NOTICE = "Billing isn't connected yet."

export class BillingStatusError extends Error {
  constructor(cause) {
    super('billing_status_unavailable')
    this.name = 'BillingStatusError'
    this.cause = cause
  }
}

function mapVenueRow(row) {
  if (!row) return null
  return {
    plan: row.plan ?? null,
    interval: row.billing_interval ?? null,
    status: row.status,
    trialEndsAt: row.trial_ends_at ?? row.trial_end ?? null,
    currentPeriodEnd: row.current_period_end ?? null,
    graceStartedAt: row.grace_started_at ?? null,
    graceReason: row.grace_reason ?? null,
    graceUntil: row.grace_until ?? null,
    cancelAtPeriodEnd: row.cancel_at_period_end === true,
    quantity: row.quantity ?? null,
    freeForever: row.free_forever === true,
    // Boolean only, and only true for the billing owner (RPC-enforced).
    // Stripe ids never travel to the client.
    hasStripeCustomer: row.has_stripe_customer === true,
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
 * supabase/billing_access.sql: any active member gets safe status fields
 * (for lock/grace behaviour); only the billing owner gets the
 * has-stripe-customer boolean; nobody gets Stripe ids.
 *
 * Before that SQL is applied the RPC is missing and we fall back to a
 * direct select of the LIVE columns only (status/dates — never Stripe
 * ids, never the plan/trial columns that exist only in repo schema).
 * In that window hasStripeCustomer stays false, so the portal button
 * appears only after the SQL lands. Deploy order: client first, SQL
 * immediately after.
 *
 * Failure behaviour: a real RPC/select error is retried once, then
 * THROWN as BillingStatusError. It must never be swallowed into null:
 * null means "venue not enrolled, stay open", so swallowing errors
 * silently unlocked locked venues (fail-open).
 */
export async function loadWorkspaceSubscription(workspaceId) {
  const id = `${workspaceId ?? ''}`.trim()
  if (!id) return null

  let lastError = null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (typeof supabase.rpc === 'function') {
      const { data, error } = await supabase.rpc('get_workspace_billing_summary', {
        p_workspace_id: id,
      })
      if (!error) {
        const row = Array.isArray(data) ? data[0] : data
        return row ? mapVenueRow(row) : null
      }
      if (!isMissingRpcError(error)) {
        lastError = error
        continue
      }
    }

    const { data, error } = await supabase
      .from('billing_account_venues')
      .select('status, current_period_end, trial_end, grace_until, cancel_at_period_end, quantity')
      .eq('workspace_id', id)
      .maybeSingle()
    if (!error) return data ? mapVenueRow(data) : null
    lastError = error
  }
  console.warn('[billingService] billing summary unavailable:', lastError)
  throw new BillingStatusError(lastError)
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
