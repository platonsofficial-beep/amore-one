import { formatInventoryUnit } from './inventoryUnitDisplay'

/**
 * Pack sizes for Quick Take (e.g. 1 Case = 6 Bottles).
 * Stock is always stored in the item's own unit. A pack is an optional
 * way to enter quantities: the app converts packs to units before saving.
 * Needs stock_items.pack_unit + units_per_pack (proposal SQL, not applied yet).
 */

let packSchemaDetected = false

/** Set when a loaded stock_items row carries the pack columns. */
export function notePackSchemaFromRecord(record) {
  if (record && typeof record === 'object' && Object.prototype.hasOwnProperty.call(record, 'units_per_pack')) {
    packSchemaDetected = true
  }
}

export function isStockPackSchemaAvailable() {
  return packSchemaDetected
}

export function __setPackSchemaAvailableForTests(value) {
  packSchemaDetected = Boolean(value)
}

export const PACK_UNIT_MAX_LENGTH = 40

export function normalizePackUnit(value) {
  const text = `${value ?? ''}`.trim().slice(0, PACK_UNIT_MAX_LENGTH)
  return text || null
}

export function normalizeUnitsPerPack(value) {
  if (value === null || value === undefined || `${value}`.trim() === '') return null
  const number = Number(`${value}`.replace(',', '.'))
  if (!Number.isFinite(number) || number <= 0) return null
  return Math.round(number * 1000) / 1000
}

/** @returns {{ packUnit: string, unitsPerPack: number } | null} */
export function resolveItemPack(item) {
  const packUnit = normalizePackUnit(item?.packUnit ?? item?.pack_unit)
  const unitsPerPack = normalizeUnitsPerPack(item?.unitsPerPack ?? item?.units_per_pack)
  if (!packUnit || !unitsPerPack || unitsPerPack === 1) return null
  return { packUnit, unitsPerPack }
}

/** T-03: measured units are abbreviations and never take an s ("2 kg", not "2 kgs"). */
const MEASURED_UNITS = new Set(['kg', 'g', 'l', 'ml', 'cl', 'mg', 'lb', 'oz'])

function pluralize(word, quantity) {
  const text = `${word ?? ''}`.trim()
  if (!text) return ''
  if (MEASURED_UNITS.has(text.toLowerCase())) return text
  // A unit someone typed in Greek (e.g. Κιβώτιο) never takes an English s.
  if (!/^[A-Za-z][A-Za-z ]*$/.test(text)) return text
  if (Math.abs(Number(quantity)) === 1) return text
  if (/(s|x|ch|sh)$/i.test(text)) return `${text}es`
  if (/[^aeiou]y$/i.test(text)) return `${text.slice(0, -1)}ies`
  return `${text}s`
}

const KNOWN_UNIT_WORDS = new Set([
  'piece', 'pieces', 'bottle', 'bottles', 'can', 'cans', 'tin', 'tins',
  'roll', 'rolls', 'keg', 'kegs', 'bag', 'bags', 'pack', 'packs',
  'jar', 'jars', 'case', 'cases', 'box', 'boxes', 'crate', 'crates',
  'unit', 'units', 'kilogram', 'kilograms', 'gram', 'grams',
  'liter', 'liters', 'litre', 'litres', 'milliliter', 'milliliters',
])

export function formatQuantityWithUnit(quantity, unit) {
  const number = Number(quantity)
  const shown = Number.isFinite(number) ? Math.round(number * 1000) / 1000 : 0
  const text = `${unit ?? ''}`.trim()
  // Catalog units localize + pluralize properly (Can -> Κουτιά, Case -> Κιβώτια).
  if (KNOWN_UNIT_WORDS.has(text.toLowerCase()) || /[\u0370-\u03FF]/.test(text)) return formatInventoryUnit(shown, text)
  const word = pluralize(unit, shown)
  return word ? `${shown} ${word}` : `${shown}`
}

/**
 * Round a needed quantity UP to whole packs for ordering: needing 66 cans
 * with a 24-can case suggests 3 cases = 72 cans. No pack → unchanged.
 * @returns {{ quantity: number, packCount: number|null, pack: object|null }}
 */
