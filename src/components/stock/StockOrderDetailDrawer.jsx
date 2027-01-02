import { useEffect, useMemo, useState } from 'react'
import {
  buildStockOrderTimeline,
  canCancelStockOrder,
  canRestoreStockOrder,
  canEditStockOrder,
  canReceiveStockOrder,
  canMarkStockOrderSent,
  computeOrderLineTotal,
  formatStockOrderDateTime,
  formatStockOrderDeliveryDate,
  formatStockOrderLineSummary,
  formatReceiveDestinationLabel,
  formatStockOrderNumber,
  getActiveStockItemsForDraftReplace,
  pickDefaultReceiveStorageId,
  getOrderLineReceiveProgress,
  getOrderLineReceivedQuantity,
  getOrderLineRemainingQuantity,
  getOrderReceivedSummary,
  getStockOrderNextAction,
  getStockOrderStatusLabel,
  getStockOrderStatusTone,
  isOrderPartiallyReceived,
  isStockOrderLineInactive,
  normalizeStockOrderStatus,
  formatDisplayedLineCostLabel,
  formatMissingCostLineNote,
  addDraftOrderItem,
  buildDraftAddItemOptions,
  replaceDraftOrderLineProduct,
  resolveDisplayedLineCost,
  resolveDisplayedOrderTotal,
} from '../../lib/stockOrderUtils'
import { resolveListedProductName } from '../../lib/stockProductIdentity'
import {
  buildStockOrderMailtoUrl,
  buildStockOrderPrintHtml,
  buildStockOrderSendMessage,
  buildStockOrderSendSubject,
  formatStockOrderSendText,
  buildStockOrderViberUrl,
  buildStockOrderWhatsAppUrl,
  formatSupplierPhoneDigits,
  openStockOrderExternalLink,
  openStockOrderPrintWindow,
  resolveStockOrderSupplierContact,
} from '../../lib/stockOrderSend'
import { formatStockPurchasePrice, formatStockQuantity, formatInventoryUnitLabelForQuantity } from '../../lib/stockUtils'
import { formatPackQuantity, resolveItemPack } from '../../lib/stockPackUnits'
import { listReceiveDestinationStorages } from '../../services/workspaceStorageService'
import { LoadingButton } from '../LoadingButton'
import { OverlayPortal } from './OverlayPortal'
import { StockOrderReceiveConfirmModal } from './StockOrderReceiveConfirmModal'
import { StockInvoiceSection } from './StockInvoiceSection'
import { readStockInvoicePreview } from '../../lib/stockInvoicePreview'
import { getLocale, t } from '../../i18n/i18n'
import { localizedErrorMessage } from '../../lib/localizedErrorMessage'

import { OneSelect } from '../OneSelect'
function receiveDestinationHint(storages = []) {
  const supplyCount = storages.filter((storage) => storage?.isSupply === true).length
  if (supplyCount >= 1) {
    return t("This delivery is received into the supply storage. Choose another shelf only when it belongs somewhere else.")
  }
  return t("Choose where this delivery should be stored.")
}

function presentOrderLine(item, stockItems = []) {
  const stockItemId = item?.stockItemId ?? item?.stock_item_id
  const catalog = (stockItems ?? []).find((entry) => entry && `${entry.id}` === `${stockItemId}`) ?? null
  const name = resolveListedProductName(item, catalog) || item?.itemName || t('Product')
  const resolved = resolveDisplayedLineCost(item, stockItems)
  const quantity = Math.max(0, Number(item?.quantity) || 0)
  const costLabel = resolved.missing ? t("No cost") : formatDisplayedLineCostLabel(item, stockItems)
  return {
    name,
    costLabel,
    missingCost: resolved.missing,
    totalLabel: resolved.missing ? t('No cost') : formatStockPurchasePrice(quantity * resolved.cost),
    headline: resolved.missing
      ? t('{{amount}} · No cost', { amount: formatStockQuantity(quantity, item?.unit) })
      : `${quantity} x ${costLabel}`,
  }
}

function ReceiveProgressBar({ received, ordered, unit }) {
  const { percent } = getOrderLineReceiveProgress({ quantity: ordered, receivedQuantity: received })

  return (
    <div className="stock-order-receive-progress">
      <div className="stock-order-receive-progress-copy">
        <span className="stock-order-receive-progress-label">
          {t('Received {{received}} / Ordered {{ordered}}', {
            received: formatStockQuantity(received, unit),
            ordered: formatStockQuantity(ordered, unit),
          })}
        </span>
        <span className="stock-order-receive-progress-percent">{percent}%</span>
      </div>
      <div
        className="stock-order-receive-progress-track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={ordered}
        aria-valuenow={received}
        aria-label={t('Received {{received}} of {{ordered}}', { received, ordered })}
      >
        <span
          className="stock-order-receive-progress-fill"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  )
}

function OrderTimeline({ order, timeZone = '' }) {
  const steps = useMemo(() => buildStockOrderTimeline(order), [order])

  return (
    <ol className="stock-order-timeline">
      {steps.map((step, index) => (
        <li
          key={step.id}
          className={`stock-order-timeline-step${step.isComplete ? ' is-complete' : ''}`}
        >
          <span className="stock-order-timeline-marker" aria-hidden="true" />
          <div className="stock-order-timeline-copy">
            <strong>{step.label}</strong>
            {step.isComplete ? (
              <>
                {step.actorName ? <span>{step.actorName}</span> : null}
                {step.timestamp ? (
                  <span>{formatStockOrderDateTime(step.timestamp, timeZone)}</span>
                ) : null}
              </>
            ) : (
              <span className="stock-order-timeline-pending">{t("Pending")}</span>
            )}
          </div>
          {index < steps.length - 1 ? (
            <span className="stock-order-timeline-connector" aria-hidden="true" />
          ) : null}
        </li>
      ))}
    </ol>
  )
}

