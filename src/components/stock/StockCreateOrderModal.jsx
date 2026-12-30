import { useEffect, useMemo, useState } from 'react'
import { useEscapeToClose } from '../../lib/useEscapeToClose'
import { OverlayPortal } from './OverlayPortal'
import {
  buildSupplierOrderGroups,
  computeOrderLineTotal,
  UNASSIGNED_SUPPLIER,
  NO_SUPPLIER_LABEL,
  formatSupplierDisplayName,
} from '../../lib/stockOrderUtils'
import { formatStockPurchasePrice } from '../../lib/stockUtils'
import { formatInventoryUnitLabelForQuantity } from '../../lib/inventoryUnitDisplay'
import { formatPackQuantity, resolveItemPack } from '../../lib/stockPackUnits'
import { t } from '../../i18n/i18n'
import { localizedErrorMessage } from '../../lib/localizedErrorMessage'

const UNDO_TOAST_MS = 6000

function SupplierOrderGroup({
  group,
  onUpdateItemQuantity,
  onRemoveItem,
  onUpdateNotes,
  onUpdateExpectedDeliveryDate,
  onRemoveGroup,
}) {
  const groupKey = group?.groupKey ?? (`${group?.supplier ?? ''}`.trim() || UNASSIGNED_SUPPLIER)
  const supplier = `${group?.supplier ?? ''}`.trim() || UNASSIGNED_SUPPLIER
  const items = Array.isArray(group?.items) ? group.items : []

  const groupTotal = useMemo(() => {
    return items.reduce((sum, item) => sum + computeOrderLineTotal(item.quantity, item.costPrice), 0)
  }, [items])

  if (items.length === 0) {
    return null
  }

  return (
    <section className="stock-create-order-group panel staff-panel">
      <header className="stock-create-order-group-header">
        <div>
          <h4 className="stock-create-order-group-title">{formatSupplierDisplayName(supplier)}</h4>
          <p className="stock-create-order-group-meta">
            {t('{{count}} product', { count: items.length })} · {formatStockPurchasePrice(groupTotal)}
          </p>
        </div>
        <button
          type="button"
          className="ghost-btn stock-create-order-remove-group"
          onClick={() => onRemoveGroup(groupKey, supplier, items.length)}
        >
          {t("Remove supplier")}
        </button>
      </header>

      <ul className="stock-create-order-items">
        {items.map((item) => (
          <li key={item.stockItemId} className="stock-create-order-item">
            <div className="stock-create-order-item-copy">
              <strong>{item.itemName}</strong>
              <span>{t('Need: {{quantity}}', { quantity: formatPackQuantity(item.quantity, item.unit, resolveItemPack(item)) })}
                {Number(item.incomingQuantity) > 0 ? ` · ${t('already coming')} ${formatPackQuantity(item.incomingQuantity, item.unit, resolveItemPack(item))}` : ''}</span>
            </div>
            <div className="stock-create-order-item-controls">
              <label className="stock-create-order-qty-label">
                <span className="sr-only">{t('Quantity for {{name}}', { name: item.itemName })}</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  className="stock-create-order-qty-input"
                  value={item.quantity}
                  onChange={(event) => onUpdateItemQuantity(
                    groupKey,
                    item.stockItemId,
                    event.target.value,
                  )}
                />
              </label>
              <span className="stock-create-order-item-unit">{formatInventoryUnitLabelForQuantity(item.quantity, item.unit) || t('units')}</span>
              <button
                type="button"
                className="icon-btn stock-create-order-remove-item"
                onClick={() => onRemoveItem(groupKey, item.stockItemId, item.itemName)}
                aria-label={t('Remove {{name}}', { name: item.itemName })}
              >
                ✕
              </button>
            </div>
          </li>
        ))}
      </ul>

      <label className="stock-create-order-delivery">
        <span>{t("Expected delivery")}</span>
        <input
          type="date"
          className="stock-order-date-input"
          value={group?.expectedDeliveryDate ?? ''}
          onChange={(event) => onUpdateExpectedDeliveryDate(groupKey, event.target.value)}
        />
      </label>

      <label className="stock-create-order-notes">
        <span>{t("Notes")}</span>
        <textarea
          rows={2}
          value={group?.notes ?? ''}
          placeholder={t("Delivery notes, reference, or instructions")}
          onChange={(event) => onUpdateNotes(groupKey, event.target.value)}
        />
      </label>
    </section>
  )
}

