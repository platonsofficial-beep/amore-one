export const STOCK_UI_OLD = 'old'
export const STOCK_UI_NEW = 'new'

/** Anything unreadable, missing or unexpected means the old stock. */
export function resolveStockUiVersion(value) {
  return value === STOCK_UI_NEW ? STOCK_UI_NEW : STOCK_UI_OLD
}

export function isNewStockUi(value) {
  return resolveStockUiVersion(value) === STOCK_UI_NEW
}