function DraftOrderItem({
  item,
  presentation,
  isInactive = false,
  replaceOptions = [],
  isReplaceOpen = false,
  onQuantityChange,
  onRemove,
  onToggleReplace,
  onReplace,
}) {
  const summary = formatStockOrderLineSummary(item)
  const lineName = presentation?.name || item.itemName
  const costLabel = presentation?.costLabel || formatStockPurchasePrice(item.costPrice)
  const totalLabel = presentation?.totalLabel || summary.total

  return (
    <article className={`stock-order-detail-line is-editable${isInactive ? ' is-inactive-product' : ''}`}>
      <div className="stock-order-detail-line-copy">
        <div className="stock-order-detail-line-title-row">
          <strong>{lineName}</strong>
          {isInactive ? (
            <span className="stock-order-status-badge tone-muted">{t("Inactive")}</span>
          ) : null}
        </div>
        <span>{formatInventoryUnitLabelForQuantity(item.quantity, item.unit) || t("units")}</span>
      </div>

      {isInactive ? (
        <div className="stock-order-inactive-notice" role="status">
          <p className="stock-order-inactive-warning">{t("This product has been deactivated.")}</p>
          <div className="stock-order-inactive-actions">
            <button
              type="button"
              className="ghost-btn stock-order-inactive-action-btn"
              onClick={() => onRemove(item.id)}
            >
              {t("Remove from order")}
            </button>
            <button
              type="button"
              className="ghost-btn stock-order-inactive-action-btn"
              onClick={() => onToggleReplace(item.id)}
              aria-expanded={isReplaceOpen}
            >
              {isReplaceOpen ? t("Cancel replace") : t("Replace product")}
            </button>
          </div>
          {isReplaceOpen ? (
            <label className="stock-order-inactive-replace">
              <span>{t("Replace with")}</span>
              <OneSelect
                className="stock-order-inactive-replace-select"
                defaultValue=""
                aria-label={t('Replace {{name}}', { name: lineName })}
                onChange={(event) => {
                  const nextId = event.target.value
                  if (!nextId) return
                  onReplace(item.id, nextId)
                }}
              >
                <option value="">{t("Select a product…")}</option>
                {replaceOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {resolveListedProductName(option, option) || option.name}
                    {option.unit ? ` · ${formatInventoryUnitLabelForQuantity(1, option.unit)}` : ''}
                  </option>
                ))}
              </OneSelect>
            </label>
          ) : null}
        </div>
      ) : null}

      <div className="stock-order-detail-line-controls">
        <input
          type="number"
          min="0"
          step="any"
          className="stock-create-order-qty-input"
          value={item.quantity}
          onChange={(event) => onQuantityChange(item.id, event.target.value)}
          aria-label={t('Quantity for {{name}}', { name: lineName })}
        />
        <span className="stock-order-detail-line-cost">
          {costLabel === t('No cost') ? t('No cost') : `x ${costLabel}`}
        </span>
        {costLabel === t('No cost') && totalLabel === t('No cost') ? null : (
          <span className="stock-order-detail-line-total">{totalLabel}</span>
        )}
        <button
          type="button"
          className="icon-btn stock-create-order-remove-item"
          onClick={() => onRemove(item.id)}
          aria-label={t('Remove {{name}}', { name: lineName })}
        >
          ✕
        </button>
      </div>
    </article>
  )
}

function ReceivingOrderItem({
  item,
  presentation,
  receiveNow,
  onReceiveNowChange,
  onReceiveAllRemaining,
}) {
  const ordered = Number(item.quantity) || 0
  const received = getOrderLineReceivedQuantity(item)
  const remaining = getOrderLineRemainingQuantity(item)
  const summary = formatStockOrderLineSummary(item)
  const lineName = presentation?.name || item.itemName

  return (
    <article className="stock-order-detail-line stock-order-receive-line">
      <div className="stock-order-detail-line-copy">
        <strong>{lineName}</strong>
        <span>{presentation?.headline || summary.headline}</span>
      </div>

      <ReceiveProgressBar received={received} ordered={ordered} unit={item.unit} />

      <dl className="stock-order-receive-metrics">
        <div className="stock-order-receive-metric">
          <dt>{t("Ordered")}</dt>
          <dd>{formatStockQuantity(ordered, item.unit)}</dd>
        </div>
        <div className="stock-order-receive-metric">
          <dt>{t("Received")}</dt>
          <dd>{formatStockQuantity(received, item.unit)}</dd>
        </div>
        <div className="stock-order-receive-metric">
          <dt>{t("Remaining")}</dt>
          <dd>{formatStockQuantity(remaining, item.unit)}</dd>
        </div>
      </dl>

      {remaining > 0 ? (
        <div className="stock-order-receive-now-wrap">
          <label className="stock-order-receive-now">
            <span>{t("Receive now")}</span>
            <input
              type="number"
              min="0"
              max={remaining}
              step="any"
              className="stock-create-order-qty-input"
              value={receiveNow}
              onChange={(event) => onReceiveNowChange(item.id, event.target.value, remaining)}
              aria-label={t('Receive now for {{name}}', { name: lineName })}
            />
            <span>{formatInventoryUnitLabelForQuantity(receiveNow === '' ? remaining : receiveNow, item.unit) || t("units")}</span>
          </label>
          <button
            type="button"
            className="ghost-btn stock-order-receive-all-btn"
            onClick={() => onReceiveAllRemaining(item.id, remaining)}
          >
            {t('Receive all ({{quantity}})', { quantity: formatStockQuantity(remaining, item.unit) })}
          </button>
        </div>
      ) : (
        <p className="stock-order-receive-complete">{t("Fully received")}</p>
      )}
    </article>
  )
}

function formatReceivedOrderDifference(ordered, received, unit) {
  const difference = received - ordered

  if (difference === 0) {
    return {
      value: '0',
      badgeLabel: t('Line complete'),
      badgeTone: 'success',
    }
  }

  const quantityLabel = formatStockQuantity(Math.abs(difference), unit)

  if (difference < 0) {
    return {
      value: `-${quantityLabel}`,
      badgeLabel: t('Missing'),
      badgeTone: 'warning',
    }
  }

  return {
    value: `+${quantityLabel}`,
    badgeLabel: t('Extra'),
    badgeTone: 'info',
  }
}