export function roundQuantityUpToPack(quantity, pack) {
  const needed = Number(quantity) || 0
  if (!pack || !(needed > 0)) return { quantity: needed, packCount: null, pack: pack ?? null }
  const packCount = Math.ceil(needed / pack.unitsPerPack - 1e-9)
  return {
    quantity: Math.round(packCount * pack.unitsPerPack * 1000) / 1000,
    packCount,
    pack,
  }
}

/** "3 Cases (72 Cans)" when the quantity is whole packs, else base label. */
export function formatPackQuantity(quantity, unit, pack) {
  const base = formatQuantityWithUnit(quantity, unit)
  if (!pack) return base
  const packs = (Number(quantity) || 0) / pack.unitsPerPack
  if (!(packs > 0) || Math.abs(packs - Math.round(packs)) > 1e-9) return base
  return `${formatQuantityWithUnit(Math.round(packs), pack.packUnit)} (${base})`
}

/** Packs → base units. mode 'pack' or 'unit'. */
export function toBaseQuantity(quantity, mode, pack) {
  const number = Number(quantity)
  if (!Number.isFinite(number) || number <= 0) return 0
  if (mode === 'pack' && pack) return Math.round(number * pack.unitsPerPack * 1000) / 1000
  return Math.round(number * 1000) / 1000
}

/** "8 Cases · 48 Bottles" or "36 Bottles". */
export function formatBalanceWithPack(quantity, unit, pack) {
  const base = formatQuantityWithUnit(quantity, unit)
  if (!pack) return base
  const packs = Math.floor((Number(quantity) || 0) / pack.unitsPerPack)
  const rest = Math.round(((Number(quantity) || 0) - packs * pack.unitsPerPack) * 1000) / 1000
  if (packs <= 0 || Number(quantity) < 0) return base
  const packText = formatQuantityWithUnit(packs, pack.packUnit)
  return rest > 0 ? `${packText} + ${formatQuantityWithUnit(rest, unit)} · ${base}` : `${packText} · ${base}`
}

/**
 * Plan one take. Taking more than the balance is allowed, with a warning;
 * the balance goes below 0 (a real minus) until the next count or delivery.
 */
export function planQuickTake({ balance = 0, quantity = 0, mode = 'unit', pack = null, unit = '' } = {}) {
  const baseQuantity = toBaseQuantity(quantity, mode, pack)
  const before = Number(balance) || 0
  const raw = Math.round((before - baseQuantity) * 1000) / 1000
  // Taking more than stock shows is allowed: the balance shows a real minus.
  const after = raw
  const enteredUnit = mode === 'pack' && pack ? pack.packUnit : unit
  return {
    baseQuantity,
    before,
    after,
    shortfall: raw < 0 ? Math.round(-raw * 1000) / 1000 : 0,
    goesNegative: baseQuantity > 0 && raw < 0,
    enteredLabel: formatQuantityWithUnit(quantity, enteredUnit),
    baseLabel: formatQuantityWithUnit(baseQuantity, unit),
  }
}

/**
 * Opening quantity for the take sheet. Never defaults past what is on hand:
 * a full pack only when a full pack is actually there, otherwise single
 * units (or 1 when stock shows nothing, so the
 * warning path still explains itself).
 */
export function resolveQuickTakeDefault({ balance = 0, pack = null, lastMode = '' } = {}) {
  const available = Number(balance) || 0
  if (pack && lastMode !== 'unit' && available >= pack.unitsPerPack) {
    return { mode: 'pack', quantity: 1 }
  }
  if (available > 0) {
    // Less than a full pack on hand: open in single units, never past stock.
    return { mode: 'unit', quantity: Math.min(1, Math.round(available * 1000) / 1000) }
  }
  return { mode: pack && lastMode !== 'unit' ? 'pack' : 'unit', quantity: 1 }
}

export const QUICK_TAKE_UNDO_WINDOW_MS = 15 * 60 * 1000

export function canUndoQuickTake(takenAt, now = Date.now()) {
  const time = typeof takenAt === 'number' ? takenAt : Date.parse(takenAt ?? '')
  if (!Number.isFinite(time)) return false
  return now - time >= 0 && now - time <= QUICK_TAKE_UNDO_WINDOW_MS
}
