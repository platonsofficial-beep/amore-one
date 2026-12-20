/**
 * Take stock from supply storages into a department shelf.
 * Each line uses transfer_stock_between_locations. No cost is shown.
 * The Suggested tab is a par gap from the last recorded shelf quantity.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { useEscapeToClose } from '../../lib/useEscapeToClose'
import { formatStockQuantity } from '../../lib/stockUtils'
import {
  AD_HOC_TRANSFER_NOTE,
  NEEDS_SUPPLIER_ORDER_LABEL,
  NOT_IN_SUPPLY_SHORT_LABEL,
  SET_UP_SUPPLY_LABEL,
  NO_SUPPLY_STORAGE_HINT,
  REFILL_AT_PAR_LABEL,
  REFILL_TRANSFER_NOTE,
  SUGGESTED_BASIS_LABEL,
  SUGGESTED_TAB_LABEL,
  SUPPLY_FLAG_UNAVAILABLE_MESSAGE,
  TAKE_FROM_SUPPLY_LABEL,
  TAKE_LIST_LABEL,
  TAKE_SELECTED_LABEL,
  TAKE_SUBMIT_LABEL,
  applyRefillResults,
  applyTakeResults,
  buildRefillLines,
  buildTakeRows,
  createSingleFlight,
  formatRemainingLabel,
  formatSourceStockLabel,
  keepFailedRefillLines,
  keepFailedTakeRows,
  searchTakeRows,
  setTakeQuantity,
  stepTakeQuantity,
  takeRowsToTransfer,
  withRefillQuantity,
  withRefillSource,
  withTakeSource,
} from '../../lib/stockSupplyRefill'
import { getWorkspaceStorageProducts } from '../../services/stockStorageCenterService'

function compactSourceLabel(source) {
  const label = formatSourceStockLabel(source)
  const separator = label.lastIndexOf(': ')
  if (separator < 0) return label
  const name = label.slice(0, separator)
  const compactName = name
    .replace(/ Storage$/i, '')
    .replace(/ αποθήκη$/i, '')
    .replace(/^Κύρια$/i, 'Κύρια')
  return `${compactName}${label.slice(separator)}`
}
import { loadSupplyRefillCatalog, takeRefillLines } from '../../services/stockSupplyRefillService'
import { transferStockBetweenLocations } from '../../services/stockMutationService'
import { t } from '../../i18n/i18n'
import { localizedErrorMessage } from '../../lib/localizedErrorMessage'
import { translateStockPlaceName } from '../../lib/stockLabels'
import { formatInventoryUnitLabel } from '../../lib/inventoryUnitDisplay'

function qtyLabel(value, unit) {
  return formatStockQuantity(value, unit)
}

/**
 * @param {{
 *   workspaceId?: string,
 *   destinationStorage: object,
 *   products?: object[],
 *   onClose?: () => void,
 *   onSetUpSupply?: () => void,
 *   onCompleted?: () => void|Promise<void>,
 *   loadCatalog?: typeof loadSupplyRefillCatalog,
 *   loadProducts?: typeof getWorkspaceStorageProducts,
 *   transfer?: typeof transferStockBetweenLocations,
 * }} props
 */
/**
 * "Needs supply" message. Managers get a calm link to Storages to mark a
 * supply storage; everyone else sees plain text (no dead links).
 */
function SupplySetupMessage({ testId, plainText, className, onSetUpSupply }) {
  if (!onSetUpSupply) {
    return <p className={className} data-testid={testId}>{t(plainText)}</p>
  }
  return (
    <button
      type="button"
      className={`${className} stock-supply-setup-link`}
      data-testid={testId}
      data-supply-setup-link="true"
      onClick={() => onSetUpSupply()}
    >
      <span>{t(NOT_IN_SUPPLY_SHORT_LABEL)}</span>{' '}
      <span className="stock-supply-setup-link-cta">{t(SET_UP_SUPPLY_LABEL)} <span aria-hidden="true">›</span></span>
    </button>
  )
}