export function StockCreateOrderModal({
  stockItems,
  suppliers = [],
  stockOrders = [],
  initialGroups = null,
  onClose,
  onSubmit,
  isSaving = false,
}) {
  const [groups, setGroups] = useState(() => {
    if (Array.isArray(initialGroups) && initialGroups.length > 0) {
      return initialGroups
    }

    return buildSupplierOrderGroups(stockItems ?? [], suppliers ?? [], stockOrders ?? [])
      .filter((group) => Array.isArray(group?.items) && group.items.length > 0)
      .map((group) => ({
        ...group,
        notes: '',
        expectedDeliveryDate: '',
      }))
  })
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const isBusy = isSaving || isSubmitting

  useEscapeToClose(() => {
    if (!isBusy) onClose?.()
  }, { enabled: !isBusy })

  const handleDismiss = () => {
    if (isBusy) return
    onClose()
  }

  const updateGroup = (groupKey, updater) => {
    setGroups((current) => current.map((group) => (
      (group.groupKey ?? group.supplier) === groupKey ? updater(group) : group
    )))
  }

  const handleUpdateItemQuantity = (groupKey, stockItemId, rawValue) => {
    const quantity = Math.max(0, Number(rawValue) || 0)

    updateGroup(groupKey, (group) => ({
      ...group,
      items: group.items.map((item) => (
        item.stockItemId === stockItemId
          ? {
            ...item,
            quantity,
            totalPrice: computeOrderLineTotal(quantity, item.costPrice),
          }
          : item
      )),
    }))
  }

  const [undoState, setUndoState] = useState(null)

  useEffect(() => {
    if (!undoState) return undefined
    const timer = window.setTimeout(() => setUndoState(null), UNDO_TOAST_MS)
    return () => window.clearTimeout(timer)
  }, [undoState])

  const removeItemNow = (groupKey, stockItemId) => {
    updateGroup(groupKey, (group) => ({
      ...group,
      items: group.items.filter((item) => item.stockItemId !== stockItemId),
    }))

    setGroups((current) => current.filter((group) => group.items.length > 0))
  }

  const removeGroupNow = (groupKey) => {
    setGroups((current) => current.filter((group) => (
      (group.groupKey ?? group.supplier) !== groupKey
    )))
  }

  // Draft only, nothing saved yet: remove immediately, offer Undo.
  const handleRemoveItem = (groupKey, stockItemId, itemName = '') => {
    const name = `${itemName ?? ''}`.trim() || t('this product')
    setUndoState({ message: t('Removed {{name}}', { name }), snapshot: groups })
    removeItemNow(groupKey, stockItemId)
  }

  const handleRemoveGroup = (groupKey, supplierName = '') => {
    const name = `${supplierName ?? ''}`.trim() || t('this supplier')
    setUndoState({ message: t('Removed {{name}}', { name }), snapshot: groups })
    removeGroupNow(groupKey)
  }

  const handleUndo = () => {
    if (!undoState) return
    setGroups(undoState.snapshot)
    setUndoState(null)
  }

  const handleUpdateNotes = (groupKey, notes) => {
    updateGroup(groupKey, (group) => ({ ...group, notes }))
  }

  const handleUpdateExpectedDeliveryDate = (groupKey, expectedDeliveryDate) => {
    updateGroup(groupKey, (group) => ({ ...group, expectedDeliveryDate }))
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (isBusy) return
    setError('')

    const validGroups = groups
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => item.quantity > 0),
      }))
      .filter((group) => group.items.length > 0)

    if (validGroups.length === 0) {
      setError(t('No products selected for ordering.'))
      return
    }

    setIsSubmitting(true)
    // Let the loading overlay paint before the create work starts, so
    // the app never looks frozen on the button (Platon 2026-12-30).
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))

    try {
      await onSubmit(validGroups)
      onClose()
    } catch (submitError) {
      setError(localizedErrorMessage(submitError, t("Unable to create orders right now.")))
    } finally {
      setIsSubmitting(false)
    }
  }

  const orderCount = groups.filter((group) => group.items.some((item) => item.quantity > 0)).length

  return (
    <OverlayPortal>
    <div className="employee-modal-backdrop task-modal-backdrop stock-create-order-backdrop stock-overlay">
      <form
        className="employee-modal stock-create-order-modal task-form-modal is-responsive-sheet"
        onClick={(event) => event.stopPropagation()}
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="stock-create-order-title"
        aria-busy={isBusy}
      >
        <header className="stock-create-order-header">
          <div>
            <p className="stock-create-order-eyebrow">{t("Purchase order")}</p>
            <h3 id="stock-create-order-title">{t("Create supplier orders")}</h3>
            <p className="stock-create-order-subtitle">
              {t("Products below need reordering, grouped by supplier.")}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn stock-create-order-close"
            onClick={handleDismiss}
            disabled={isBusy}
            aria-label={t("Close create order")}
          >
            ✕
          </button>
        </header>

        <div className="stock-create-order-body">
          {error ? <div className="staff-status-banner">{error}</div> : null}

          {groups.length === 0 ? (
            <div className="stock-empty-state panel staff-panel">
              <h4>{t("Nothing to order right now")}</h4>
              <p>{t("Everything below its target is already on an order, or above its target.")}</p>
            </div>
          ) : (
            groups.map((group) => (
              <SupplierOrderGroup
                key={`${group?.groupKey ?? group?.supplier ?? UNASSIGNED_SUPPLIER}-${group?.items?.[0]?.stockItemId ?? 'group'}`}
                group={group}
                onUpdateItemQuantity={handleUpdateItemQuantity}
                onRemoveItem={handleRemoveItem}
                onUpdateNotes={handleUpdateNotes}
                onUpdateExpectedDeliveryDate={handleUpdateExpectedDeliveryDate}
                onRemoveGroup={handleRemoveGroup}
              />
            ))
          )}

          {groups.some((group) => group.supplier === UNASSIGNED_SUPPLIER) ? (
            <p className="stock-create-order-hint">
              {t('Products without a supplier, or whose supplier is inactive, are grouped under “{{label}}”.', { label: t(NO_SUPPLIER_LABEL) })}
            </p>
          ) : null}
        </div>

        <footer className="stock-create-order-footer">
          <button type="button" className="ghost-btn" onClick={handleDismiss} disabled={isBusy}>
            {t("Cancel")}
          </button>
          <button
            type="submit"
            className="primary-btn"
            disabled={isBusy || orderCount === 0}
          >
            {isBusy
              ? t("Creating…")
              : t("Create {{count}} order", { count: orderCount })}
          </button>
        </footer>
      </form>
      {isBusy ? (
        <div className="stock-create-order-loading" role="status" aria-live="polite">
          <span className="stock-create-order-spinner" aria-hidden="true" />
          <p>{t("Creating your orders…")}</p>
        </div>
      ) : null}
      {undoState ? (
        <div className="stock-create-order-undo-toast" role="status" onClick={(event) => event.stopPropagation()}>
          <span>{undoState.message}</span>
          <button type="button" className="ghost-btn" onClick={handleUndo}>{t("Undo")}</button>
        </div>
      ) : null}
    </div>
    </OverlayPortal>
  )
}
