import { beforeEach, describe, expect, it, vi } from 'vitest'

const { rpcMock } = vi.hoisted(() => ({ rpcMock: vi.fn() }))
vi.mock('../lib/supabaseClient', () => ({ supabase: { rpc: (...a) => rpcMock(...a) } }))

import { fetchStockUiVersion, saveStockUiVersion } from './stockUiVersionService'

describe('stockUiVersionService', () => {
  beforeEach(() => rpcMock.mockReset())

  it('reads new only when the database says new', async () => {
    rpcMock.mockResolvedValue({ data: 'new', error: null })
    await expect(fetchStockUiVersion('ws-1')).resolves.toBe('new')
  })

  it('fails safe to old on error, missing function or junk', async () => {
    rpcMock.mockResolvedValue({ data: null, error: { code: 'PGRST202' } })
    await expect(fetchStockUiVersion('ws-1')).resolves.toBe('old')
    rpcMock.mockResolvedValue({ data: 'banana', error: null })
    await expect(fetchStockUiVersion('ws-1')).resolves.toBe('old')
    rpcMock.mockImplementationOnce(async () => { throw new Error('offline') })
    await expect(fetchStockUiVersion('ws-1')).resolves.toBe('old')
    await expect(fetchStockUiVersion('')).resolves.toBe('old')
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
