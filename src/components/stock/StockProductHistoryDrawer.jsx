import { useEffect, useMemo, useState } from 'react'
import {
  formatStockCategoryTypeLine,
  resolveStockItemType,
  resolveStockStorageLocation,
  resolveStockTargetQuantity,
} from '../../lib/stockCatalog'
import { buildStockProductInformationRows } from '../../lib/stockProductMetadataDisplay'
import { buildProductDisplayNameFromItem } from '../../lib/stockProductIdentity'
import {
  buildStockMonthlyInsights,
  buildStockMovementTimeline,
  formatLastCountedLabel,
  translateLastCountedLabel,
  formatMonthlyMovementStat,
  formatStockMovementHeadline,
  formatStockMovementTypeLabel,
  translateStockMovementNote,
  formatStockProductHistoryTimestamp,
  getStockMovementTone,
  resolveLastCountedRecord,
} from '../../lib/stockProductHistory'
import {
  formatStockInventoryValue,
  formatStockPurchasePrice,
  formatStockQuantity,
  formatInventoryUnitLabel,
  getStockStatusShortLabel,
} from '../../lib/stockUtils'
import { getStockItemLocationBalances } from '../../services/stockLocationBalanceService'
import { getStockMovementsWithAuthors } from '../../services/stockMovementService'
import { t } from '../../i18n/i18n'
import { localizedErrorMessage } from '../../lib/localizedErrorMessage'
import { translateStockCatalogLine, translateStockPlaceName } from '../../lib/stockLabels'

