import { FLOOR_PLAN_OBJECT_TYPES } from '../models/floorPlanObject'
import { createDefaultFloor, createDefaultWorkspace, getWorkspaceBounds } from '../models/floorWorkspace'

const MIN_GAP = 36
const FLOOR_MARGIN = 72
const ROW_BREAK_THRESHOLD = 120

function getFloorWorkspaceBounds(floors, floorId) {
  const floor = floors.find((entry) => entry.id === floorId)
  const workspace = {
    ...createDefaultFloor(),
    ...(floor?.workspace ?? createDefaultWorkspace()),
  }
  return getWorkspaceBounds(workspace)
}

/**
 * Axis-aligned footprint of a table, including rotation: a 140×140 table
 * turned 45° occupies ~198×198, and arranging by the unrotated size is
 * what made rotated tables overlap their neighbours.
 */
export function tableFootprint(table) {
  const width = Math.max(1, Number(table?.size?.width) || 1)
  const height = Math.max(1, Number(table?.size?.height) || 1)
  const rotation = ((Number(table?.rotation) || 0) % 180 + 180) % 180
  const rad = (rotation * Math.PI) / 180
  const cos = Math.abs(Math.cos(rad))
  const sin = Math.abs(Math.sin(rad))
  return {
    width: width * cos + height * sin,
    height: width * sin + height * cos,
  }
}

function sortTablesForArrange(left, right) {
  const leftCenterY = left.position.y + left.size.height / 2
  const rightCenterY = right.position.y + right.size.height / 2

  if (Math.abs(leftCenterY - rightCenterY) > ROW_BREAK_THRESHOLD) {
    return leftCenterY - rightCenterY
  }

  return (left.position.x + left.size.width / 2) - (right.position.x + right.size.width / 2)
}

function buildRowGroups(tables, cols) {
  const rows = []
  for (let index = 0; index < tables.length; index += cols) {
    rows.push(tables.slice(index, index + cols))
  }
  return rows
}

function measureLayout(tables, cols, gap, margin, bounds) {
  const rows = buildRowGroups(tables, cols)
  const rowWidths = rows.map((rowTables) => (
    rowTables.reduce((sum, table) => sum + tableFootprint(table).width, 0)
    + gap * Math.max(rowTables.length - 1, 0)
  ))
  const rowHeights = rows.map((rowTables) => (
    Math.max(...rowTables.map((table) => tableFootprint(table).height))
  ))
  const totalHeight = rowHeights.reduce((sum, height) => sum + height, 0)
    + gap * Math.max(rows.length - 1, 0)
  const maxRowWidth = Math.max(...rowWidths, 0)
  const availW = bounds.width - margin * 2
  const availH = bounds.height - margin * 2
  return {
    cols,
    rows,
    rowHeights,
    totalHeight,
    maxRowWidth,
    gap,
    margin,
    fits: maxRowWidth <= availW && totalHeight <= availH,
    // How far outside the floor this grid would spill; 0 when it fits.
    overflow: Math.max(0, maxRowWidth - availW) + Math.max(0, totalHeight - availH),
  }
}

/**
 * Pick a column count whose grid matches the floor's shape. Prefer a
 * layout that fits; when the tables physically cannot fit (a full venue
 * on the default floor), prefer the least overflow — the grid then
 * extends past the floor edge in neat rows instead of the old behaviour
 * of giving up and leaving the tables stacked diagonally on each other.
 * Gaps and margins shrink before giving up on fitting.
 */
function chooseLayout(tables, bounds) {
  const attempts = [
    { gap: MIN_GAP, margin: FLOOR_MARGIN },
    { gap: 24, margin: 48 },
    { gap: 16, margin: 32 },
    { gap: 8, margin: 16 },
  ]
  let bestOverflow = null
  for (const { gap, margin } of attempts) {
    let bestFit = null
    for (let cols = 1; cols <= tables.length; cols += 1) {
      const layout = measureLayout(tables, cols, gap, margin, bounds)
      if (layout.fits) {
        // Among fitting grids, the one closest to the floor's aspect
        // ratio reads as rows across the room, not a diagonal chain.
        const aspectError = Math.abs(
          (layout.maxRowWidth / Math.max(1, layout.totalHeight))
          - (bounds.width / Math.max(1, bounds.height)),
        )
        if (!bestFit || aspectError < bestFit.aspectError) {
          bestFit = { ...layout, aspectError }
        }
      } else if (!bestOverflow || layout.overflow < bestOverflow.overflow) {
        bestOverflow = layout
      }
    }
    if (bestFit) return bestFit
  }
  return bestOverflow
}

export function autoArrangeFloorTables(objects, floorId, floors) {
  const bounds = getFloorWorkspaceBounds(floors, floorId)
  const tables = objects
    .filter((object) => (
      object.type === FLOOR_PLAN_OBJECT_TYPES.TABLE
      && object.floorId === floorId
      && object.properties?.visible !== false
    ))
    .sort(sortTablesForArrange)

  if (!tables.length) return objects

  const layout = chooseLayout(tables, bounds)
  if (!layout) return objects

  const positions = new Map()
  let y = bounds.minY + layout.margin

  layout.rows.forEach((rowTables, rowIndex) => {
    // Left-aligned rows on a shared grid: every row starts at the same x
    // and tables sit one gap apart, so columns line up. (The old code
    // stretched gaps to fill the floor and centred short rows, which
    // read as a diagonal staircase.) No clamping to the floor either:
    // clamping a grid that spills would stack the spill tables on top
    // of their neighbours at the edge.
    let x = bounds.minX + layout.margin
    rowTables.forEach((table) => {
      const footprint = tableFootprint(table)
      // Centre the (possibly rotated) table in its footprint cell.
      positions.set(table.id, {
        x: x + (footprint.width - table.size.width) / 2,
        y: y + (footprint.height - table.size.height) / 2,
      })
      x += footprint.width + layout.gap
    })
    y += layout.rowHeights[rowIndex] + layout.gap
  })

  return objects.map((object) => {
    const nextPosition = positions.get(object.id)
    if (!nextPosition) return object
    return {
      ...object,
      position: nextPosition,
    }
  })
}

function rectsOverlap(left, right, gap) {
  return left.x < right.x + right.width + gap
    && right.x < left.x + left.width + gap
    && left.y < right.y + right.height + gap
    && right.y < left.y + left.height + gap
}

/**
 * First free spot for a new table, scanning the floor in reading order.
 * New tables used to land at centre + 28px per existing table — a
 * diagonal stack of overlapping tables. Returns null when the floor is
 * full, so the caller can fall back to the centre.
 */
export function findFreeTablePosition(objects, floorId, size, bounds, gap = 24) {
  const taken = (objects ?? [])
    .filter((object) => object.floorId === floorId && object.properties?.visible !== false)
    .map((object) => {
      const footprint = tableFootprint(object)
      return {
        x: object.position.x - (footprint.width - object.size.width) / 2,
        y: object.position.y - (footprint.height - object.size.height) / 2,
        width: footprint.width,
        height: footprint.height,
      }
    })
  const step = 20
  for (let y = bounds.minY + FLOOR_MARGIN; y + size.height <= bounds.maxY - 16; y += step) {
    for (let x = bounds.minX + FLOOR_MARGIN; x + size.width <= bounds.maxX - 16; x += step) {
      const candidate = { x, y, width: size.width, height: size.height }
      if (!taken.some((rect) => rectsOverlap(candidate, rect, gap))) {
        return { x, y }
      }
    }
  }
  return null
}
