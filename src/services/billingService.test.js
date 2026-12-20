import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()
const from = vi.fn()

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    rpc: (...args) => rpc(...args),
    from: (...args) => from(...args),
    functions: { invoke: vi.fn() },
  },
}))

const { BillingStatusError, loadWorkspaceSubscription } = await import('./billingService')

function fallbackChain(result) {
  const chain = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    maybeSingle: vi.fn(async () => result),
  }
  return chain
}

describe('loadWorkspaceSubscription', () => {
  beforeEach(() => {
    rpc.mockReset()
    from.mockReset()
  })

  it('maps the RPC row and never exposes Stripe ids', async () => {
    rpc.mockResolvedValue({
      data: [{
        plan: 'pro',
        billing_interval: 'month',
        status: 'past_due',
        trial_ends_at: '2026-12-01T00:00:00Z',
        current_period_end: '2027-01-01T00:00:00Z',
        grace_started_at: '2026-12-20T00:00:00Z',
        grace_reason: 'payment',
        free_forever: false,
        has_stripe_customer: true,
      }],
      error: null,
    })
    const row = await loadWorkspaceSubscription('ws-1')
    expect(row.status).toBe('past_due')
    expect(row.plan).toBe('pro')
    expect(row.interval).toBe('month')
    expect(row.graceStartedAt).toBe('2026-12-20T00:00:00Z')
    expect(row.graceReason).toBe('payment')
    expect(row.freeForever).toBe(false)
    expect(row.hasStripeCustomer).toBe(true)
    expect(JSON.stringify(row)).not.toMatch(/stripe_(customer|subscription|price)_id/)
    expect(from).not.toHaveBeenCalled()
  })

  it('falls back to a stripe-free direct select while the RPC is missing', async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function' },
    })
    const chain = fallbackChain({
      data: {
        plan: 'start', billing_interval: 'year', status: 'active',
        trial_ends_at: null, current_period_end: '2027-01-01T00:00:00Z',
        grace_started_at: null, grace_reason: null, free_forever: true,
      },
      error: null,
    })
    from.mockReturnValue(chain)
    const row = await loadWorkspaceSubscription('ws-1')
    expect(row.status).toBe('active')
    expect(row.plan).toBe('start')
    expect(row.freeForever).toBe(true)
    expect(row.hasStripeCustomer).toBe(false)
    const selected = chain.select.mock.calls[0][0]
    expect(selected).not.toMatch(/stripe/)
    expect(selected).toContain('plan')
    expect(selected).toContain('trial_ends_at')
    expect(selected).toContain('free_forever')
    expect(selected).not.toMatch(/trial_end\b|grace_until|cancel_at_period_end|quantity/)
  })

  it('retries once, then throws instead of silently unlocking', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '500', message: 'boom' } })
    await expect(loadWorkspaceSubscription('ws-1')).rejects.toBeInstanceOf(BillingStatusError)
    expect(rpc).toHaveBeenCalledTimes(2)
  })

  it('returns null only for a genuinely unenrolled venue', async () => {
    rpc.mockResolvedValue({ data: [], error: null })
    await expect(loadWorkspaceSubscription('ws-1')).resolves.toBeNull()
  })
})
