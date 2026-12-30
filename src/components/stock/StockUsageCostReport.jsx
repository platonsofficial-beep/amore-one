import { useEffect, useMemo, useState } from 'react'
import { useEscapeToClose } from '../../lib/useEscapeToClose'
import { buildProductDisplayNameFromItem } from '../../lib/stockProductIdentity'
import {
  asUsageReportList,
  buildStockUsageCostReport,
  listPostedUsageCounts,
} from '../../lib/stockUsageCostReport'
import { formatStockPurchasePrice, formatStockQuantity } from '../../lib/stockUtils'
import { formatTimestampDayAndTime24 } from '../../lib/timeFormatUtils'
import {
  getInventoryCountSessionItems,
  listInventoryCountHomeSessions,
} from '../../services/inventoryCountService'
import { getStockMovementsInPeriod } from '../../services/stockMovementService'
import { t } from '../../i18n/i18n'
import { localizedErrorMessage } from '../../lib/localizedErrorMessage'
import { translateStockCatalogTerm, translateStockPlaceName } from '../../lib/stockLabels'

import { OneSelect } from '../OneSelect'
function countLabel(session, timeZone) {
  const when = formatTimestampDayAndTime24(session.postedAt, t('Posted'), timeZone)
  const kind = session.countTypeLabel || 'Count'
  const parts = [when, t(kind)]
  // Scope so a partial count is never silently compared with a full one:
  // storage(s) covered and how many lines were counted.
  const locations = Array.isArray(session.locations) ? session.locations : []
  if (locations.length === 1) {
    parts.push(translateStockPlaceName(locations[0]))
  } else if (locations.length > 1) {
    parts.push(t('{{count}} storages', { count: locations.length }))
  }
  if (Number.isFinite(session.totalItems) && session.totalItems > 0) {
    parts.push(t('{{count}} item', { count: session.totalItems }))
  }
  return parts.join(' · ')
}

function moneyLabel(value, quantityMissing) {
  if (quantityMissing) return '—'
  if (value == null) return t("No cost")
  return formatStockPurchasePrice(value)
}

function qtyLabel(value, unit) {
  if (value == null || !Number.isFinite(value)) return '—'
  return formatStockQuantity(value, unit)
}

/**
 * Manager-only usage and cost between two posted counts.
 * Read-only. Loaders are injectable for tests.
 */
