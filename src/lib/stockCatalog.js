import {
  SELECTABLE_INVENTORY_UNIT_PRESETS,
  normalizePackagingNote,
  resolveProductCreateEditInventoryUnit,
  toSelectableInventoryUnit,
} from './inventoryUnitStandard.js'

import { normalizePackUnit, normalizeUnitsPerPack } from './stockPackUnits.js'
import { t } from '../i18n/i18n'

export { normalizePackagingNote }
export {
  PRODUCT_CREATE_EDIT_INVENTORY_UNIT_ERROR,
  PRODUCT_CREATE_EDIT_LEGACY_COMPOSITE_UNIT_ERROR,
  resolveProductCreateEditInventoryUnit,
} from './inventoryUnitStandard.js'

/** P8.31.6a/b — optional product metadata write limits (app-enforced). */
export const PRODUCT_METADATA_LIMITS = Object.freeze({
  brand: 120,
  size: 80,
  barcode: 64,
})

/**
 * Normalize optional product metadata text.
 * Empty → null. Trim + collapse whitespace. Cap at maxLength.
 *
 * @param {unknown} value
 * @param {number} maxLength
 * @returns {string|null}
 */
export function normalizeOptionalProductMetadata(value, maxLength) {
  if (value == null) return null
  const trimmed = `${value}`.replace(/\s+/g, ' ').trim()
  if (!trimmed) return null
  const max = Number(maxLength)
  if (!Number.isFinite(max) || max <= 0) return trimmed
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed
}

export function normalizeProductBrand(value) {
  return normalizeOptionalProductMetadata(value, PRODUCT_METADATA_LIMITS.brand)
}

export function normalizeProductSize(value) {
  return normalizeOptionalProductMetadata(value, PRODUCT_METADATA_LIMITS.size)
}

export function normalizeProductBarcode(value) {
  return normalizeOptionalProductMetadata(value, PRODUCT_METADATA_LIMITS.barcode)
}

export const STOCK_UNIT_CUSTOM_VALUE = '__custom__'

export const STOCK_CATEGORIES = [
  'Spirits',
  'Syrups & Purées',
  'Beverages',
  'Wine',
  'Fresh',
  'Vegetables',
  'Meat and Seafood',
  'Consumables',
  'Other',
]

export const STOCK_LOCATIONS = [
  'Main Storage',
  'Bar',
  'Fridge',
  'Freezer',
  'Wine Storage',
  'Coffee Station',
  'Kitchen',
  'Other',
]

/** Placeholder select/button value reserved for P8.26.6 Create Storage dialog. */
export const STOCK_CREATE_STORAGE_OPTION_VALUE = '__create_storage__'

/**
 * Map workspace storage rows to catalog select options.
 * Uses locationKey as the stored value and name as the label.
 *
 * @param {Array<{ locationKey?: string, location_key?: string, name?: string }>|null|undefined} storages
 * @returns {Array<{ value: string, label: string }>}
 */
export function mapWorkspaceStoragesToSelectOptions(storages) {
  return (Array.isArray(storages) ? storages : [])
    .map((row) => {
      const value = `${row?.locationKey ?? row?.location_key ?? ''}`.trim()
      if (!value) return null
      const label = `${row?.name ?? value}`.trim() || value
      return { value, label }
    })
    .filter(Boolean)
}

/**
 * Prefer active workspace storages; fall back to STOCK_LOCATIONS when empty.
 * Does not remove STOCK_LOCATIONS from the codebase.
 *
 * @param {Array|null|undefined} workspaceStorages
 * @returns {Array<{ value: string, label: string }>}
 */
export function resolveCatalogStorageSelectOptions(workspaceStorages) {
  const mapped = mapWorkspaceStoragesToSelectOptions(workspaceStorages)
  if (mapped.length > 0) return mapped
  return STOCK_LOCATIONS.map((location) => ({ value: location, label: location }))
}

/**
 * Keep the current selection visible even when it is not in the catalog list.
 *
 * @param {Array<{ value: string, label: string }>|null|undefined} options
 * @param {string|null|undefined} selectedValue
 * @returns {Array<{ value: string, label: string }>}
 */
