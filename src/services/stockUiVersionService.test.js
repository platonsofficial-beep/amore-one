import { beforeEach, describe, expect, it, vi } from 'vitest'

const { rpcMock } = vi.hoisted(() => ({ rpcMock: vi.fn() }))
vi.mock('../lib/supabaseClient', () => ({ supabase: { rpc: (...a) => rpcMock(...a) } }))

import {
  cacheStockUiVersion,
  fetchStockUiVersion,
  readCachedStockUiVersion,
  saveStockUiVersion,
} from './stockUiVersionService'

describe('stockUiVersionService', () => {
  beforeEach(() => {
    rpcMock.mockReset()
    globalThis.localStorage = {
      store: {},
      getItem(key) { return this.store[key] ?? null },
      setItem(key, value) { this.store[key] = String(value) },
    }
  })

  it('reads new only when the database says new', async () => {
    rpcMock.mockResolvedValue({ data: 'new', error: null })
    await expect(fetchStockUiVersion('ws-1')).resolves.toBe('new')
  })

  it('returns null (not old) when the read fails, so a confirmed new stays', async () => {
    vi.useFakeTimers()
    try {
      rpcMock.mockResolvedValue({ data: null, error: { code: 'PGRST202' } })
      const pending = fetchStockUiVersion('ws-1')
      await vi.runAllTimersAsync()
      await expect(pending).resolves.toBeNull()
      expect(rpcMock).toHaveBeenCalledTimes(3)
    } finally {
      vi.useRealTimers()
    }
    await expect(fetchStockUiVersion('')).resolves.toBeNull()
  })

  it('retries a transient failure and caches the confirmed value', async () => {
    vi.useFakeTimers()
    try {
      rpcMock
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue({ data: 'new', error: null })
      const pending = fetchStockUiVersion('ws-1')
      await vi.runAllTimersAsync()
      await expect(pending).resolves.toBe('new')
      expect(readCachedStockUiVersion('ws-1')).toBe('new')
      expect(readCachedStockUiVersion('ws-2')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('junk from the database still resolves to old', async () => {
    rpcMock.mockResolvedValue({ data: 'banana', error: null })
    await expect(fetchStockUiVersion('ws-1')).resolves.toBe('old')
    cacheStockUiVersion('ws-9', 'new')
    expect(readCachedStockUiVersion('ws-9')).toBe('new')
  })

  it('saves through the owner-only function', async () => {
    rpcMock.mockResolvedValue({ data: 'new', error: null })
    await expect(saveStockUiVersion('ws-1', 'new')).resolves.toBe('new')
    expect(rpcMock).toHaveBeenCalledWith('set_workspace_stock_ui_version', {
      p_workspace_id: 'ws-1',
      p_version: 'new',
    })
  })

  it('throws on save error so the screen can say it did not save', async () => {
    rpcMock.mockResolvedValue({ data: null, error: new Error('owner only') })
    await expect(saveStockUiVersion('ws-1', 'new')).rejects.toThrow('owner only')
  })
})
