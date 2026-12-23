export function parseStockQuantity(raw) {
  const text = `${raw ?? ''}`.trim().replace(',', '.')
  if (!/^\d+(\.\d{1,3})?$/.test(text)) return null
  const value = Math.round(Number(text) * 1000) / 1000
  return Number.isFinite(value) && value > 0 ? value : null
}

export function fillEquation({ target, taken } = {}) {
  const t = Number(target); const q = parseStockQuantity(taken)
  if (!Number.isFinite(t) || q == null || q > t) return null
  return { target: t, taken: q, had: Math.round((t - q) * 1000) / 1000, after: t }
}

export function orderProposalLine({ target, recorded, incoming = 0 } = {}) {
  const missing = Math.max(0, Number(target || 0) - Number(recorded || 0) - Number(incoming || 0))
  return { missing, proposedQuantity: missing, orderedQuantity: missing }
}

export function withManualOrderQuantity(line, quantity) {
  const orderedQuantity = parseStockQuantity(quantity)
  if (orderedQuantity == null) return line
  return { ...line, orderedQuantity }
}

export function firstLowBackStorageId(low = [], back = []) {
  return low[0]?.storage?.id || back[0]?.id || ''
}

export function isOffline(navigatorLike = globalThis.navigator) {
  return navigatorLike?.onLine === false
}

export const OFFLINE_MESSAGE = 'You have no internet — stock movements need a connection. Try again when you are back online.'