export function withPreservedStorageSelection(options, selectedValue) {
  const list = Array.isArray(options) ? [...options] : []
  const selected = `${selectedValue ?? ''}`.trim()
  if (!selected) return list
  if (list.some((option) => option.value === selected)) return list
  return [...list, { value: selected, label: selected }]
}

const LEGACY_STOCK_CATEGORY_MAP = {
  Wines: 'Wine',
  Wine: 'Wine',
  Beers: 'Beverages',
  Beer: 'Beverages',
  'Soft Drinks': 'Beverages',
  Coffee: 'Beverages',
  Kitchen: 'Other',
  'Bar Supplies': 'Consumables',
  Housekeeping: 'Consumables',
}

const LEGACY_STOCK_TYPE_MAP = {
  'red wine': 'Red Wine',
  'white wine': 'White Wine',
  'rosé wine': 'Rosé Wine',
  'sparkling wine': 'Sparkling Wine',
  champagne: 'Champagne',
  'dessert wine': 'Dessert Wine',
  'fortified wine': 'Other',
  lager: 'Beer',
  ipa: 'Beer',
  ale: 'Beer',
  stout: 'Beer',
  cider: 'Beer',
  'non-alcoholic beer': 'Beer',
  soda: 'Soda / Tonic',
  tonic: 'Soda / Tonic',
  cola: 'Soft Drink',
  lemonade: 'Soft Drink',
  juice: 'Juice',
  'energy drink': 'Energy Drink',
  water: 'Water',
  'sparkling water': 'Water',
  mezcal: 'Tequila',
  liqueur: 'Vermouth & Liqueur',
  vermouth: 'Vermouth & Liqueur',
  brandy: 'Cognac',
  whiskey: 'Whiskey',
}

export const STOCK_TYPES_BY_CATEGORY = {
  Spirits: [
    'Vodka',
    'Gin',
    'Tequila',
    'Whiskey',
    'Rum',
    'Cognac',
    'Vermouth & Liqueur',
    'Aperitif',
    'Other',
  ],
  'Syrups & Purées': [
    'Syrup',
    'Purée',
    'Cordial',
    'Shrub',
    'Other',
  ],
  Beverages: [
    'Beer',
    'Soft Drink',
    'Water',
    'Juice',
    'Energy Drink',
    'Soda / Tonic',
    'Other',
  ],
  Wine: [
    'White Wine',
    'Rosé Wine',
    'Red Wine',
    'Sparkling Wine',
    'Champagne',
    'Dessert Wine',
    'Other',
  ],
  Fresh: [
    'Citrus',
    'Fruit',
    'Herbs',
    'Dairy',
    'Garnish',
    'Other',
  ],
  Vegetables: [
    'Leafy greens',
    'Root vegetables',
    'Tomatoes',
    'Onions and garlic',
    'Other',
  ],
  'Meat and Seafood': [
    'Beef',
    'Poultry',
    'Pork',
    'Fish',
    'Shellfish',
    'Other',
  ],
  Consumables: [
    'Napkins',
    'Straws',
    'Cleaning',
    'Packaging',
    'Other',
  ],
  Other: ['Other'],
}

/** P8.31.2 — thin consumer of inventoryUnitStandard selectable vocabulary. */
export const STOCK_GENERAL_UNIT_PRESETS = [...SELECTABLE_INVENTORY_UNIT_PRESETS]

/**
 * Category lists share the same canonical physical vocabulary.
 * Packaging-only and legacy composites are not selectable inventory units.
 */
export const STOCK_UNIT_PRESETS_BY_CATEGORY = {
  Spirits: [...STOCK_GENERAL_UNIT_PRESETS],
  'Syrups & Purées': [...STOCK_GENERAL_UNIT_PRESETS],
  Beverages: [...STOCK_GENERAL_UNIT_PRESETS],
  Wine: [...STOCK_GENERAL_UNIT_PRESETS],
  Fresh: [...STOCK_GENERAL_UNIT_PRESETS],
  Vegetables: [...STOCK_GENERAL_UNIT_PRESETS],
  'Meat and Seafood': [...STOCK_GENERAL_UNIT_PRESETS],
  Consumables: [...STOCK_GENERAL_UNIT_PRESETS],
  Other: [...STOCK_GENERAL_UNIT_PRESETS],
}