export function StockSupplyRefillSheet({
  workspaceId = '',
  destinationStorage,
  products = [],
  onClose,
  onSetUpSupply,
  onCompleted,
  loadCatalog = loadSupplyRefillCatalog,
  loadProducts = getWorkspaceStorageProducts,
  transfer = transferStockBetweenLocations,
} = {}) {
  const destinationId = `${destinationStorage?.id ?? ''}`.trim()
  const destinationName = translateStockPlaceName(destinationStorage?.name || destinationStorage?.locationKey) || t('This storage')
  const [status, setStatus] = useState(/** @type {'loading'|'ready'|'error'} */ ('loading'))
  const [loadError, setLoadError] = useState('')
  const [catalog, setCatalog] = useState(null)
  const [shelfProducts, setShelfProducts] = useState(/** @type {object[]} */ (products))
  const [takeRows, setTakeRows] = useState(/** @type {object[]} */ ([]))
  const [lines, setLines] = useState(/** @type {object[]} */ ([]))
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState(/** @type {'take'|'suggested'} */ ('take'))
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const productsRef = useRef(products)
  const flightRef = useRef(createSingleFlight())
  productsRef.current = products

  useEffect(() => {
    let cancelled = false
    setStatus('loading')
    setLoadError('')
    ;(async () => {
      try {
        const [loadedProducts, next] = await Promise.all([
          loadProducts(workspaceId, destinationId),
          loadCatalog(workspaceId),
        ])
        if (cancelled) return
        const productRows = Array.isArray(loadedProducts?.products)
          ? loadedProducts.products
          : productsRef.current
        setCatalog(next)
        setShelfProducts(productRows)
        setTakeRows(buildTakeRows({
          shelfProducts: productRows,
          supplyStorages: next.storages,
          supplyBalances: next.balances,
          itemsById: next.itemsById,
          destinationStorageId: destinationId,
        }))
        setLines(buildRefillLines({
          products: productRows,
          supplyStorages: next.storages,
          supplyBalances: next.balances,
          destinationStorageId: destinationId,
        }))
        setStatus('ready')
      } catch (error) {
        if (cancelled) return
        setStatus('error')
        setLoadError(localizedErrorMessage(error, t("Unable to load supply stock right now.")))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [workspaceId, destinationId, loadCatalog, loadProducts])

  const supplyCount = useMemo(() => (
    (catalog?.storages ?? []).filter((storage) => (
      `${storage?.id ?? ''}` !== destinationId
      && (storage?.isSupply === true || storage?.is_supply === true)
      && storage?.active !== false
    )).length
  ), [catalog, destinationId])

  const visibleRows = useMemo(
    () => searchTakeRows(takeRows, query),
    [takeRows, query],
  )
  const queued = takeRows.filter((row) => Number(row.quantity) > 0 && row.sourceStorageId)
  const selectedCount = lines.filter((line) => line.selected && line.transferable && line.quantity > 0).length
  const noSupply = catalog?.supplyReady === true && supplyCount === 0
  const supplyUnavailable = catalog?.supplyReady === false

  const refreshAfterMove = async (takeSnapshot, refillSnapshot, results) => {
    const moved = results.filter((result) => result.ok).length
    const failed = results.length - moved
    try {
      const [freshProducts, freshCatalog] = await Promise.all([
        loadProducts(workspaceId, destinationId),
        loadCatalog(workspaceId),
      ])
      const productRows = Array.isArray(freshProducts?.products) ? freshProducts.products : []
      const freshTake = buildTakeRows({
        shelfProducts: productRows,
        supplyStorages: freshCatalog.storages,
        supplyBalances: freshCatalog.balances,
        itemsById: freshCatalog.itemsById,
        destinationStorageId: destinationId,
      })
      const freshLines = buildRefillLines({
        products: productRows,
        supplyStorages: freshCatalog.storages,
        supplyBalances: freshCatalog.balances,
        destinationStorageId: destinationId,
      })
      setCatalog(freshCatalog)
      setShelfProducts(productRows)
      setTakeRows(keepFailedTakeRows(freshTake, takeSnapshot, results))
      setLines(keepFailedRefillLines(freshLines, refillSnapshot, results))
    } catch (refreshError) {
      setTakeRows(applyTakeResults(takeSnapshot, results))
      setLines(applyRefillResults(refillSnapshot, results))
      setNotice(t('{{moved}} moved. {{failed}} still here. {{detail}}', { moved, failed, detail: localizedErrorMessage(refreshError, t('Refresh failed.')) }))
      if (moved > 0) await onCompleted?.()
      return
    }
    if (failed > 0) {
      setNotice(t('{{moved}} moved. {{failed}} still need attention.', { moved, failed }))
    } else if (moved > 0) {
      setNotice(t('{{count}} item moved from supply.', { count: moved }))
    }
    if (moved > 0) await onCompleted?.()
  }

  const runTake = (queuedLines, note, takeSnapshot, refillSnapshot) => {
    if (busy || queuedLines.length === 0) return
    setNotice('')
    setBusy(true)
    flightRef.current(async () => {
      try {
        const results = await takeRefillLines({
          workspaceId,
          destinationStorageId: destinationId,
          lines: queuedLines,
          note,
          transfer,
        })
        await refreshAfterMove(takeSnapshot, refillSnapshot, results)
      } finally {
        setBusy(false)
      }
    }).catch((error) => {
      setNotice(localizedErrorMessage(error, t("Unable to take from supply right now.")))
      setBusy(false)
    })
  }

  const handleTakeList = () => {
    const snapshot = takeRows
    runTake(
      takeRowsToTransfer(snapshot, shelfProducts),
      AD_HOC_TRANSFER_NOTE,
      snapshot,
      lines,
    )
  }

  const handleTakeSelected = () => {
    runTake(
      lines.filter((line) => line.selected && line.transferable && line.quantity > 0),
      REFILL_TRANSFER_NOTE,
      takeRows,
      lines,
    )
  }

  useEscapeToClose(() => {
    if (!busy) onClose?.()
  })

  const patchTakeRow = (stockItemId, updater) => {
    setTakeRows((current) => current.map((entry) => (
      entry.stockItemId === stockItemId ? updater(entry) : entry
    )))
  }

  return (
    <div
      className="employee-modal-backdrop task-modal-backdrop"
      onClick={() => {
        if (!busy) onClose?.()
      }}
    >
      <div
        className="employee-modal stock-dashboard-modal task-form-modal is-responsive-sheet stock-supply-refill-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="supply-refill-title"
        aria-busy={busy}
        data-testid="supply-refill-sheet"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="drawer-header">
          <div>
            <h3 id="supply-refill-title">
              <span className="stock-supply-refill-title-full">{t(TAKE_FROM_SUPPLY_LABEL)}</span>
              <span className="stock-supply-refill-title-short">{t("Take from supply")}</span>
            </h3>
            <p className="stock-modal-subtitle">
              {t('Into {{place}}', { place: destinationName })}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={() => onClose?.()}
            disabled={busy}
            aria-label={t("Close")}
          >
            ✕
          </button>
        </div>

        {status === 'loading' ? (
          <p className="stock-supply-refill-status" role="status">{t("Loading supply stock…")}</p>
        ) : null}
        {status === 'error' ? (
          <p className="stock-supply-refill-status is-error" role="alert">{loadError}</p>
        ) : null}

        {status === 'ready' && supplyUnavailable ? (
          <p className="stock-supply-refill-hint" role="status">{t(SUPPLY_FLAG_UNAVAILABLE_MESSAGE)}</p>
        ) : null}
        {status === 'ready' && noSupply ? (
          <div role="status">
            <SupplySetupMessage
              testId="supply-refill-empty-hint"
              className="stock-supply-refill-hint"
              plainText={NO_SUPPLY_STORAGE_HINT}
              onSetUpSupply={onSetUpSupply}
            />
          </div>
        ) : null}

        {status === 'ready' && !supplyUnavailable && !noSupply ? (
          <>
            <div className="stock-supply-refill-tabs" role="tablist" aria-label={t("Take from supply")}>
              <button
                type="button"
                role="tab"
                id="supply-take-tab"
                aria-selected={tab === 'take'}
                aria-controls="supply-take-panel"
                data-testid="supply-take-tab"
                onClick={() => setTab('take')}
              >
                {TAKE_SUBMIT_LABEL}
              </button>
              <button
                type="button"
                role="tab"
                id="supply-suggested-tab"
                aria-selected={tab === 'suggested'}
                aria-controls="supply-suggested-panel"
                data-testid="supply-suggested-tab"
                onClick={() => setTab('suggested')}
              >
                {t(SUGGESTED_TAB_LABEL)}
              </button>
            </div>

            {tab === 'take' ? (
              <div role="tabpanel" id="supply-take-panel" aria-labelledby="supply-take-tab">
                <input
                  type="search"
                  className="stock-take-search"
                  data-testid="supply-take-search"
                  placeholder={t("Search products")}
                  aria-label={t("Search products")}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
                {visibleRows.length === 0 ? (
                  <p className="stock-supply-refill-hint" role="status">
                    {takeRows.length === 0 ? t("Nothing to take from supply yet.") : t("No matching products.")}
                  </p>
                ) : (
                  <ul className="stock-take-list">
                    {visibleRows.map((row) => (
                      <li
                        key={row.stockItemId}
                        className={`stock-take-row${Number(row.quantity) > 0 ? ' is-active' : ''}`}
                        data-testid="supply-take-row"
                        data-stock-item-id={row.stockItemId}
                        data-on-shelf={row.onShelf ? 'true' : 'false'}
                      >
                        <div className="stock-take-identity">
                          <strong>{row.name}</strong>
                          {row.unit ? <span>{formatInventoryUnitLabel(row.unit)}</span> : null}
                        </div>
                        {row.sources.length === 0 ? (
                          <SupplySetupMessage
                            testId="supply-take-needs-order"
                            className="stock-supply-refill-order"
                            plainText={NEEDS_SUPPLIER_ORDER_LABEL}
                            onSetUpSupply={onSetUpSupply}
                          />
                        ) : (
                          <div className="stock-take-sources">
                            {row.sources.map((source) => (
                              <button
                                key={source.storageId}
                                type="button"
                                className="stock-take-source"
                                data-testid="supply-take-source"
                                data-storage-id={source.storageId}
                                aria-pressed={row.sourceStorageId === source.storageId}
                                aria-label={t('{{name}} from {{place}}', { name: row.name, place: translateStockPlaceName(source.storageName) })}
                                data-compact-label={compactSourceLabel(source)}
                                disabled={busy}
                                onClick={() => {
                                  patchTakeRow(row.stockItemId, (entry) => withTakeSource(entry, source.storageId))
                                }}
                              >
                                {formatSourceStockLabel(source)}
                              </button>
                            ))}
                          </div>
                        )}
                        <div className="stock-take-stepper">
                          <button
                            type="button"
                            data-testid="supply-take-minus"
                            aria-label={t('Decrease {{name}}', { name: row.name })}
                            disabled={busy || row.sources.length === 0}
                            onClick={() => {
                              patchTakeRow(row.stockItemId, (entry) => stepTakeQuantity(entry, -1))
                            }}
                          >
                            −
                          </button>
                          <input
                            inputMode="decimal"
                            data-testid="supply-take-qty"
                            aria-label={t('Quantity for {{name}}', { name: row.name })}
                            value={row.quantityInput ?? ''}
                            disabled={busy || row.sources.length === 0}
                            onChange={(event) => {
                              const nextValue = event.target.value
                              patchTakeRow(row.stockItemId, (entry) => setTakeQuantity(entry, nextValue))
                            }}
                          />
                          <button
                            type="button"
                            data-testid="supply-take-plus"
                            aria-label={t('Increase {{name}}', { name: row.name })}
                            disabled={busy || row.sources.length === 0}
                            onClick={() => {
                              patchTakeRow(row.stockItemId, (entry) => stepTakeQuantity(entry, 1))
                            }}
                          >
                            +
                          </button>
                        </div>
                        {Number(row.quantity) > 0 ? (
                          <p className="stock-take-remaining" data-testid="supply-take-remaining">
                            {formatRemainingLabel(row.sourceAvailable, row.quantity)}
                          </p>
                        ) : null}
                        {row.warning ? (
                          <p className="stock-take-warning" role="status" data-testid="supply-take-warning">
                            {t(row.warning)}
                          </p>
                        ) : null}
                        {row.error ? (
                          <p className="stock-supply-refill-line-error" role="alert" data-testid="supply-take-error">
                            {t(row.error)}
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}

                <section className="stock-take-summary" aria-label={t(TAKE_LIST_LABEL)} data-testid="supply-take-list">
                  <h4>{t(TAKE_LIST_LABEL)}</h4>
                  {queued.length === 0 ? (
                    <p>{t("Add a quantity on one or more products, then take them together.")}</p>
                  ) : (
                    <ul>
                      {queued.map((row) => (
                        <li key={row.stockItemId} data-testid="supply-take-list-item">
                          {row.name}
                          {' · '}
                          {row.quantity}
                          {row.unit ? ` ${formatInventoryUnitLabel(row.unit)}` : ''}
                          {' · '}
                          {translateStockPlaceName(row.sourceStorageName)}
                          {' · '}
                          {formatRemainingLabel(row.sourceAvailable, row.quantity)}
                        </li>
                      ))}
                    </ul>
                  )}
                  <button
                    type="button"
                    className="primary-btn stock-take-submit"
                    data-testid="supply-take-submit"
                    disabled={busy || queued.length === 0}
                    onClick={handleTakeList}
                  >
                    {busy ? t('Moving…') : `${t(TAKE_SUBMIT_LABEL)}${queued.length > 0 ? ` (${queued.length})` : ''}`}
                  </button>
                </section>
              </div>
            ) : (
              <div role="tabpanel" id="supply-suggested-panel" aria-labelledby="supply-suggested-tab">
                <p className="stock-supply-refill-hint" data-testid="supply-suggested-basis">
                  {t(SUGGESTED_BASIS_LABEL)}
                </p>
                {lines.length === 0 ? (
                  <p className="stock-supply-refill-hint" role="status">{t(REFILL_AT_PAR_LABEL)}</p>
                ) : (
                  <ul className="stock-supply-refill-list">
                    {lines.map((line) => (
                      <li
                        key={line.stockItemId}
                        className={`stock-supply-refill-line${line.needsSupplierOrder ? ' needs-order' : ''}`}
                        data-testid="supply-refill-line"
                        data-stock-item-id={line.stockItemId}
                      >
                        <label className="stock-supply-refill-check">
                          <input
                            type="checkbox"
                            checked={line.selected === true}
                            disabled={busy || !line.transferable}
                            aria-label={t('Select {{name}}', { name: line.name })}
                            onChange={(event) => {
                              const selected = event.target.checked && line.quantity > 0
                              setLines((current) => current.map((entry) => (
                                entry.stockItemId === line.stockItemId ? { ...entry, selected } : entry
                              )))
                            }}
                          />
                        </label>
                        <div className="stock-supply-refill-identity">
                          <strong>{line.name}</strong>
                          <span>
                            {t('Last recorded {{amount}}', { amount: qtyLabel(line.onHand, line.unit) })}
                            {' · '}
                            {t('Par {{amount}}', { amount: qtyLabel(line.parQuantity, line.unit) })}
                            {' · '}
                            {t('Suggested {{amount}}', { amount: qtyLabel(line.suggestedQuantity, line.unit) })}
                          </span>
                        </div>
                        {line.needsSupplierOrder ? (
                          <SupplySetupMessage
                            testId="supply-refill-needs-order"
                            className="stock-supply-refill-order"
                            plainText={NEEDS_SUPPLIER_ORDER_LABEL}
                            onSetUpSupply={onSetUpSupply}
                          />
                        ) : (
                          <div className="stock-supply-refill-source">
                            {line.sources.length > 1 ? (
                              <label>
                                <span>{t("Source")}</span>
                                <select
                                  value={line.sourceStorageId}
                                  disabled={busy}
                                  aria-label={t('Source for {{name}}', { name: line.name })}
                                  onChange={(event) => {
                                    const sourceId = event.target.value
                                    setLines((current) => current.map((entry) => (
                                      entry.stockItemId === line.stockItemId
                                        ? withRefillSource(entry, sourceId)
                                        : entry
                                    )))
                                  }}
                                >
                                  {line.sources.map((source) => (
                                    <option key={source.storageId} value={source.storageId}>
                                      {formatSourceStockLabel(source)}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            ) : (
                              <p>
                                <span>{t("Source")}</span>
                                <strong>{formatSourceStockLabel({
                                  storageName: line.sourceStorageName,
                                  quantity: line.sourceAvailable,
                                })}</strong>
                              </p>
                            )}
                            <p data-testid="supply-refill-available">
                              {t('Available {{amount}}', { amount: qtyLabel(line.sourceAvailable, line.unit) })}
                            </p>
                            <label>
                              <span>{line.unit ? t('Qty ({{unit}})', { unit: formatInventoryUnitLabel(line.unit) }) : t('Qty')}</span>
                              <input
                                inputMode="decimal"
                                aria-label={t('Quantity for {{name}}', { name: line.name })}
                                value={line.quantityInput ?? ''}
                                disabled={busy}
                                onChange={(event) => {
                                  const next = withRefillQuantity(line, event.target.value)
                                  setLines((current) => current.map((entry) => (
                                    entry.stockItemId === line.stockItemId
                                      ? { ...next.line, error: next.error || next.line.error }
                                      : entry
                                  )))
                                }}
                              />
                            </label>
                          </div>
                        )}
                        {line.error ? (
                          <p className="stock-supply-refill-line-error" role="alert" data-testid="supply-refill-line-error">
                            {t(line.error)}
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="stock-supply-refill-actions">
                  <button
                    type="button"
                    className="primary-btn"
                    data-testid="supply-refill-take"
                    disabled={busy || selectedCount === 0}
                    onClick={handleTakeSelected}
                  >
                    {busy ? t('Moving…') : `${t(TAKE_SELECTED_LABEL)}${selectedCount > 0 ? ` (${selectedCount})` : ''}`}
                  </button>
                </div>
              </div>
            )}
          </>
        ) : null}

        {notice ? (
          <p className="stock-supply-refill-notice" role="status" data-testid="supply-refill-notice">{notice}</p>
        ) : null}
      </div>
    </div>
  )
}
