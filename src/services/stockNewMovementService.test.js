import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()
vi.mock('../lib/supabaseClient', () => ({ supabase: { rpc } }))

describe('stockNewMovementService', () => {
  beforeEach(() => { rpc.mockReset(); rpc.mockResolvedValue({ data: { ok: true }, error: null }) })

  it('double tap same request calls RPC once', async () => {
    const { transferNewStock } = await import('./stockNewMovementService')
    const args = { requestId: '11111111-1111-1111-1111-111111111111', workspaceId: 'w', stockItemId: 'i', sourceStorageId: 'a', destinationStorageId: 'b', quantity: 15 }
    await Promise.all([transferNewStock(args), transferNewStock(args)])
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc.mock.calls[0][1].p_quantity).toBe(15)
  })

  it('offline blocks with clear message and no RPC', async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis.navigator, 'onLine')
    Object.defineProperty(globalThis.navigator, 'onLine', { configurable: true, get: () => false })
    try {
      const { recordNewBreakage } = await import('./stockNewMovementService')
      await expect(recordNewBreakage({ workspaceId: 'w', stockItemId: 'i', storageId: 'a', quantity: 1, reason: 'broken' }))
        .rejects.toThrow(/internet|ίντερνετ/i)
      expect(rpc).not.toHaveBeenCalled()
    } finally {
      if (original) Object.defineProperty(globalThis.navigator, 'onLine', original)
    }
  })
})