export const STOCK_DEFAULT_UNIT_BY_CATEGORY = {
  Spirits: 'Bottle',
  'Syrups & Purées': 'Bottle',
  Beverages: 'Bottle',
  Wine: 'Bottle',
  Fresh: 'Kilogram',
  Vegetables: 'Kilogram',
  'Meat and Seafood': 'Kilogram',
  Consumables: 'Piece',
  Other: 'Piece',
}

export const STOCK_DEFAULT_LOCATION_BY_CATEGORY = {
  Spirits: 'Bar',
  'Syrups & Purées': 'Bar',
  Beverages: 'Main Storage',
  Wine: 'Wine Storage',
  Fresh: 'Fridge',
  Vegetables: 'Fridge',
  'Meat and Seafood': 'Fridge',
  Consumables: 'Main Storage',
  Other: 'Main Storage',
}

export function normalizeStockCategory(category) {
  const trimmed = `${category ?? ''}`.trim()
  if (!trimmed) return 'Other'
  return LEGACY_STOCK_CATEGORY_MAP[trimmed] ?? trimmed
}

export function normalizeStockItemType(category, itemType) {
  const trimmed = `${itemType ?? ''}`.trim()
  if (!trimmed) return 'Other'

  const legacy = LEGACY_STOCK_TYPE_MAP[trimmed.toLowerCase()]
  const candidate = legacy ?? trimmed
  const options = getStockTypeOptionsForCategory(category)

  if (options.includes(candidate)) return candidate

  const caseInsensitive = options.find(
    (option) => option.toLowerCase() === candidate.toLowerCase(),
  )
  if (caseInsensitive) return caseInsensitive

  return options.includes('Other') ? 'Other' : (options[0] ?? 'Other')
}

export function getStockTypeOptionsForCategory(category) {
  const normalized = normalizeStockCategory(category)
  return STOCK_TYPES_BY_CATEGORY[normalized] ?? STOCK_TYPES_BY_CATEGORY.Other
}

export function getStockUnitPresetsForCategory(category) {
  const normalized = normalizeStockCategory(category)
  const presets = STOCK_UNIT_PRESETS_BY_CATEGORY[normalized] ?? STOCK_GENERAL_UNIT_PRESETS
  return Array.from(new Set(presets))
}

export function getDefaultUnitForCategory(category) {
  const normalized = normalizeStockCategory(category)
  return STOCK_DEFAULT_UNIT_BY_CATEGORY[normalized] ?? 'Piece'
}

export function getDefaultLocationForCategory(category) {
  const normalized = normalizeStockCategory(category)
  return STOCK_DEFAULT_LOCATION_BY_CATEGORY[normalized] ?? 'Main Storage'
}

export function resolveStockItemType(item) {
  return normalizeStockItemType(item?.category, item?.itemType ?? item?.item_type)
}

export function resolveStockStorageLocation(item) {
  const location = `${item?.storageLocation ?? item?.storage_location ?? ''}`.trim()
  if (location) return location
  return getDefaultLocationForCategory(item?.category)
}

