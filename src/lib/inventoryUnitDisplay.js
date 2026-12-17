/**
 * P8.31.13 — Inventory Unit display formatting (presentation only).
 * Does not change stored units, quantities, or stock math.
 */

import { t } from '../i18n/i18n'

/** Countable inventory objects — pluralize for quantity !== 1 (including 0). */
const COUNTABLE_UNIT_FORMS = Object.freeze({
  piece: { singular: 'Piece', plural: 'Pieces' },
  pieces: { singular: 'Piece', plural: 'Pieces' },
  bottle: { singular: 'Bottle', plural: 'Bottles' },
  bottles: { singular: 'Bottle', plural: 'Bottles' },
  btl: { singular: 'Bottle', plural: 'Bottles' },
  btls: { singular: 'Bottle', plural: 'Bottles' },
  can: { singular: 'Can', plural: 'Cans' },
  cans: { singular: 'Can', plural: 'Cans' },
  tin: { singular: 'Tin', plural: 'Tins' },
  tins: { singular: 'Tin', plural: 'Tins' },
  roll: { singular: 'Roll', plural: 'Rolls' },
  rolls: { singular: 'Roll', plural: 'Rolls' },
  keg: { singular: 'Keg', plural: 'Kegs' },
  kegs: { singular: 'Keg', plural: 'Kegs' },
  bag: { singular: 'Bag', plural: 'Bags' },
  bags: { singular: 'Bag', plural: 'Bags' },
  pack: { singular: 'Pack', plural: 'Packs' },
  packs: { singular: 'Pack', plural: 'Packs' },
  jar: { singular: 'Jar', plural: 'Jars' },
  jars: { singular: 'Jar', plural: 'Jars' },
  case: { singular: 'Case', plural: 'Cases' },
  cases: { singular: 'Case', plural: 'Cases' },
  box: { singular: 'Box', plural: 'Boxes' },
  boxes: { singular: 'Box', plural: 'Boxes' },
  crate: { singular: 'Crate', plural: 'Crates' },
  crates: { singular: 'Crate', plural: 'Crates' },
  unit: { singular: 'Unit', plural: 'Units' },
  units: { singular: 'Unit', plural: 'Units' },
})

const GREEK_UNIT_PLURALS = Object.freeze({
  'κιβώτιο': 'Κιβώτια',
  'κουτί': 'Κουτιά',
  'τεμάχιο': 'Τεμάχια',
  'φιάλη': 'Φιάλες',
  'πακέτο': 'Πακέτα',
  'ρολό': 'Ρολά',
  'βαρέλι': 'Βαρέλια',
  'σακί': 'Σακιά',
  'βάζο': 'Βάζα',
  'κονσέρβα': 'Κονσέρβες',
  'μονάδα': 'Μονάδες',
})

function countableLabel(forms, isSingular) {
  return t(isSingular ? forms.singular : forms.plural)
}

/** Measured units — fixed abbreviations; never pluralize. */
const MEASURED_UNIT_LABELS = Object.freeze({
  kilogram: 'kg',
  kilograms: 'kg',
  kg: 'kg',
  kgs: 'kg',
  gram: 'g',
  grams: 'g',
  g: 'g',
  gs: 'g',
  liter: 'L',
  liters: 'L',
  litre: 'L',
  litres: 'L',
  l: 'L',
  ls: 'L',
  milliliter: 'mL',
  milliliters: 'mL',
  millilitre: 'mL',
  millilitres: 'mL',
  ml: 'mL',
  mls: 'mL',
})

function lookupMeasuredUnit(key) {
  if (Object.prototype.hasOwnProperty.call(MEASURED_UNIT_LABELS, key)) {
    return MEASURED_UNIT_LABELS[key]
  }
  if (key.endsWith('s')) {
    const stem = key.slice(0, -1)
    if (Object.prototype.hasOwnProperty.call(MEASURED_UNIT_LABELS, stem)) {
      return MEASURED_UNIT_LABELS[stem]
    }
  }
  return ''
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function formatInventoryQuantityNumber(value) {
  const quantity = Number(value)
  if (!Number.isFinite(quantity)) return '0'
  if (Number.isInteger(quantity)) return String(quantity)
  return quantity.toFixed(2).replace(/\.?0+$/, '')
}

/**
 * Human-readable inventory unit label (no quantity).
 * Measured units → kg / g / L / mL. Countable → singular canonical form.
 *
 * @param {unknown} unit
 * @returns {string}
 */
export function formatInventoryUnitLabel(unit) {
  const normalized = `${unit ?? ''}`.replace(/\s+/g, ' ').trim()
  if (!normalized) return ''

  const key = normalized.toLocaleLowerCase('en-US')
  const measured = lookupMeasuredUnit(key)
  if (measured) return measured
  if (Object.prototype.hasOwnProperty.call(COUNTABLE_UNIT_FORMS, key)) {
    return countableLabel(COUNTABLE_UNIT_FORMS[key], true)
  }
  return normalized
}

/**
 * Unit label that agrees with a quantity shown next to it (audit S-18):
 * "1 Bottle" / "20 Bottles"; measured units never pluralize.
 *
 * @param {unknown} quantity
 * @param {unknown} unit
 * @returns {string}
 */
export function formatInventoryUnitLabelForQuantity(quantity, unit) {
  const normalized = `${unit ?? ''}`.replace(/\s+/g, ' ').trim()
  if (!normalized) return ''
  const key = normalized.toLocaleLowerCase('en-US')
  const measured = lookupMeasuredUnit(key)
  if (measured) return measured
  if (Object.prototype.hasOwnProperty.call(COUNTABLE_UNIT_FORMS, key)) {
    const numericQuantity = Number(quantity)
    const isSingular = Number.isFinite(numericQuantity) && numericQuantity === 1
    return countableLabel(COUNTABLE_UNIT_FORMS[key], isSingular)
  }
  const greekPlural = GREEK_UNIT_PLURALS[normalized.toLocaleLowerCase('el-GR')]
  if (greekPlural && Number(quantity) !== 1) return greekPlural
  return normalized
}

/**
 * Format quantity + inventory unit for Stock presentation.
 * Countable: "1 Piece", "2 Pieces", "0 Bottles".
 * Measured: "1 kg", "250 g", "500 mL", "1 L" (never pluralize abbreviations).
 *
 * @param {unknown} quantity
 * @param {unknown} unit
 * @returns {string}
 */
export function formatInventoryUnit(quantity, unit = '') {
  const formattedQuantity = formatInventoryQuantityNumber(quantity)
  const normalizedUnit = `${unit ?? ''}`.replace(/\s+/g, ' ').trim()
  if (!normalizedUnit) return formattedQuantity

  const key = normalizedUnit.toLocaleLowerCase('en-US')
  const numericQuantity = Number(quantity)
  const isSingular = Number.isFinite(numericQuantity) && numericQuantity === 1

  const measured = lookupMeasuredUnit(key)
  if (measured) return `${formattedQuantity} ${measured}`

  if (Object.prototype.hasOwnProperty.call(COUNTABLE_UNIT_FORMS, key)) {
    return `${formattedQuantity} ${countableLabel(COUNTABLE_UNIT_FORMS[key], isSingular)}`
  }
  const greekPlural = GREEK_UNIT_PLURALS[normalizedUnit.toLocaleLowerCase('el-GR')]
  if (greekPlural && !isSingular) return `${formattedQuantity} ${greekPlural}`

  return `${formattedQuantity} ${normalizedUnit}`
}
