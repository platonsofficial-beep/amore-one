/**
 * P8.30.5 / P8.30.6 — Choose a product already in this storage.
 * Scoped to products with balances in the current storage.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { buildProductDisplayNameFromItem } from '../../lib/stockProductIdentity'
import { useEscapeToClose } from '../../lib/useEscapeToClose'
import { t } from '../../i18n/i18n'
import { translateStockCatalogLine, translateStockPlaceName } from '../../lib/stockLabels'
import { formatStockCategoryTypeLine } from '../../lib/stockCatalog'
import { formatStockQuantity } from '../../lib/stockUtils'

/**
 * @param {{
 *   storage: object,
 *   products?: object[],
 *   title?: string,
 *   subtitlePrefix?: string,
 *   emptyMessage?: string,
 *   testId?: string,
 *   onClose: () => void,
 *   onSelectProduct: (row: object) => void,
 * }} props
 */
export function StockStorageReceiveProductPicker({
  storage,
  products = [],
  title = t("Receive stock"),
  subtitlePrefix = 'Destination',
  emptyMessage = 'No products with a balance in this storage yet.',
  testId = 'stock-storage-receive-product-picker',
  onClose,
  onSelectProduct,
} = {}) {
  useEscapeToClose(() => onClose?.())

  const storageTitle = translateStockPlaceName(storage?.name || storage?.locationKey || 'Storage')
  const [searchTerm, setSearchTerm] = useState('')
  const list = useMemo(() => {
    const needle = searchTerm.trim().toLowerCase()
    return (Array.isArray(products) ? [...products] : [])
      .filter((row) => {
        if (!needle) return true
        const haystack = `${buildProductDisplayNameFromItem(row)} ${row?.category ?? ''}`.toLowerCase()
        return haystack.includes(needle)
      })
      .sort((a, b) => {
        const cat = `${a?.category ?? ''}`.localeCompare(`${b?.category ?? ''}`)
        if (cat !== 0) return cat
        return buildProductDisplayNameFromItem(a).localeCompare(buildProductDisplayNameFromItem(b))
      })
  }, [products, searchTerm])
  // Scroll hint: a soft fade at the bottom while more products sit below.
  const listRef = useRef(null)
  const [hasMoreBelow, setHasMoreBelow] = useState(false)
  const updateMoreBelow = useCallback(() => {
    const el = listRef.current
    if (!el) return
    setHasMoreBelow(el.scrollHeight - el.scrollTop - el.clientHeight > 4)
  }, [])
  useEffect(() => {
    updateMoreBelow()
    if (typeof window === 'undefined') return undefined
    window.addEventListener('resize', updateMoreBelow)
    return () => window.removeEventListener('resize', updateMoreBelow)
  }, [updateMoreBelow, list.length])

  return (
    <div
      className="employee-modal-backdrop task-modal-backdrop"
      onClick={onClose}
      data-testid={testId}
    >
      <div
        className="employee-modal stock-dashboard-modal task-form-modal is-responsive-sheet"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="drawer-header">
          <div>
            <h3>{title}</h3>
            <p className="stock-modal-subtitle">
              {t(subtitlePrefix)}: {storageTitle}
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t("Close")}>✕</button>
        </div>

        <div className="stock-storage-receive-picker-body">
          <p className="stock-storage-receive-picker-copy">
            {t("Choose a product for this storage.")}
          </p>
          <label className="stock-storage-receive-picker-search">
            <span className="sr-only">{t("Search products")}</span>
            <input
              type="search"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder={t("Search products")}
              aria-label={t("Search products")}
            />
          </label>
          {list.length === 0 ? (
            <div className="staff-status-banner" role="status">
              {searchTerm.trim() ? t("No products match your search.") : t(emptyMessage)}
            </div>
          ) : (
            <div
              ref={listRef}
              className={`stock-storage-receive-picker-list${hasMoreBelow ? ' has-more-below' : ''}`}
              role="list"
              onScroll={updateMoreBelow}
            >
              {list.map((row) => {
                const displayTitle = buildProductDisplayNameFromItem(row)
                return (
                  <button
                    key={row.stockItemId}
                    type="button"
                    role="listitem"
                    className="stock-storage-receive-picker-item"
                    data-stock-item-id={row.stockItemId}
                    onClick={() => onSelectProduct(row)}
                  >
                    <span className="stock-storage-receive-picker-name">{displayTitle}</span>
                    <span className="stock-storage-receive-picker-meta">
                      {translateStockCatalogLine(formatStockCategoryTypeLine(row.category, row.item?.itemType))}
                      {' · '}
                      {t('Available: {{quantity}}', { quantity: formatStockQuantity(row.quantity ?? 0, row.unit || row.item?.unit) })}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <div className="modal-actions">
          <button type="button" className="ghost-btn" onClick={onClose}>{t("Cancel")}</button>
        </div>
      </div>
    </div>
  )
}
