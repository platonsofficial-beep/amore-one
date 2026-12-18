import { beforeEach, describe, expect, it, vi } from 'vitest'

const { fromMock, rpcMock } = vi.hoisted(() => ({
  fromMock: vi.fn(),
  rpcMock: vi.fn(),
}))

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    from: (...args) => fromMock(...args),
    rpc: (...args) => rpcMock(...args),
  },
}))

import { fetchReservationContacts } from './reservationContactAccess'

function createQuery(result) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
  }
  query.then = (resolve) => Promise.resolve(result).then(resolve)
  return query
}

describe('fetchReservationContacts', () => {
  beforeEach(() => {
    fromMock.mockReset()
    rpcMock.mockReset()
  })

  it('returns contacts from the gated RPC for reservation managers', async () => {
    rpcMock.mockResolvedValue({
      data: [{ id: 'r1', phone: '+35799123456', guest_email: 'a@example.com' }],
      error: null,
    })
    const contacts = await fetchReservationContacts('ws-1')
    expect(rpcMock).toHaveBeenCalledWith('get_reservation_contacts', { p_workspace_id: 'ws-1' })
    expect(contacts.get('r1')).toEqual({ phone: '+35799123456', guestEmail: 'a@example.com' })
    expect(fromMock).not.toHaveBeenCalled()
  })

  it('returns empty for staff (RPC returns no rows), without direct select', async () => {
    rpcMock.mockResolvedValue({ data: [], error: null })
    const contacts = await fetchReservationContacts('ws-1')
    expect(contacts.size).toBe(0)
    expect(fromMock).not.toHaveBeenCalled()
  })

  it('falls back to direct select before the SQL is applied', async () => {
    rpcMock.mockResolvedValue({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function' },
    })
    fromMock.mockReturnValue(createQuery({
      data: [{ id: 'r1', phone: '123', guest_email: null }],
      error: null,
    }))
    const contacts = await fetchReservationContacts('ws-1')
    expect(contacts.get('r1')).toEqual({ phone: '123', guestEmail: '' })
  })

  it('never throws when both paths fail', async () => {
    rpcMock.mockResolvedValue({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function' },
    })
    fromMock.mockReturnValue(createQuery({ data: null, error: { message: 'permission denied' } }))
    await expect(fetchReservationContacts('ws-1')).resolves.toEqual(new Map())
  })
})