function ReceivedOrderItem({ item, presentation, showCost = true }) {
  const ordered = Number(item.quantity) || 0
  const received = getOrderLineReceivedQuantity(item)
  const summary = formatStockOrderLineSummary(item)
  const differenceDisplay = formatReceivedOrderDifference(ordered, received, item.unit)
  const lineName = presentation?.name || item.itemName

  return (
    <article className="stock-order-detail-line stock-order-completed-line is-received">
      <div className="stock-order-detail-line-copy">
        <strong>{lineName}</strong>
        <span>{showCost ? (presentation?.headline || summary.headline) : formatStockQuantity(ordered, item.unit)}</span>
      </div>

      <ReceiveProgressBar received={received} ordered={ordered} unit={item.unit} />

      <dl className="stock-order-receive-metrics">
        <div className="stock-order-receive-metric">
          <dt>{t("Ordered")}</dt>
          <dd>{formatStockQuantity(ordered, item.unit)}</dd>
        </div>
        <div className="stock-order-receive-metric">
          <dt>{t("Received")}</dt>
          <dd>{formatStockQuantity(received, item.unit)}</dd>
        </div>
        <div className="stock-order-receive-metric stock-order-receive-metric-difference">
          <dt>{t("Difference")}</dt>
          <dd>
            <span className="stock-order-difference-value">{differenceDisplay.value}</span>
            <span className={`stock-order-status-badge tone-${differenceDisplay.badgeTone}`}>
              {differenceDisplay.badgeLabel}
            </span>
          </dd>
        </div>
      </dl>

      {showCost && !presentation?.missingCost ? (
        <span className="stock-order-detail-line-total">{presentation?.totalLabel || summary.total}</span>
      ) : null}
    </article>
  )
}

function CompletedOrderItem({ item, presentation, showCost = true }) {
  const ordered = Number(item.quantity) || 0
  const received = getOrderLineReceivedQuantity(item)
  const remaining = getOrderLineRemainingQuantity(item)
  const summary = formatStockOrderLineSummary(item)
  const difference = received - ordered
  const lineName = presentation?.name || item.itemName

  return (
    <article className="stock-order-detail-line stock-order-completed-line">
      <div className="stock-order-detail-line-copy">
        <strong>{lineName}</strong>
        <span>{showCost ? (presentation?.headline || summary.headline) : formatStockQuantity(ordered, item.unit)}</span>
      </div>

      <dl className="stock-order-receive-metrics">
        <div className="stock-order-receive-metric">
          <dt>{t("Ordered")}</dt>
          <dd>{formatStockQuantity(ordered, item.unit)}</dd>
        </div>
        <div className="stock-order-receive-metric">
          <dt>{t("Received")}</dt>
          <dd>{formatStockQuantity(received, item.unit)}</dd>
        </div>
        <div className="stock-order-receive-metric">
          <dt>{t("Difference")}</dt>
          <dd className={difference < 0 ? 'tone-warning' : ''}>
            {difference === 0
              ? '—'
              : formatStockQuantity(difference, item.unit)}
          </dd>
        </div>
      </dl>

      {remaining > 0 ? (
        <p className="stock-order-receive-remaining">
          {t('Remaining: {{amount}}', { amount: formatStockQuantity(remaining, item.unit) })}
        </p>
      ) : null}

      {showCost && !presentation?.missingCost ? (
        <span className="stock-order-detail-line-total">{presentation?.totalLabel || summary.total}</span>
      ) : null}
    </article>
  )
}