export function resolveStockTargetQuantity(item) {
  const raw = item?.targetQuantity ?? item?.target_quantity
  if (raw === null || raw === undefined || raw === '') return null
  const parsed = Number(raw)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

/**
 * One par for Low and To order.
 * Positive target_quantity wins (it is already the order source of truth).
 * Otherwise a positive minimum_quantity is the par. Neither column is dropped.
 */
export function resolveStockParQuantity(item) {
  const target = resolveStockTargetQuantity(item)
  if (target !== null) return target
  const minimum = Number(item?.minimumQuantity ?? item?.minimum_quantity ?? 0)
  return Number.isFinite(minimum) && minimum > 0 ? minimum : 0
}

/**
 * Quantity already on its way per product: open orders only (draft or
 * sent), minus what was already received. Received/cancelled orders do
 * not count — received stock is already in the on-hand quantity.
 * Platon 2026-12-30: Suggest kept proposing the same order again and
 * again because it never subtracted the order he had just created.
 */
export function incomingOrderQuantityByItem(orders = []) {
  const byItem = new Map()
  ;(Array.isArray(orders) ? orders : []).forEach((order) => {
    const status = `${order?.status ?? ''}`.trim().toLowerCase()
    if (status !== 'draft' && status !== 'sent') return
    ;(Array.isArray(order?.items) ? order.items : []).forEach((line) => {
      const itemId = line?.stockItemId ?? line?.stock_item_id
      if (itemId == null || `${itemId}`.trim() === '') return
      const open = Math.max(0, (Number(line?.quantity) || 0)
        - (Number(line?.receivedQuantity ?? line?.received_quantity) || 0))
      if (open > 0) byItem.set(`${itemId}`, (byItem.get(`${itemId}`) || 0) + open)
    })
  })
  return byItem
}

export function resolveIncomingQuantity(item, incomingQuantity) {
  const raw = incomingQuantity ?? item?.incomingQuantity ?? item?.incoming_quantity ?? 0
  return Math.max(0, Number(raw) || 0)
}

export function computeSuggestedOrder(item, incomingQuantity) {
  // A minus total orders like 0, never more than par. What is already
  // on an open order counts towards par, so it is never proposed twice.
  const current = Math.max(0, Number(item?.currentQuantity ?? item?.current_quantity ?? 0) || 0)
  const incoming = resolveIncomingQuantity(item, incomingQuantity)
  const par = resolveStockParQuantity(item)
  if (!(par > 0) || current + incoming >= par) return 0
  return Math.max(0, par - current - incoming)
}

export function itemNeedsOrder(item, incomingQuantity) {
  return computeSuggestedOrder(item, incomingQuantity) > 0
}

/**
 * The only "To order" set: active products whose on-hand is under the catalog
 * target (or the minimum when no target is set). KPI, the To order card,
 * the order filter, Create order, Suggest order, Today, and the mobile header
 * all use this list.
 *
 * @param {unknown} items
 */
export function selectItemsToOrder(items = [], orders = null) {
  const incomingByItem = Array.isArray(orders) ? incomingOrderQuantityByItem(orders) : null
  return (Array.isArray(items) ? items : []).filter((item) => (
    item && item.active !== false && itemNeedsOrder(
      item,
      incomingByItem ? (incomingByItem.get(`${item.id}`) || 0) : undefined,
    )
  ))
}

export function resolveStockFormUnit(form) {
  if (form.unitPreset === STOCK_UNIT_CUSTOM_VALUE) {
    return `${form.customUnit ?? ''}`.trim()
  }
  return `${form.unitPreset ?? ''}`.trim()
}

/**
 * Resolve the inventory unit string to persist from Product Create/Edit.
 * Unchanged legacy persisted units are preserved; new/changed values must be canonical.
 *
 * @param {object} form
 * @returns {string}
 */
export function resolveStockFormUnitForSave(form) {
  const resolved = resolveProductCreateEditInventoryUnit({
    proposedUnit: resolveStockFormUnit(form),
    persistedUnit: form?.persistedUnit ?? '',
  })
  return resolved.unitToSave ?? ''
}

export function resolveUnitFieldsForForm(unit, category) {
  const normalizedCategory = normalizeStockCategory(category)
  const presets = getStockUnitPresetsForCategory(normalizedCategory)
  const normalizedUnit = `${unit ?? ''}`.trim()

  if (normalizedUnit && presets.includes(normalizedUnit)) {
    return { unitPreset: normalizedUnit, customUnit: '' }
  }

  const selectable = toSelectableInventoryUnit(normalizedUnit)
  if (selectable && presets.includes(selectable) && selectable === normalizedUnit) {
    return { unitPreset: selectable, customUnit: '' }
  }

  if (normalizedUnit) {
    // Legacy / non-preset display only — Custom free-text entry is locked in the UI.
    return { unitPreset: STOCK_UNIT_CUSTOM_VALUE, customUnit: normalizedUnit }
  }

  return {
    unitPreset: getDefaultUnitForCategory(normalizedCategory),
    customUnit: '',
  }
}

export function buildEmptyStockItemForm(category = '') {
  const requested = `${category ?? ''}`.trim()
  if (!requested) {
    return {
      name: '',
      brand: '',
      category: '',
      itemType: '',
      supplier: '',
      storageLocation: '',
      unitPreset: '',
      customUnit: '',
      persistedUnit: '',
      size: '',
      packagingNote: '',
      packUnit: '',
      unitsPerPack: '',
      barcode: '',
      currentQuantity: '',
      minimumQuantity: '',
      targetQuantity: '',
      orderQuantity: '',
      purchasePrice: '',
    }
  }

  const normalizedCategory = normalizeStockCategory(requested)

  return {
    name: '',
    brand: '',
    category: normalizedCategory,
    // Never default to the first subcategory (Beer/Beef/...): the user
    // chooses, validation enforces it.
    itemType: '',
    supplier: '',
    storageLocation: getDefaultLocationForCategory(normalizedCategory),
    unitPreset: getDefaultUnitForCategory(normalizedCategory),
    customUnit: '',
    persistedUnit: '',
    size: '',
    packagingNote: '',
    packUnit: '',
    unitsPerPack: '',
    barcode: '',
    currentQuantity: '',
    minimumQuantity: '',
    targetQuantity: '',
    orderQuantity: '',
    purchasePrice: '',
  }
}

export function stockItemToDuplicateForm(item) {
  const form = stockItemToForm(item)
  const selectable = toSelectableInventoryUnit(item?.unit)
  const category = form.category

  return {
    ...form,
    name: '',
    currentQuantity: '',
    // Duplicate is a new product — must save a canonical physical unit.
    persistedUnit: '',
    unitPreset: selectable || getDefaultUnitForCategory(category),
    customUnit: '',
  }
}

export function stockItemToForm(item) {
  const category = normalizeStockCategory(item?.category)
  const itemType = normalizeStockItemType(category, resolveStockItemType(item))
  const unitFields = resolveUnitFieldsForForm(item?.unit, category)
  const orderQuantity = item?.orderQuantity ?? item?.order_quantity
  const targetQuantity = item?.targetQuantity ?? item?.target_quantity
  const persistedUnit = `${item?.unit ?? ''}`.trim()

  return {
    name: item?.name ?? '',
    brand: normalizeProductBrand(item?.brand ?? null) ?? '',
    category,
    itemType,
    supplier: item?.supplier ?? '',
    storageLocation: resolveStockStorageLocation(item),
    ...unitFields,
    persistedUnit,
    size: normalizeProductSize(item?.size ?? null) ?? '',
    packagingNote: normalizePackagingNote(
      item?.packagingNote ?? item?.packaging_note ?? null,
    ) ?? '',
    packUnit: `${item?.packUnit ?? item?.pack_unit ?? ''}`,
    unitsPerPack: item?.unitsPerPack ?? item?.units_per_pack ?? '',
    barcode: normalizeProductBarcode(item?.barcode ?? null) ?? '',
    currentQuantity: item?.currentQuantity ?? item?.current_quantity ?? '',
    minimumQuantity: item?.minimumQuantity ?? item?.minimum_quantity ?? '',
    targetQuantity: targetQuantity === null || targetQuantity === undefined || targetQuantity === ''
      ? ''
      : targetQuantity,
    orderQuantity: orderQuantity === null || orderQuantity === undefined || orderQuantity === ''
      ? ''
      : orderQuantity,
    purchasePrice: item?.costPrice ?? item?.cost_price ?? '',
  }
}

export function validateStockItemForm(form) {
  const name = `${form.name ?? ''}`.trim()
  if (!name) return t("Please enter a product name.")

  const rawCategory = `${form.category ?? ''}`.trim()
  if (!rawCategory) return t("Please select a category.")

  const category = normalizeStockCategory(rawCategory)
  if (!category) return t("Please select a category.")

  const itemType = `${form.itemType ?? ''}`.trim()
  if (!itemType) return t("Please select a product type.")

  const typeOptions = getStockTypeOptionsForCategory(category)
  if (!typeOptions.includes(itemType)) {
    return t("Please select a valid type for this category.")
  }

  const storageLocation = `${form.storageLocation ?? ''}`.trim()
  if (!storageLocation) return t("Please select a storage location.")

  const unit = resolveStockFormUnit(form)
  if (!unit) return t("Please choose or enter a unit.")
  if (`${form.packUnit ?? ''}`.trim() && !normalizeUnitsPerPack(form.unitsPerPack)) {
    return t("Enter how many units are in one pack (more than 0).")
  }

  const unitGate = resolveProductCreateEditInventoryUnit({
    proposedUnit: unit,
    persistedUnit: form?.persistedUnit ?? '',
  })
  if (!unitGate.ok) {
    return unitGate.error
  }

  const minimumQuantity = Number(form.minimumQuantity)
  if (!Number.isFinite(minimumQuantity) || minimumQuantity < 0) {
    return t("Minimum alert must be zero or greater.")
  }

  const targetQuantityRaw = `${form.targetQuantity ?? ''}`.trim()
  if (targetQuantityRaw) {
    const targetQuantity = Number(targetQuantityRaw)
    if (!Number.isFinite(targetQuantity) || targetQuantity < 0) {
      return t("Target stock must be zero or greater.")
    }
  }

  const orderQuantityRaw = `${form.orderQuantity ?? ''}`.trim()
  if (orderQuantityRaw) {
    const orderQuantity = Number(orderQuantityRaw)
    if (!Number.isFinite(orderQuantity) || orderQuantity < 0) {
      return t("Suggested order must be zero or greater.")
    }
  }

  const purchasePriceRaw = `${form.purchasePrice ?? ''}`.trim()
  if (purchasePriceRaw) {
    const purchasePrice = Number(purchasePriceRaw)
    if (!Number.isFinite(purchasePrice) || purchasePrice < 0) {
      return t("Purchase price must be zero or greater.")
    }
  }

  return ''
}

export function stockFormToPayload(form) {
  const purchasePriceRaw = `${form.purchasePrice ?? ''}`.trim()
  const orderQuantityRaw = `${form.orderQuantity ?? ''}`.trim()
  const targetQuantityRaw = `${form.targetQuantity ?? ''}`.trim()

  return {
    name: `${form.name ?? ''}`.trim(),
    brand: normalizeProductBrand(form.brand ?? null),
    category: normalizeStockCategory(form.category),
    itemType: `${form.itemType ?? ''}`.trim() || 'Other',
    supplier: `${form.supplier ?? ''}`.trim(),
    storageLocation: `${form.storageLocation ?? ''}`.trim() || 'Main Storage',
    unit: resolveStockFormUnitForSave(form),
    size: normalizeProductSize(form.size ?? null),
    packagingNote: normalizePackagingNote(form.packagingNote ?? null),
    packUnit: normalizePackUnit(form.packUnit),
    unitsPerPack: normalizePackUnit(form.packUnit) ? normalizeUnitsPerPack(form.unitsPerPack) : null,
    barcode: normalizeProductBarcode(form.barcode ?? null),
    minimumQuantity: Number(form.minimumQuantity) || 0,
    targetQuantity: targetQuantityRaw ? Number(targetQuantityRaw) : null,
    orderQuantity: orderQuantityRaw ? Number(orderQuantityRaw) : null,
    costPrice: purchasePriceRaw ? Number(purchasePriceRaw) : 0,
  }
}

export function formatStockCategoryTypeLine(category, itemType) {
  const normalizedCategory = normalizeStockCategory(category)
  const normalizedType = normalizeStockItemType(normalizedCategory, itemType)
  // S-27: "Other" is the unassigned type, so it adds nothing to the line.
  if (!normalizedType || `${normalizedType}`.trim().toLowerCase() === 'other') return normalizedCategory
  return `${normalizedCategory} · ${normalizedType}`
}
