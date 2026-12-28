import { describe, expect, it } from 'vitest'
import { autoArrangeFloorTables, findFreeTablePosition, tableFootprint } from './autoArrangeLayout'

const floors = [{ id: 'main', workspace: { x: 0, y: 0, width: 1000, height: 700 } }]

function table(id, x, y, overrides = {}) {
  return {
    id,
    type: 'table',
    floorId: 'main',
    position: { x, y },
    size: { width: 140, height: 140 },
    rotation: 0,
    properties: { shape: 'round', visible: true },
    ...overrides,
  }
}

function overlaps(a, b) {
  const fa = tableFootprint(a)
  const fb = tableFootprint(b)
  const ax = a.position.x - (fa.width - a.size.width) / 2
  const ay = a.position.y - (fa.height - a.size.height) / 2
  const bx = b.position.x - (fb.width - b.size.width) / 2
  const by = b.position.y - (fb.height - b.size.height) / 2
  return ax < bx + fb.width && bx < ax + fa.width && ay < by + fb.height && by < ay + fa.height
}

function expectNoOverlaps(tables) {
  for (let i = 0; i < tables.length; i += 1) {
    for (let j = i + 1; j < tables.length; j += 1) {
      expect(overlaps(tables[i], tables[j]), `${tables[i].id} vs ${tables[j].id}`).toBe(false)
    }
  }
}

describe('autoArrangeFloorTables', () => {
  it('unstacks a diagonal pile into a non-overlapping grid', () => {
    // How new tables used to land: centre + 28px per table, diagonally.
    const tables = Array.from({ length: 12 }, (_, i) => table(`t${i}`, 430 + i * 28, 280 + i * 28))
    const arranged = autoArrangeFloorTables(tables, 'main', floors)
    expectNoOverlaps(arranged)
    // Rows share an x start (columns line up), not a staircase.
    const xs = [...new Set(arranged.map((entry) => Math.round(entry.position.x)))]
    expect(xs.length).toBeLessThan(arranged.length)
  })

  it('still arranges when the tables cannot fit the floor', () => {
    const tables = Array.from({ length: 24 }, (_, i) => table(`t${i}`, 430 + i * 28, 280 + i * 28))
    const arranged = autoArrangeFloorTables(tables, 'main', floors)
    expectNoOverlaps(arranged)
    expect(arranged.some((entry, i) => entry.position.x !== tables[i].position.x)).toBe(true)
  })

  it('accounts for rotation so turned tables do not overlap', () => {
    const tables = Array.from({ length: 8 }, (_, i) => table(`t${i}`, 100 + i * 30, 100 + i * 30, { rotation: 45 }))
    const arranged = autoArrangeFloorTables(tables, 'main', floors)
    expectNoOverlaps(arranged)
  })

  it('leaves other floors and hidden tables alone', () => {
    const tables = [
      table('a', 430, 280),
      table('b', 458, 308),
      table('other', 10, 10, { floorId: 'terrace' }),
      table('hidden', 20, 20, { properties: { shape: 'round', visible: false } }),
    ]
    const arranged = autoArrangeFloorTables(tables, 'main', floors)
    expect(arranged.find((entry) => entry.id === 'other').position).toEqual({ x: 10, y: 10 })
    expect(arranged.find((entry) => entry.id === 'hidden').position).toEqual({ x: 20, y: 20 })
    expectNoOverlaps(arranged.filter((entry) => entry.id === 'a' || entry.id === 'b'))
  })
})

describe('findFreeTablePosition', () => {
  const bounds = { minX: 0, minY: 0, maxX: 1000, maxY: 700, width: 1000, height: 700, centerX: 500, centerY: 350 }

  it('places a new table clear of existing ones, not diagonally on top', () => {
    const existing = [table('a', 72, 72), table('b', 72 + 164, 72)]
    const position = findFreeTablePosition(existing, 'main', { width: 140, height: 140 }, bounds)
    expect(position).not.toBeNull()
    const candidate = table('new', position.x, position.y)
    expect(existing.some((entry) => overlaps(candidate, entry))).toBe(false)
  })

  it('returns null when the floor is full', () => {
    const tiny = { ...bounds, maxX: 220, maxY: 220, width: 220, height: 220 }
    const existing = [table('a', 72, 72)]
    expect(findFreeTablePosition(existing, 'main', { width: 140, height: 140 }, tiny)).toBeNull()
  })
})