function OverviewRow({ label, value, emphasize = false }) {
  return (
    <div className={`stock-product-history-overview-row${emphasize ? ' is-emphasized' : ''}`}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}

function isStaleCountLabel(label) {
  if (label === 'Never') return true
  const match = /^(\d+) days ago$/.exec(`${label ?? ''}`)
  return Boolean(match) && Number(match[1]) > 14
}

function LocationBalanceRow({ balance, unit }) {
  return (
    <div className="stock-product-history-overview-row stock-location-balance-row">
      <dt>
        <span className="stock-location-balance-name">{translateStockPlaceName(balance.locationName)}</span>
        {balance.storageActive === false ? (
          <span className="stock-location-balance-inactive-label">{t("Inactive")}</span>
        ) : null}
      </dt>
      <dd>{formatStockQuantity(balance.quantity, unit)}</dd>
    </div>
  )
}

function MovementTimelineCard({ movement, unit, timeZone = '' }) {
  const tone = getStockMovementTone(movement.type)

  return (
    <article className={`stock-product-history-movement tone-${tone}`}>
      <header className="stock-product-history-movement-header">
        <div className="stock-product-history-movement-title-wrap">
          <span className={`stock-product-history-movement-dot tone-${tone}`} aria-hidden="true" />
          <strong className="stock-product-history-movement-type">
            {formatStockMovementTypeLabel(movement.type, movement.note)}
          </strong>
        </div>
        <span className="stock-product-history-movement-headline">
          {formatStockMovementHeadline(movement, unit)}
        </span>
      </header>

      <dl className="stock-product-history-movement-levels">
        <div className="stock-product-history-movement-level">
          <dt>{t("Before")}</dt>
          <dd>{formatStockQuantity(movement.quantityBefore, unit)}</dd>
        </div>
        <div className="stock-product-history-movement-level">
          <dt>{t("After")}</dt>
          <dd>{formatStockQuantity(movement.quantityAfter, unit)}</dd>
        </div>
      </dl>

      <div className="stock-product-history-movement-meta">
        <p className="stock-product-history-movement-by">
          {t("By:")} <span>{movement.createdByName || 'System'}</span>
        </p>
        <p className="stock-product-history-movement-when">
          {formatStockProductHistoryTimestamp(movement.createdAt, timeZone)}
        </p>
      </div>

      {movement.note ? (
        <div className="stock-product-history-movement-reason">
          <span className="stock-product-history-movement-reason-label">{t("Reason:")}</span>
          <p className="stock-product-history-movement-reason-text">{translateStockMovementNote(movement.note)}</p>
        </div>
      ) : null}
    </article>
  )
}

export function StockProductHistoryDrawer({
  item,
  workspaceId,
  onClose,
  canManage = false,
  showCost = true,
  onReceive,
  onStockCount,
  onEdit,
  timeZone = '',
}) {
  const [movements, setMovements] = useState([])
  const [locationBalances, setLocationBalances] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let isMounted = true

    const loadHistory = async () => {
      setIsLoading(true)
      setError('')

      try {
        const [records, balances] = await Promise.all([
          getStockMovementsWithAuthors(workspaceId, {
            itemId: item.id,
            limit: 200,
          }),
          getStockItemLocationBalances(workspaceId, item.id),
        ])
        if (isMounted) {
          setMovements(records)
          setLocationBalances(Array.isArray(balances) ? balances : [])
        }
      } catch (loadError) {
        if (isMounted) {
          setError(localizedErrorMessage(loadError, t("Unable to load product history right now.")))
        }
      } finally {
        if (isMounted) {
          setIsLoading(false)
        }
      }
    }

    loadHistory()

    return () => {
      isMounted = false
    }
  }, [item.id, item.currentQuantity, item.updatedAt, workspaceId])

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose])

  const itemType = resolveStockItemType(item)
  const location = resolveStockStorageLocation(item)
  const targetQuantity = resolveStockTargetQuantity(item)
  const supplierLabel = `${item.supplier ?? ''}`.trim() || '—'
  const costPrice = Number(item.costPrice ?? item.cost_price)
  const hasCost = Number.isFinite(costPrice) && costPrice > 0
  const inventoryValue = (Number(item.currentQuantity) || 0) * (hasCost ? costPrice : 0)

  const timeline = useMemo(() => {
    return buildStockMovementTimeline(movements, item.currentQuantity)
  }, [movements, item.currentQuantity])

  const monthlyInsights = useMemo(() => {
    return buildStockMonthlyInsights(movements)
  }, [movements])

  const rawLastCountedLabel = formatLastCountedLabel(resolveLastCountedRecord(
    movements,
    item.lastCount,
    { locationKey: location },
  ))
  const lastCountedLabel = translateLastCountedLabel(rawLastCountedLabel)
  const productInformationRows = buildStockProductInformationRows(item, {
    supplierLabel,
    storageLabel: location,
    unitLabel: item.unit,
  })

  return (
    <div className="stock-product-history-backdrop" onClick={onClose}>
      <aside
        className="stock-product-history-drawer"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="stock-product-history-title"
      >
        <header className="stock-product-history-header">
          <div className="stock-product-history-header-copy">
            <div className="stock-product-history-title-row">
              <h2 id="stock-product-history-title" className="stock-product-history-title">
                {buildProductDisplayNameFromItem(item)}
              </h2>
              <span className={`stock-item-status-badge tone-${item.status}`}>
                {getStockStatusShortLabel(item.status)}
              </span>
            </div>
            <p className="stock-product-history-subtitle">
              {translateStockCatalogLine(formatStockCategoryTypeLine(item.category, itemType))}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn stock-product-history-close"
            onClick={onClose}
            aria-label={t("Close product history")}
          >
            ✕
          </button>
        </header>

        <div className="stock-product-history-scroll">
          {isLoading ? <div className="staff-status-banner">{t("Loading product history…")}</div> : null}
          {error ? <div className="staff-status-banner">{error}</div> : null}

          {!isLoading && !error ? (
            <>
              {productInformationRows.length > 0 ? (
                <section className="stock-product-history-section" aria-label={t("Product information")}>
                  <h3 className="stock-product-history-section-title">{t("Product information")}</h3>
                  <dl className="stock-product-history-overview">
                    {productInformationRows.map((row) => (
                      <OverviewRow key={row.key} label={row.label} value={row.value} />
                    ))}
                  </dl>
                </section>
              ) : null}

              <section className="stock-product-history-section" aria-label={t("Product overview")}>
                <h3 className="stock-product-history-section-title">{t("Product overview")}</h3>
                <dl className="stock-product-history-overview">
                  <OverviewRow
                    label={t("Current stock")}
                    value={formatStockQuantity(item.currentQuantity, item.unit)}
                  />
                  <OverviewRow
                    label={t("Minimum")}
                    value={formatStockQuantity(item.minimumQuantity, item.unit)}
                  />
                  <OverviewRow
                    label={t("Target")}
                    value={targetQuantity === null
                      ? t("Not set")
                      : formatStockQuantity(targetQuantity, item.unit)}
                  />
                  {showCost ? (
                    <OverviewRow
                      label={t("Cost")}
                      value={hasCost
                        ? `${formatStockPurchasePrice(costPrice)} / ${formatInventoryUnitLabel(item.unit) || t("unit")}`
                        : '—'}
                    />
                  ) : null}
                  {showCost ? (
                    <OverviewRow
                      label={t("Inventory value")}
                      value={hasCost ? formatStockInventoryValue(inventoryValue) : '—'}
                    />
                  ) : null}
                </dl>
              </section>

              <section
                className="stock-product-history-section"
                aria-label={t("Location balances")}
                data-testid="stock-location-balances"
              >
                <h3 className="stock-product-history-section-title">{t("By location")}</h3>
                {locationBalances.length > 0 ? (
                  <dl className="stock-product-history-overview stock-location-balance-list">
                    {locationBalances.map((balance) => (
                      <LocationBalanceRow
                        key={balance.workspaceStorageId || balance.locationKey}
                        balance={balance}
                        unit={item.unit}
                      />
                    ))}
                    <OverviewRow
                      label={t("Total")}
                      value={formatStockQuantity(item.currentQuantity, item.unit)}
                    />
                  </dl>
                ) : (
                  <p className="stock-location-balance-empty">
                    {t("No location balances above zero.")}
                  </p>
                )}
              </section>

              <section className="stock-product-history-section" aria-label={t("Product insights")}>
                <h3 className="stock-product-history-section-title">{t("This month")}</h3>
                <dl className="stock-product-history-insights">
                  <OverviewRow
                    label={t("Received")}
                    value={formatMonthlyMovementStat('received', monthlyInsights.received, item.unit)}
                  />
                  <OverviewRow
                    label={t("Used")}
                    value={formatMonthlyMovementStat('used', monthlyInsights.used, item.unit)}
                  />
                  <OverviewRow
                    label={t("Adjustments")}
                    value={formatMonthlyMovementStat('adjustments', monthlyInsights.adjustments, item.unit)}
                  />
                  <OverviewRow
                    label={t("Last counted")}
                    value={
                      rawLastCountedLabel !== 'Never' && isStaleCountLabel(rawLastCountedLabel)
                        ? t('Last counted {{when}}', { when: lastCountedLabel })
                        : lastCountedLabel
                    }
                    emphasize={isStaleCountLabel(lastCountedLabel)}
                  />
                </dl>
              </section>

              <section className="stock-product-history-section" aria-label={t("Movement timeline")}>
                <h3 className="stock-product-history-section-title">{t("Movement timeline")}</h3>

                {timeline.length === 0 ? (
                  <div className="stock-product-history-empty panel staff-panel">
                    <h4>{t("No stock history yet.")}</h4>
                    <p>{t("Receive, use or count this item to start tracking.")}</p>
                  </div>
                ) : (
                  <div className="stock-product-history-timeline">
                    {timeline.map((movement) => (
                      <MovementTimelineCard
                        key={movement.id}
                        movement={movement}
                        unit={item.unit}
                        timeZone={timeZone}
                      />
                    ))}
                  </div>
                )}
              </section>
            </>
          ) : null}
        </div>

        {canManage ? (
          <footer className="stock-product-history-footer" aria-label={t("Quick actions")}>
            <button type="button" className={`${item.status === 'out' || item.status === 'low' ? 'primary-btn' : 'ghost-btn'} stock-product-history-action-btn`} onClick={onReceive} aria-label={t("Receive delivery")}>
              {t("Receive")}
            </button>
            <button type="button" className={`${item.status === 'out' || item.status === 'low' ? 'ghost-btn' : 'primary-btn'} stock-product-history-action-btn`} onClick={onStockCount}>
              {t("Count")}
            </button>
            <button type="button" className="ghost-btn stock-product-history-action-btn" onClick={onEdit}>
              {t("Edit")}
            </button>
          </footer>
        ) : null}
      </aside>
    </div>
  )
}