export function StockOrderDetailDrawer({
  order,
  stockItems = [],
  suppliers = [],
  venueName = '',
  senderName = '',
  onClose,
  canManage = false,
  isSaving = false,
  onSaveDraft,
  onMarkSent,
  onReceiveOrder,
  onCancel,
  onRestore,
  onInvoiceSaved,
  timeZone = '',
}) {
  const isDraft = canEditStockOrder(order)
  const isEditable = canManage && isDraft
  const canReceive = canManage && canReceiveStockOrder(order)
  const isReceived = normalizeStockOrderStatus(order.status) === 'received'
  const isCancelled = normalizeStockOrderStatus(order.status) === 'cancelled'
  const [draftItems, setDraftItems] = useState(order.items ?? [])
  const [notes, setNotes] = useState(order.notes ?? '')
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState(order.expectedDeliveryDate ?? '')
  const [receiveNowByItemId, setReceiveNowByItemId] = useState({})
  const [destinationStorages, setDestinationStorages] = useState([])
  const [workspaceStorageId, setWorkspaceStorageId] = useState('')
  const [isLoadingStorages, setIsLoadingStorages] = useState(false)
  const [isReceiveConfirmOpen, setIsReceiveConfirmOpen] = useState(false)
  const [invoicePrompt, setInvoicePrompt] = useState(0)
  const [replacingItemId, setReplacingItemId] = useState(null)
  const [error, setError] = useState('')
  const [sendMenuOpen, setSendMenuOpen] = useState(false)
  const [orderMoreOpen, setOrderMoreOpen] = useState(false)
  const [addItemOpen, setAddItemOpen] = useState(false)
  const [addItemSearch, setAddItemSearch] = useState('')
  const [addItemSelectedId, setAddItemSelectedId] = useState(null)
  const [addItemQuantity, setAddItemQuantity] = useState('1')
  const [addItemPrice, setAddItemPrice] = useState('')
  const [addItemNotice, setAddItemNotice] = useState('')

  useEffect(() => {
    setDraftItems(order.items ?? [])
    setNotes(order.notes ?? '')
    setExpectedDeliveryDate(order.expectedDeliveryDate ?? '')
    setReceiveNowByItemId({})
    setIsReceiveConfirmOpen(false)
    setReplacingItemId(null)
    setError('')
    setSendMenuOpen(false)
    setOrderMoreOpen(false)
    setAddItemOpen(false)
    setAddItemSearch('')
    setAddItemSelectedId(null)
  }, [order])

  useEffect(() => {
    const workspaceId = `${order.workspaceId ?? ''}`.trim()
    if (readStockInvoicePreview() || !canReceive || !workspaceId) {
      setDestinationStorages([])
      setWorkspaceStorageId('')
      setIsLoadingStorages(false)
      return undefined
    }

    let cancelled = false
    setIsLoadingStorages(true)
    listReceiveDestinationStorages(workspaceId)
      .then((storages) => {
        if (cancelled) return
        const activeStorages = (storages ?? []).filter((storage) => storage?.id && storage.active !== false)
        setDestinationStorages(activeStorages)
        setWorkspaceStorageId((current) => {
          if (current && activeStorages.some((storage) => `${storage.id}` === `${current}`)) return current
          return pickDefaultReceiveStorageId(activeStorages)
        })
      })
      .catch(() => {
        if (cancelled) return
        setDestinationStorages([])
        setWorkspaceStorageId('')
        setError(t("Couldn't load the delivery destination. Check your connection and try again."))
      })
      .finally(() => {
        if (!cancelled) setIsLoadingStorages(false)
      })

    return () => {
      cancelled = true
    }
  }, [canReceive, order.id, order.workspaceId])

  // The destination is preselected (first supply storage); if the value is
  // ever empty once storages are known, put the default back instead of
  // opening on "Select storage".
  useEffect(() => {
    if (!canReceive || workspaceStorageId || destinationStorages.length === 0) return
    const fallback = pickDefaultReceiveStorageId(destinationStorages)
    if (fallback) setWorkspaceStorageId(fallback)
  }, [canReceive, workspaceStorageId, destinationStorages])

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (isSaving) return
        if (isReceiveConfirmOpen) {
          setIsReceiveConfirmOpen(false)
          return
        }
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
  }, [onClose, isReceiveConfirmOpen, isSaving])

  const statusTone = getStockOrderStatusTone(order.status)
  const nextAction = getStockOrderNextAction(order)
  const deliveryLabel = formatStockOrderDeliveryDate(order.expectedDeliveryDate, timeZone)
  const receiveSummary = useMemo(() => getOrderReceivedSummary(order), [order])
  const partiallyReceived = isOrderPartiallyReceived(order)

  const displayedEstimate = useMemo(() => {
    const items = isEditable ? draftItems : order.items
    return resolveDisplayedOrderTotal({ ...order, items }, stockItems)
  }, [draftItems, isEditable, order, stockItems])

  const handleQuantityChange = (itemId, rawValue) => {
    const quantity = Math.max(0, Number(rawValue) || 0)
    setDraftItems((current) => current.map((item) => (
      item.id === itemId
        ? {
          ...item,
          quantity,
          totalPrice: computeOrderLineTotal(quantity, item.costPrice),
        }
        : item
    )))
  }

  const handleRemoveItem = (itemId) => {
    setDraftItems((current) => current.filter((item) => item.id !== itemId))
    setReplacingItemId((current) => (current === itemId ? null : current))
  }

  const handleToggleReplaceItem = (itemId) => {
    setReplacingItemId((current) => (current === itemId ? null : itemId))
  }

  const handleReplaceItem = (itemId, nextStockItemId) => {
    const catalogItem = (stockItems ?? []).find((item) => `${item.id}` === `${nextStockItemId}`)
    if (!catalogItem || catalogItem.active === false) return

    setDraftItems((current) => current.map((item) => (
      item.id === itemId
        ? replaceDraftOrderLineProduct(item, catalogItem)
        : item
    )))
    setReplacingItemId(null)
  }

  const addItemOptions = useMemo(
    () => buildDraftAddItemOptions(stockItems, order),
    [stockItems, order],
  )
  const addItemQuery = addItemSearch.trim().toLowerCase()
  const filterAddOptions = (items) => (addItemQuery
    ? items.filter((item) => `${item.name ?? ''}`.toLowerCase().includes(addItemQuery))
    : items)
  const addItemSupplierOptions = filterAddOptions(addItemOptions.supplierItems)
  const addItemOtherOptions = filterAddOptions(addItemOptions.otherItems)
  const addItemSelected = (stockItems ?? []).find(
    (item) => `${item.id}` === `${addItemSelectedId}`,
  ) ?? null
  const addItemAlreadyInOrder = Boolean(addItemSelected) && draftItems.some(
    (line) => `${line.stockItemId ?? line.stock_item_id ?? ''}` === `${addItemSelected.id}`,
  )

  const handleSelectAddItem = (catalogItem) => {
    setAddItemSelectedId(catalogItem.id)
    setAddItemQuantity('1')
    const cost = Number(catalogItem.costPrice ?? catalogItem.cost_price) || 0
    setAddItemPrice(cost > 0 ? `${cost}` : '')
    setError('')
  }

  const handleConfirmAddItem = async () => {
    if (isSaving || !addItemSelected) return
    const quantity = Number(`${addItemQuantity}`.replace(',', '.')) || 0
    if (!(quantity > 0)) {
      setError(t('Enter a quantity greater than zero.'))
      return
    }
    const previousItems = draftItems
    const nextItems = addDraftOrderItem(draftItems, addItemSelected, quantity, addItemPrice)
    // Optimistic: show the line and the new total immediately, then save
    // through the same draft save the quantity edits use. On failure the
    // previous lines come back and a localized error explains it.
    setDraftItems(nextItems)
    setAddItemOpen(false)
    setAddItemSelectedId(null)
    setAddItemSearch('')
    setError('')
    try {
      await onSaveDraft({
        notes,
        expectedDeliveryDate: expectedDeliveryDate || null,
        items: nextItems.filter((item) => item.quantity > 0),
      })
      setAddItemNotice(t('Item added to the order.'))
    } catch {
      setDraftItems(previousItems)
      setAddItemNotice('')
      setError(t("Couldn't add the item. Check your connection and try again."))
    }
  }

  const renderAddItemOption = (catalogItem) => {
    const cost = Number(catalogItem.costPrice ?? catalogItem.cost_price) || 0
    const pack = resolveItemPack(catalogItem)
    return (
      <button
        key={catalogItem.id}
        type="button"
        className={`stock-order-add-item-option${`${addItemSelectedId}` === `${catalogItem.id}` ? ' is-selected' : ''}`}
        onClick={() => handleSelectAddItem(catalogItem)}
        aria-pressed={`${addItemSelectedId}` === `${catalogItem.id}`}
      >
        <span className="stock-order-add-item-option-copy">
          <strong>{resolveListedProductName(catalogItem, catalogItem) || catalogItem.name}</strong>
          <span>
            {formatInventoryUnitLabelForQuantity(1, catalogItem.unit) || t('units')}
            {pack ? ` · ${formatPackQuantity(pack.unitsPerPack, catalogItem.unit, pack)}` : ''}
          </span>
        </span>
        {canManage ? (
          <span className="stock-order-add-item-option-price">
            {cost > 0 ? formatStockPurchasePrice(cost) : t('No cost')}
          </span>
        ) : null}
      </button>
    )
  }

  const handleReceiveNowChange = (itemId, rawValue, maxRemaining) => {
    const parsed = Math.max(0, Number(rawValue) || 0)
    const capped = Math.min(parsed, maxRemaining)
    setReceiveNowByItemId((current) => ({
      ...current,
      [itemId]: rawValue === '' ? '' : capped,
    }))
  }

  const handleReceiveAllRemaining = (itemId, remaining) => {
    setReceiveNowByItemId((current) => ({
      ...current,
      [itemId]: remaining,
    }))
  }

  const handleDismiss = () => {
    if (isSaving) return
    onClose()
  }

  const handleSaveDraft = async () => {
    if (isSaving) return
    setError('')
    const validItems = draftItems.filter((item) => item.quantity > 0)

    if (validItems.length === 0) {
      setError(t('Add at least one product to keep this order.'))
      return
    }

    try {
      await onSaveDraft({
        notes,
        expectedDeliveryDate: expectedDeliveryDate || null,
        items: validItems,
      })
    } catch (saveError) {
      setError(localizedErrorMessage(saveError, t("Unable to save order right now.")))
    }
  }

  const openReceiveConfirm = () => {
    setError('')

    const hasReceiveNow = (order.items ?? []).some(
      (item) => (Number(receiveNowByItemId[item.id]) || 0) > 0,
    )

    if (!hasReceiveNow) {
      const message = t("Enter at least one quantity to receive.")
      console.warn('[StockOrderDetailDrawer] Receive blocked:', message)
      setError(message)
      return
    }

    if (!`${workspaceStorageId ?? ''}`.trim()) {
      const message = t("Choose a destination storage.")
      console.warn('[StockOrderDetailDrawer] Receive blocked:', message)
      setError(message)
      return
    }

    setIsReceiveConfirmOpen(true)
  }

  const handleConfirmReceive = async () => {
    if (isSaving) return
    setError('')

    const receiveItems = (order.items ?? []).map((item) => ({
      id: item.id,
      receiveNow: Number(receiveNowByItemId[item.id]) || 0,
      expectedReceivedQuantity: getOrderLineReceivedQuantity(item),
    }))

    const payload = {
      receiveItems,
      orderNumber: order.orderNumber,
      workspaceStorageId,
    }

    try {
      await onReceiveOrder(payload)
      setReceiveNowByItemId({})
      setIsReceiveConfirmOpen(false)
    } catch (receiveError) {
      console.error('[StockOrderDetailDrawer] Receive failed:', receiveError)
      setError(localizedErrorMessage(receiveError, t("Unable to receive stock right now.")))
    }
  }

  const handleStatusAction = async (action) => {
    if (isSaving) return
    setError('')
    try {
      if (action === 'sent') {
        if (isEditable) {
          const validItems = draftItems.filter((item) => item.quantity > 0)
          if (validItems.length === 0) {
            setError(t('Add at least one product before sending this order.'))
            return
          }
          await onSaveDraft({
            notes,
            expectedDeliveryDate: expectedDeliveryDate || null,
            items: validItems,
          })
        }
        await onMarkSent()
      }
      if (action === 'cancel') await onCancel()
      if (action === 'restore') await onRestore()
    } catch (actionError) {
      setError(localizedErrorMessage(actionError, t("Unable to update order right now.")))
    }
  }

  const supplierContact = useMemo(
    () => resolveStockOrderSupplierContact(order, suppliers),
    [order, suppliers],
  )
  const sendOrder = useMemo(() => ({
    ...order,
    notes,
    expectedDeliveryDate,
    items: draftItems,
  }), [order, notes, expectedDeliveryDate, draftItems])
  const supplierName = `${supplierContact?.companyName ?? supplierContact?.company_name ?? order.supplier ?? ''}`.trim()
  const sendLanguage = getLocale()
  const sendCopy = {
    venueName,
    senderName,
    supplierName,
    includeCost: canManage === true,
    language: sendLanguage,
  }
  const sendSubject = buildStockOrderSendSubject(sendOrder, venueName, sendLanguage)
  const sendBody = formatStockOrderSendText(sendOrder, sendCopy)
  const sendMessage = buildStockOrderSendMessage(sendOrder, sendCopy)
  const sendWhatsAppMessage = buildStockOrderSendMessage(sendOrder, { ...sendCopy, channel: 'whatsapp' })
  const supplierEmail = `${supplierContact?.email ?? ''}`.trim()
  const supplierPhone = `${supplierContact?.phone ?? ''}`.trim()
  const canEmailSupplier = Boolean(buildStockOrderMailtoUrl(supplierEmail, {
    subject: sendSubject,
    body: sendBody,
  }))
  const canMessageSupplier = Boolean(formatSupplierPhoneDigits(supplierPhone))
  let missingContactHint = ''
  if (!canEmailSupplier && !canMessageSupplier) {
    missingContactHint = t('Email needs an email address and WhatsApp/Viber need a phone number. This supplier has neither — add them on the supplier. Print still works.')
  } else if (!canEmailSupplier) {
    missingContactHint = t('Email needs an email address. This supplier has none — add one on the supplier to use it.')
  } else if (!canMessageSupplier) {
    missingContactHint = t('WhatsApp and Viber need a phone number. This supplier has none — add one on the supplier to use them.')
  }

  const handleSendEmail = () => {
    const url = buildStockOrderMailtoUrl(supplierEmail, { subject: sendSubject, body: sendBody })
    if (!url) return
    openStockOrderExternalLink(url)
  }

  const handleSendWhatsApp = () => {
    const url = buildStockOrderWhatsAppUrl(supplierPhone, sendWhatsAppMessage)
    if (!url) return
    openStockOrderExternalLink(url)
  }

  const handleSendViber = () => {
    if (!canMessageSupplier) return
    openStockOrderExternalLink(buildStockOrderViberUrl(sendMessage))
  }

  const handlePrintOrder = () => {
    const html = buildStockOrderPrintHtml({ title: sendSubject, body: sendBody, language: sendLanguage })
    openStockOrderPrintWindow(html)
  }

  const displayItems = isEditable ? draftItems : order.items
  const showReceivingMode = canReceive && order.status === 'sent'
  const hasReceiveInput = (order.items ?? []).some(
    (item) => (Number(receiveNowByItemId[item.id]) || 0) > 0,
  )

  return (
    <OverlayPortal>
      <div className="stock-product-history-backdrop stock-overlay">
        <aside
          className="stock-product-history-drawer stock-order-detail-drawer"
          onClick={(event) => event.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="stock-order-detail-title"
          aria-busy={isSaving}
        >
          <header className="stock-order-detail-header">
            <div className="stock-order-detail-header-copy">
              <p className="stock-order-detail-eyebrow">{t("Purchase order")}</p>
              <div className="stock-product-history-title-row">
                <h2 id="stock-order-detail-title" className="stock-product-history-title">
                  {order.supplier || '—'}
                </h2>
                <span className={`stock-order-status-badge tone-${statusTone}`}>
                  {getStockOrderStatusLabel(order.status)}
                </span>
              </div>
              <p className="stock-order-detail-order-number">
                {t('Order {{number}}', { number: formatStockOrderNumber(order.orderNumber) })}
                {partiallyReceived && !isReceived ? ` · ${t('Partially received')}` : ''}
              </p>
            </div>
            <button
              type="button"
              className="icon-btn stock-product-history-close"
              onClick={handleDismiss}
              disabled={isSaving}
              aria-label={t("Close order details")}
            >
              ✕
            </button>
          </header>

          <div className="stock-product-history-scroll">
            {error ? <div className="staff-status-banner">{error}</div> : null}

            {canManage && nextAction?.hint && !isReceived && normalizeStockOrderStatus(order.status) !== 'cancelled' ? (
              <div className={`stock-order-next-step panel staff-panel tone-${nextAction.tone}`} aria-label={t("Next step")}>
                <p className="stock-order-next-step-label">{t("Next step")}</p>
                <p className="stock-order-next-step-copy">{nextAction.hint}</p>
              </div>
            ) : null}

            {canManage && !isDraft && !isCancelled ? (
              <StockInvoiceSection
                order={order}
                canManage={canManage}
                openRequest={invoicePrompt}
                onSaved={onInvoiceSaved}
              />
            ) : null}

            {showReceivingMode ? (
              <div className="stock-order-receiving-guide panel staff-panel" aria-label={t("Receiving instructions")}>
                <h4>{t("Receiving this delivery")}</h4>
                <p>
                  {t('Check each product against the delivery note. Enter the quantity arriving now — use')}
                  {' '}
                  <strong>{t("Receive all")}</strong>
                  {' '}
                  {t('when the full remaining amount arrived.')}
                </p>
                <p>
                  {t(receiveSummary.remainingTotal === 1
                    ? '{{units}} unit still outstanding across {{products}}.'
                    : '{{units}} units still outstanding across {{products}}.', {
                    units: receiveSummary.remainingTotal,
                    products: t('{{count}} products', { count: displayItems.length }),
                  })}
                </p>
                <label className="stock-form-field">
                  <span>{t("Destination storage")}</span>
                  <OneSelect
                    className="stock-order-date-input"
                    aria-label={t("Destination storage")}
                    value={workspaceStorageId}
                    disabled={isSaving || isLoadingStorages}
                    onChange={(event) => setWorkspaceStorageId(event.target.value)}
                  >
                    {!workspaceStorageId ? (
                      <option value="">{isLoadingStorages ? t("Loading storages…") : t("Select storage")}</option>
                    ) : null}
                    {destinationStorages.map((storage) => (
                      <option key={storage.id} value={storage.id}>
                        {formatReceiveDestinationLabel(storage)}
                      </option>
                    ))}
                  </OneSelect>
                </label>
                <p>{receiveDestinationHint(destinationStorages)}</p>
              </div>
            ) : null}

            {isReceived ? (
              <div className="stock-order-completion-banner panel staff-panel" aria-label={t("Order completed")}>
                <h4>{t("Order completed")}</h4>
                <p>
                  {t('Received by {{name}}', { name: order.receivedByName || t('System') })}
                  {' · '}
                  {formatStockOrderDateTime(order.receivedAt, timeZone)}
                </p>
                <p className="stock-order-completion-summary">
                  {t('{{received}} of {{ordered}} units received across {{count}} products.', {
                    count: displayItems.length,
                    received: receiveSummary.receivedTotal,
                    ordered: receiveSummary.orderedTotal,
                  })}
                </p>
              </div>
            ) : null}

            <section className="stock-product-history-section" aria-label={t("Order dates")}>
              <h3 className="stock-product-history-section-title">{t("Dates")}</h3>
              <dl className="stock-product-history-overview">
                <div className="stock-product-history-overview-row">
                  <dt>{t("Created")}</dt>
                  <dd>
                    {order.createdByName || t('System')}
                    {' · '}
                    {formatStockOrderDateTime(order.createdAt, timeZone)}
                  </dd>
                </div>
                <div className="stock-product-history-overview-row">
                  <dt>{t("Expected delivery")}</dt>
                  <dd>
                    {isEditable ? (
                      <input
                        type="date"
                        className="stock-order-date-input"
                        value={expectedDeliveryDate ?? ''}
                        onChange={(event) => setExpectedDeliveryDate(event.target.value)}
                        aria-label={t("Expected delivery date")}
                      />
                    ) : (
                      deliveryLabel || t("Not set")
                    )}
                  </dd>
                </div>
                {order.sentAt ? (
                  <div className="stock-product-history-overview-row">
                    <dt>{t("Sent")}</dt>
                    <dd>
                      {order.sentByName || t('System')}
                      {' · '}
                      {formatStockOrderDateTime(order.sentAt, timeZone)}
                    </dd>
                  </div>
                ) : null}
                {isReceived && order.receivedAt ? (
                  <div className="stock-product-history-overview-row">
                    <dt>{t("Completed")}</dt>
                    <dd>
                      {order.receivedByName || 'System'}
                      {' · '}
                      {formatStockOrderDateTime(order.receivedAt, timeZone)}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </section>

            <section className="stock-product-history-section" aria-label={t("Order summary")}>
              <h3 className="stock-product-history-section-title">
                {isReceived ? t("Final summary") : t('Summary')}
              </h3>
              <dl className="stock-product-history-overview">
                <div className="stock-product-history-overview-row">
                  <dt>{t("Products")}</dt>
                  <dd>{displayItems.length}</dd>
                </div>
                {canManage && displayedEstimate.missingCostLines > 0 ? (
                  <div className="stock-product-history-overview-row">
                    <dt>{t("Missing cost")}</dt>
                    <dd>{formatMissingCostLineNote(displayedEstimate.missingCostLines)}</dd>
                  </div>
                ) : null}
                {canManage ? (
                  <div className="stock-product-history-overview-row">
                    <dt>{isReceived ? t("Final total") : t("Estimated total")}</dt>
                    <dd>
                      {displayedEstimate.total > 0
                        ? formatStockPurchasePrice(displayedEstimate.total)
                        : t("No cost on file")}
                    </dd>
                  </div>
                ) : null}
                {showReceivingMode || isReceived ? (
                  <>
                    <div className="stock-product-history-overview-row">
                      <dt>{t("Units ordered")}</dt>
                      <dd>{receiveSummary.orderedTotal}</dd>
                    </div>
                    <div className="stock-product-history-overview-row">
                      <dt>{t("Units received")}</dt>
                      <dd>{receiveSummary.receivedTotal}</dd>
                    </div>
                    {!isReceived ? (
                      <div className="stock-product-history-overview-row">
                        <dt>{t("Units remaining")}</dt>
                        <dd>{receiveSummary.remainingTotal}</dd>
                      </div>
                    ) : null}
                  </>
                ) : null}
              </dl>
            </section>

            <section className="stock-product-history-section" aria-label={t("Products")}>
              <h3 className="stock-product-history-section-title">
                {isReceived ? t("Received products") : t('Products')}
              </h3>
              <div className="stock-order-detail-lines">
                {displayItems.length === 0 ? (
                  <div className="stock-product-history-empty panel staff-panel">
                    <h4>{t("No products in this order")}</h4>
                    <p>{t("Add products before sending this order.")}</p>
                  </div>
                ) : null}

                {isEditable ? displayItems.map((item) => {
                  const isInactive = isStockOrderLineInactive(item, stockItems)
                  const excludeStockItemIds = displayItems
                    .filter((line) => line.id !== item.id)
                    .map((line) => line.stockItemId)
                    .filter(Boolean)
                  const replaceOptions = isInactive
                    ? getActiveStockItemsForDraftReplace(stockItems, { excludeStockItemIds })
                    : []

                  return (
                    <DraftOrderItem
                      key={item.id}
                      item={item}
                      presentation={presentOrderLine(item, stockItems)}
                      isInactive={isInactive}
                      replaceOptions={replaceOptions}
                      isReplaceOpen={replacingItemId === item.id}
                      onQuantityChange={handleQuantityChange}
                      onRemove={handleRemoveItem}
                      onToggleReplace={handleToggleReplaceItem}
                      onReplace={handleReplaceItem}
                    />
                  )
                }) : null}

                {showReceivingMode ? displayItems.map((item) => (
                  <ReceivingOrderItem
                    key={item.id}
                    item={item}
                    presentation={presentOrderLine(item, stockItems)}
                    receiveNow={receiveNowByItemId[item.id] ?? ''}
                    onReceiveNowChange={handleReceiveNowChange}
                    onReceiveAllRemaining={handleReceiveAllRemaining}
                  />
                )) : null}

                {isReceived ? displayItems.map((item) => (
                  <ReceivedOrderItem key={item.id} item={item} presentation={presentOrderLine(item, stockItems)} showCost={canManage} />
                )) : null}

                {!isEditable && !showReceivingMode && !isReceived ? displayItems.map((item) => (
                  <CompletedOrderItem key={item.id} item={item} presentation={presentOrderLine(item, stockItems)} showCost={canManage} />
                )) : null}
              </div>

              {isEditable ? (
                <div className="stock-order-add-item">
                  {addItemNotice ? (
                    <p className="stock-order-add-item-notice" role="status">{addItemNotice}</p>
                  ) : null}
                  {!addItemOpen ? (
                    <button
                      type="button"
                      className="ghost-btn stock-order-add-item-btn"
                      onClick={() => { setAddItemOpen(true); setAddItemNotice('') }}
                      disabled={isSaving}
                    >
                      {`+ ${t('Add an item')}`}
                    </button>
                  ) : (
                    <div className="stock-order-add-item-picker">
                      <input
                        type="search"
                        className="stock-order-add-item-search"
                        value={addItemSearch}
                        onChange={(event) => setAddItemSearch(event.target.value)}
                        placeholder={t('Search products')}
                        aria-label={t('Search products')}
                      />
                      <div className="stock-order-add-item-list">
                        {addItemSupplierOptions.length > 0 ? (
                          <>
                            <p className="stock-order-add-item-group">{t('From this supplier')}</p>
                            {addItemSupplierOptions.map(renderAddItemOption)}
                          </>
                        ) : null}
                        {addItemOtherOptions.length > 0 ? (
                          <>
                            <p className="stock-order-add-item-group">{t('Other products')}</p>
                            {addItemOtherOptions.map(renderAddItemOption)}
                          </>
                        ) : null}
                        {addItemSupplierOptions.length === 0 && addItemOtherOptions.length === 0 ? (
                          <p className="stock-order-add-item-empty">{t('No products found')}</p>
                        ) : null}
                      </div>
                      {addItemSelected ? (
                        <div className="stock-order-add-item-confirm">
                          <strong>{resolveListedProductName(addItemSelected, addItemSelected) || addItemSelected.name}</strong>
                          {addItemAlreadyInOrder ? (
                            <p>{t('Already in this order — its quantity will increase.')}</p>
                          ) : null}
                          <div className="stock-order-add-item-fields">
                            <label>
                              <span>{t('Quantity')}</span>
                              <input
                                type="number"
                                min="0"
                                step="any"
                                inputMode="decimal"
                                value={addItemQuantity}
                                onChange={(event) => setAddItemQuantity(event.target.value)}
                                aria-label={t('Quantity')}
                              />
                            </label>
                            {canManage ? (
                              <label>
                                <span>{t('Unit price')}</span>
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  inputMode="decimal"
                                  value={addItemPrice}
                                  onChange={(event) => setAddItemPrice(event.target.value)}
                                  aria-label={t('Unit price')}
                                />
                              </label>
                            ) : null}
                          </div>
                          {resolveItemPack(addItemSelected) ? (
                            <p>
                              {formatPackQuantity(
                                Number(`${addItemQuantity}`.replace(',', '.')) || 0,
                                addItemSelected.unit,
                                resolveItemPack(addItemSelected),
                              )}
                            </p>
                          ) : null}
                          <div className="stock-order-add-item-actions">
                            <button
                              type="button"
                              className="ghost-btn"
                              onClick={() => { setAddItemOpen(false); setAddItemSelectedId(null) }}
                              disabled={isSaving}
                            >
                              {t('Cancel')}
                            </button>
                            <button
                              type="button"
                              className="primary-btn"
                              onClick={handleConfirmAddItem}
                              disabled={isSaving}
                            >
                              {t('Add to order')}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="stock-order-add-item-actions">
                          <button
                            type="button"
                            className="ghost-btn"
                            onClick={() => setAddItemOpen(false)}
                            disabled={isSaving}
                          >
                            {t('Cancel')}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : null}
            </section>

            <section className="stock-product-history-section" aria-label={t("Notes")}>
              <h3 className="stock-product-history-section-title">{t("Notes")}</h3>
              {isEditable ? (
                <label className="stock-create-order-notes stock-order-detail-notes">
                  <textarea
                    rows={3}
                    value={notes}
                    placeholder={t("Delivery notes, reference, or instructions")}
                    onChange={(event) => setNotes(event.target.value)}
                  />
                </label>
              ) : (
                <p className="stock-order-detail-notes-readonly">
                  {order.notes?.trim() ? order.notes : t("No notes added.")}
                </p>
              )}
            </section>

            <section className="stock-product-history-section" aria-label={t("Order timeline")}>
              <h3 className="stock-product-history-section-title">{t("Timeline")}</h3>
              <OrderTimeline order={order} timeZone={timeZone} />
            </section>
          </div>

          {canManage ? (
            <>
              {error && showReceivingMode ? (
                <div className="staff-status-banner stock-order-detail-footer-error" role="alert">
                  {error}
                </div>
              ) : null}
              <footer className={`stock-product-history-footer stock-order-detail-footer${isEditable ? ' has-send-actions' : ''}`}>
              {isEditable ? (
                <div className="stock-order-action-bar" role="group" aria-label={t("Order actions")}>
                  <div className="stock-order-action-menu">
                    <button
                      type="button"
                      className="ghost-btn stock-product-history-action-btn"
                      aria-haspopup="menu"
                      aria-expanded={sendMenuOpen}
                      onClick={() => {
                        setOrderMoreOpen(false)
                        setSendMenuOpen((open) => !open)
                      }}
                      disabled={isSaving}
                    >
                      {t("Send")}
                    </button>
                    {sendMenuOpen ? (
                      <div className="stock-order-action-popover" role="menu" aria-label={t("Send order")}>
                        <div className="stock-order-action-popover-head">
                          <span>{t("Send")}</span>
                          <button
                            type="button"
                            className="icon-btn stock-order-action-popover-close"
                            onClick={() => setSendMenuOpen(false)}
                            aria-label={t("Close")}
                          >
                            ✕
                          </button>
                        </div>
                        <button
                          type="button"
                          className="ghost-btn stock-product-history-action-btn"
                          role="menuitem"
                          onClick={handleSendEmail}
                          disabled={isSaving || !canEmailSupplier}
                        >
                          {t("Email")}
                        </button>
                        <button
                          type="button"
                          className="ghost-btn stock-product-history-action-btn"
                          role="menuitem"
                          onClick={handleSendWhatsApp}
                          disabled={isSaving || !canMessageSupplier}
                        >
                          {t("WhatsApp")}
                        </button>
                        <button
                          type="button"
                          className="ghost-btn stock-product-history-action-btn"
                          role="menuitem"
                          onClick={handleSendViber}
                          disabled={isSaving || !canMessageSupplier}
                        >
                          {t("Viber")}
                        </button>
                        <button
                          type="button"
                          className="ghost-btn stock-product-history-action-btn"
                          role="menuitem"
                          onClick={handlePrintOrder}
                          disabled={isSaving}
                        >
                          {t("Print")}
                        </button>
                        {missingContactHint ? (
                          <p className="stock-order-send-hint stock-order-send-hint-menu">{missingContactHint}</p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                  <div className="stock-order-action-menu">
                    <button
                      type="button"
                      className="ghost-btn stock-product-history-action-btn"
                      aria-haspopup="menu"
                      aria-expanded={orderMoreOpen}
                      onClick={() => {
                        setSendMenuOpen(false)
                        setOrderMoreOpen((open) => !open)
                      }}
                      disabled={isSaving}
                    >
                      {t("More")}
                    </button>
                    {orderMoreOpen ? (
                      <div className="stock-order-action-popover" role="menu" aria-label={t("More order actions")}>
                        <div className="stock-order-action-popover-head">
                          <span>{t("More")}</span>
                          <button
                            type="button"
                            className="icon-btn stock-order-action-popover-close"
                            onClick={() => setOrderMoreOpen(false)}
                            aria-label={t("Close")}
                          >
                            ✕
                          </button>
                        </div>
                        <button
                          type="button"
                          className="ghost-btn stock-product-history-action-btn"
                          role="menuitem"
                          onClick={handleSaveDraft}
                          disabled={isSaving}
                        >
                          {isSaving ? t("Saving…") : t("Save order")}
                        </button>
                        <button
                          type="button"
                          className="ghost-btn stock-product-history-action-btn"
                          role="menuitem"
                          onClick={() => handleStatusAction('cancel')}
                          disabled={isSaving || !canCancelStockOrder(order)}
                        >
                          {isSaving ? t("Saving…") : t("Cancel order")}
                        </button>
                      </div>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    className="primary-btn stock-product-history-action-btn stock-order-primary-action"
                    onClick={() => handleStatusAction('sent')}
                    disabled={isSaving || !canMarkStockOrderSent(order) || displayItems.length === 0}
                  >
                    {isSaving ? t("Saving…") : t("Mark sent")}
                  </button>
                </div>
              ) : null}

              {isCancelled ? (
                <button
                  type="button"
                  className="primary-btn stock-product-history-action-btn stock-order-primary-action"
                  onClick={() => handleStatusAction('restore')}
                  disabled={isSaving || !canRestoreStockOrder(order)}
                >
                  {isSaving ? t("Saving…") : t("Restore order")}
                </button>
              ) : null}

              {showReceivingMode ? (
                <LoadingButton
                  type="button"
                  className="stock-product-history-action-btn stock-order-receive-review"
                  loading={isSaving}
                  loadingLabel={t('Receiving...')}
                  disabled={!hasReceiveInput || !workspaceStorageId || isLoadingStorages}
                  onClick={openReceiveConfirm}
                >
                  {hasReceiveInput ? t('Review receive') : t('Review receive — enter quantities')}
                </LoadingButton>
              ) : null}
              </footer>
            </>
          ) : null}
        </aside>
      </div>

      {isReceiveConfirmOpen ? (
        <StockOrderReceiveConfirmModal
          order={order}
          stockItems={stockItems}
          receiveNowByItemId={receiveNowByItemId}
          destinationLabel={(() => {
            const selected = destinationStorages.find((storage) => `${storage.id}` === `${workspaceStorageId}`)
            return selected ? formatReceiveDestinationLabel(selected) : ''
          })()}
          isSaving={isSaving}
          onAddInvoice={() => setInvoicePrompt((current) => current + 1)}
          onClose={() => setIsReceiveConfirmOpen(false)}
          onConfirm={handleConfirmReceive}
        />
      ) : null}
    </OverlayPortal>
  )
}