export function StockUsageCostReport({
  workspaceId = '',
  items = [],
  timeZone = '',
  onClose,
  loadSessions = listInventoryCountHomeSessions,
  loadLines = getInventoryCountSessionItems,
  loadMovements = getStockMovementsInPeriod,
} = {}) {
  const [sessions, setSessions] = useState([])
  const [sessionsError, setSessionsError] = useState('')
  const [sessionsLoading, setSessionsLoading] = useState(true)
  const [openingId, setOpeningId] = useState('')
  const [closingId, setClosingId] = useState('')
  const [report, setReport] = useState(null)
  const [reportError, setReportError] = useState('')
  const [reportLoading, setReportLoading] = useState(false)
  const namedItems = useMemo(() => asUsageReportList(items).map((item) => ({
    ...item,
    displayName: buildProductDisplayNameFromItem(item),
  })), [items])

  useEscapeToClose(() => onClose?.())

  useEffect(() => {
    let cancelled = false
    setSessionsLoading(true)
    setSessionsError('')
    loadSessions({ workspaceId }).then((rows) => {
      if (cancelled) return
      const posted = listPostedUsageCounts(rows)
      setSessions(posted)
      if (posted.length >= 2) {
        setOpeningId(posted[posted.length - 2].id)
        setClosingId(posted[posted.length - 1].id)
      }
      setSessionsLoading(false)
    }).catch((error) => {
      if (cancelled) return
      setSessions([])
      setSessionsError(localizedErrorMessage(error, t("Unable to load posted counts.")))
      setSessionsLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [workspaceId, loadSessions])

  useEffect(() => {
    const opening = sessions.find((session) => session.id === openingId)
    const closing = sessions.find((session) => session.id === closingId)
    if (!opening || !closing) {
      setReport(null)
      setReportError('')
      return undefined
    }
    if (Date.parse(opening.postedAt) >= Date.parse(closing.postedAt)) {
      setReport(null)
      setReportError(t('Closing count must be after the opening count.'))
      return undefined
    }

    let cancelled = false
    setReportLoading(true)
    setReportError('')
    Promise.all([
      loadLines({ workspaceId, sessionId: opening.id }),
      loadLines({ workspaceId, sessionId: closing.id }),
      loadMovements(workspaceId, { after: opening.postedAt, before: closing.postedAt }),
    ]).then(([openingLines, closingLines, movementResult]) => {
      if (cancelled) return
      setReport(buildStockUsageCostReport({
        openingLines: asUsageReportList(openingLines),
        closingLines: asUsageReportList(closingLines),
        movements: asUsageReportList(movementResult?.movements),
        items: namedItems,
        movementHistoryTruncated: movementResult?.truncated === true,
      }))
      setReportLoading(false)
    }).catch((error) => {
      if (cancelled) return
      setReport(null)
      setReportError(localizedErrorMessage(error, t("Unable to build this usage report.")))
      setReportLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [workspaceId, sessions, openingId, closingId, namedItems, loadLines, loadMovements])

  const summary = report?.summary

  return (
    <div
      className="employee-modal-backdrop task-modal-backdrop"
      data-testid="stock-usage-cost-report"
    >
      <div
        className="employee-modal stock-dashboard-modal task-form-modal is-responsive-sheet stock-usage-report"
        role="dialog"
        aria-modal="true"
        aria-labelledby="stock-usage-report-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="drawer-header">
          <div>
            <h3 id="stock-usage-report-title">{t("Usage report")}</h3>
            <p className="stock-modal-subtitle">
              {t('Opening')} + {t('Received')} − {t('Waste')} − {t('Logged use')} ± {t('Transfers')} ± {t('Adjustments')} − {t('Closing')} = {t('Used')}
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t("Close")}>✕</button>
        </div>

        {sessionsLoading ? <p className="stock-usage-report-status">{t("Loading posted counts…")}</p> : null}
        {sessionsError ? <p className="stock-usage-report-status is-error" role="alert">{sessionsError}</p> : null}
        {!sessionsLoading && !sessionsError && sessions.length < 2 ? (
          <p className="stock-usage-report-status">{t("Post two inventory counts to compare a period.")}</p>
        ) : null}

        {sessions.length >= 2 ? (
          <div className="stock-usage-report-controls">
            <label>
              {t("Opening count")}
              <OneSelect
                value={openingId}
                onChange={(event) => setOpeningId(event.target.value)}
                data-testid="stock-usage-opening-count"
              >
                {sessions.map((session) => (
                  <option key={session.id} value={session.id}>{countLabel(session, timeZone)}</option>
                ))}
              </OneSelect>
            </label>
            <label>
              {t("Closing count")}
              <OneSelect
                value={closingId}
                onChange={(event) => setClosingId(event.target.value)}
                data-testid="stock-usage-closing-count"
              >
                {sessions.map((session) => (
                  <option key={session.id} value={session.id}>{countLabel(session, timeZone)}</option>
                ))}
              </OneSelect>
            </label>
          </div>
        ) : null}

        {reportLoading ? <p className="stock-usage-report-status">{t("Building the period…")}</p> : null}
        {reportError ? <p className="stock-usage-report-status is-error" role="alert">{reportError}</p> : null}

        {summary?.lowCoverage ? (
          <p className="staff-status-banner stock-usage-report-warning" role="alert" data-testid="stock-usage-low-coverage">
            ⚠ {t('Warning: only {{comparable}} of {{total}} products are comparable — this result is not reliable. Compare counts that cover the same storages.', {
              comparable: summary.comparableCount,
              total: summary.productCount,
            })}
          </p>
        ) : null}

        {summary ? (
          <div className="stock-usage-report-summary" data-testid="stock-usage-report-summary">
            <span>{t('{{count}} product', { count: summary.productCount })}</span>
            <span>
              {t('Usage cost')} {summary.hasUsageCost ? formatStockPurchasePrice(summary.usageCost) : t("No cost")}
            </span>
            <span>
              {t('Waste cost')} {summary.hasWasteCost ? formatStockPurchasePrice(summary.wasteCost) : t("No cost")}
            </span>
            {summary.missingCountCount > 0 ? (
              <span>{t('{{count}} missing a count', { count: summary.missingCountCount })}</span>
            ) : null}
            {summary.missingCostCount > 0 ? (
              <span>{t('{{count}} with no cost', { count: summary.missingCostCount })}</span>
            ) : null}
            {summary.movementHistoryTruncated ? (
              <span>{t("Movement history was cut off. Used is hidden.")}</span>
            ) : null}
          </div>
        ) : null}

        <div className="stock-usage-report-list">
          {(report?.categories ?? []).map((category) => (
            <section key={category.category} className="stock-usage-report-category">
              <header>
                <h4>{translateStockCatalogTerm(category.category)}</h4>
                <p>
                  {category.hasUsageCost ? `${t('Usage')} ${formatStockPurchasePrice(category.usageCost)}` : t("No usage cost")}
                  {' · '}
                  {category.hasWasteCost ? `${t('Waste')} ${formatStockPurchasePrice(category.wasteCost)}` : t("No waste cost")}
                  {category.missingCostCount > 0 ? ` · ${t('{{count}} with no cost', { count: category.missingCostCount })}` : ''}
                  {category.missingCountCount > 0 ? ` · ${t('{{count}} missing a count', { count: category.missingCountCount })}` : ''}
                </p>
              </header>
              {report.products.filter((product) => product.category === category.category).map((product) => (
                <article key={product.itemId} className="stock-usage-report-card" data-stock-item-id={product.itemId}>
                  <strong>{product.name}</strong>
                  {product.gap ? <p className="stock-usage-report-gap">{t(product.gap)}</p> : null}
                  <dl>
                    <div><dt>{t("Opening")}</dt><dd>{qtyLabel(product.opening, product.unit)}</dd></div>
                    <div><dt>{t("Received")}</dt><dd>{qtyLabel(product.received, product.unit)}</dd></div>
                    <div><dt>{t("Waste")}</dt><dd>{qtyLabel(product.waste, product.unit)}</dd></div>
                    <div><dt>{t("Logged use")}</dt><dd>{qtyLabel(product.loggedUse, product.unit)}</dd></div>
                    <div><dt>{t("Transfers")}</dt><dd>{qtyLabel(product.transfer, product.unit)}</dd></div>
                    <div><dt>{t("Adjustments")}</dt><dd>{qtyLabel(product.adjustment, product.unit)}</dd></div>
                    <div><dt>{t("Closing")}</dt><dd>{qtyLabel(product.closing, product.unit)}</dd></div>
                    <div><dt>{t("Used")}</dt><dd>{product.used == null ? '—' : qtyLabel(product.used, product.unit)}</dd></div>
                    <div><dt>{t("Usage cost")}</dt><dd>{moneyLabel(product.usageCost, product.used == null)}</dd></div>
                    <div><dt>{t("Waste cost")}</dt><dd>{moneyLabel(product.wasteCost, false)}</dd></div>
                  </dl>
                </article>
              ))}
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
