import { beforeEach, describe, expect, it, vi } from 'vitest'

const { fromMock } = vi.hoisted(() => ({ fromMock: vi.fn() }))

vi.mock('../lib/supabaseClient', () => ({
  supabase: { from: (...args) => fromMock(...args) },
}))

import { createPosition, ensurePositionByName, findDuplicatePosition, updatePosition } from './positionsService.js'

const EXISTING = [
  { id: 1, workspace_id: 'ws-1', name: 'Bartender', department: 'Bar', sort_order: 1 },
  { id: 2, workspace_id: 'ws-1', name: 'Runner', department: 'Service', sort_order: 2 },
]

function mockCatalog(rows = EXISTING) {
  const queries = []
  fromMock.mockImplementation(() => {
    const query = {
      select: vi.fn(() => query),
      insert: vi.fn(() => query),
      update: vi.fn(() => query),
      eq: vi.fn(() => query),
      order: vi.fn(() => query),
      single: vi.fn(() => Promise.resolve({
        data: { id: 99, workspace_id: 'ws-1', name: 'New', department: 'Bar', sort_order: 3 },
        error: null,
      })),
      then: (resolve, reject) => Promise.resolve({ data: rows, error: null }).then(resolve, reject),
    }
    queries.push(query)
    return query
  })
  return queries
}

describe('positionsService duplicates', () => {
  beforeEach(() => fromMock.mockReset())

  it('matches duplicates ignoring case and extra whitespace', () => {
    const positions = EXISTING.map((row) => ({ id: row.id, name: row.name, department: row.department }))
    expect(findDuplicatePosition(positions, { name: '  bartender ', department: 'bar' })?.id).toBe(1)
    expect(findDuplicatePosition(positions, { name: 'Bartender', department: 'Kitchen' })).toBeNull()
    expect(findDuplicatePosition(positions, { name: 'Bartender', department: 'Bar' }, { excludeId: 1 })).toBeNull()
  })

  it('refuses to create a duplicate position in the same department', async () => {
    const queries = mockCatalog()
    await expect(createPosition('ws-1', { name: ' bartender', department: 'Bar' }))
      .rejects.toThrow(/already exists/)
    expect(queries.some((query) => query.insert.mock.calls.length > 0)).toBe(false)
  })

  it('allows the same name in a different department', async () => {
    mockCatalog()
    await expect(createPosition('ws-1', { name: 'Bartender', department: 'Kitchen' }))
      .resolves.toMatchObject({ id: 99 })
  })

  it('refuses to rename a position onto an existing one', async () => {
    mockCatalog()
    await expect(updatePosition('ws-1', 2, { name: 'Bartender', department: 'Bar' }))
      .rejects.toThrow(/already exists/)
    await expect(updatePosition('ws-1', 1, { name: 'Bartender', department: 'Bar' }))
      .resolves.toMatchObject({ id: 99 })
  })

  it('ensurePositionByName is department-aware', async () => {
    mockCatalog()
    await expect(ensurePositionByName('ws-1', 'Runner', 'Service'))
      .resolves.toMatchObject({ id: 2 })
    // A Service Runner must not stand in for a Kitchen Runner: it creates one.
    await expect(ensurePositionByName('ws-1', 'Runner', 'Kitchen'))
      .resolves.toMatchObject({ id: 99 })
  })
})
