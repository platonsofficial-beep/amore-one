import { STOCK_SECTIONS } from './appNavigation'

/** Phone stock row. The rest stay reachable from More. */
export const STOCK_PHONE_PRIMARY_SECTION_IDS = ['dashboard', 'suppliers', 'storages', 'orders']

/** Without Stock manage, staff only see Take and Counts (Platon, Nov 2026). */
export const STOCK_STAFF_SECTION_IDS = ['take', 'count']
export const STOCK_STAFF_PHONE_PRIMARY_SECTION_IDS = STOCK_STAFF_SECTION_IDS

/** Spreadsheet import is a manager tool. Staff do not see it. */
export const STOCK_MANAGER_ONLY_SECTION_IDS = ['migration']

/**
 * More holds only sections with no primary tab. Orders used to be
 * duplicated here too, so the menu repeated the tab right above it
 * (Platon 2026-12-30) — one home per section. Same day Platon swapped
 * Counts into More and Suppliers out to a primary tab.
 */
const STOCK_PHONE_OVERFLOW_ORDER = ['take', 'count', 'migration']

export function isStockSectionVisible(sectionId, canManage) {
  if (!canManage && !STOCK_STAFF_SECTION_IDS.includes(sectionId)) return false
  return STOCK_SECTIONS.some((section) => section.id === sectionId)
}

export function resolvePermittedStockSection(sectionId, canManage) {
  return isStockSectionVisible(sectionId, canManage) ? sectionId : defaultStockSection(canManage)
}

/** Where Stock opens: managers on Dashboard, everyone else on Take. */
export function defaultStockSection(canManage) {
  return canManage ? 'dashboard' : 'take'
}

/**
 * Stock search is one field shared by every stock tab.
 * A dashboard product search must not hide storages, so the text clears
 * when the tab actually changes and stays put when the same tab is selected again.
 */
export function nextStockSearchTerm(currentSection, nextSection, searchTerm = '') {
  if (`${currentSection ?? ''}` === `${nextSection ?? ''}`) return `${searchTerm ?? ''}`
  return ''
}

/**
 * Managers on iPad/desktop keep every stock section.
 * Staff never see Import.
 * Compact phone layouts keep four primary tabs on one row and park the rest in More.
 */
export function resolveStockSectionNav({ canManage = false, compactPhone = false } = {}) {
  const visible = STOCK_SECTIONS.filter((section) => isStockSectionVisible(section.id, canManage))

  if (!compactPhone) {
    return { primary: visible, overflow: [] }
  }

  const primaryIds = canManage ? STOCK_PHONE_PRIMARY_SECTION_IDS : STOCK_STAFF_PHONE_PRIMARY_SECTION_IDS
  const primary = primaryIds
    .map((id) => visible.find((section) => section.id === id))
    .filter(Boolean)

  const overflow = STOCK_PHONE_OVERFLOW_ORDER
    // Never repeat a primary tab in More (staff keep Counts as a tab,
    // managers reach it here).
    .filter((id) => !primaryIds.includes(id))
    .filter((id) => canManage || id !== 'take')
    .filter((id) => visible.some((section) => section.id === id))
    .map((id) => visible.find((section) => section.id === id))
    .filter(Boolean)

  return { primary, overflow }
}

/**
 * Staff land on Take each time they enter Stock (and on a cold open in Stock).
 * Moving between Stock tabs afterwards is left alone.
 */
export function shouldStaffLandOnTake({ previousView = null, activeView = '', canManage = false, stockSection = '' } = {}) {
  if (canManage) return false
  if (activeView !== 'stock') return false
  if (previousView === 'stock') return false
  return stockSection !== 'take'
}

/**
 * L-06: entering Stock from another module (or a cold open) always starts on the
 * role default: managers on Dashboard, staff on Take. Returns null when no reset is needed.
 * An explicit deep link (Insights "View Suppliers", for example) passes
 * requestedSection and is kept instead of the role default.
 */
export function stockEntrySection({
  previousView = null,
  activeView = '',
  canManage = false,
  stockSection = '',
  requestedSection = '',
} = {}) {
  if (activeView !== 'stock') return null
  if (previousView === 'stock') return null
  const requested = `${requestedSection ?? ''}`.trim()
  if (requested) {
    return stockSection === requested ? null : requested
  }
  const target = defaultStockSection(canManage)
  return stockSection === target ? null : target
}
