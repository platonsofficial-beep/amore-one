import { useEffect, useMemo, useState } from 'react'
import { parseStorageParInput } from '../../lib/stockStoragePar'
import { listWorkspaceStorages } from '../../services/workspaceStorageService'
import { findWorkspaceStorageForLocation } from '../../services/stockItemStorageParService'
import { useEscapeToClose } from '../../lib/useEscapeToClose'
import {
  PRODUCT_METADATA_LIMITS,
  STOCK_CATEGORIES,
  STOCK_UNIT_CUSTOM_VALUE,
  buildEmptyStockItemForm,
  getDefaultLocationForCategory,
  getDefaultUnitForCategory,
  getStockTypeOptionsForCategory,
  getStockUnitPresetsForCategory,
  normalizeStockCategory,
  resolveStockFormUnit,
  stockFormToPayload,
  stockItemToForm,
  validateStockItemForm,
} from '../../lib/stockCatalog'
import { buildStockItemSupplierOptions, normalizeSupplierName } from '../../lib/stockSupplierUtils'
import { buildProductDisplayName } from '../../lib/stockProductIdentity'
import { WorkspaceStorageSelector } from './WorkspaceStorageSelector'
import './stockQuickTake.css'
import { formatQuantityWithUnit, isStockPackSchemaAvailable, normalizeUnitsPerPack } from '../../lib/stockPackUnits'
import { t } from '../../i18n/i18n'
import { localizedErrorMessage } from '../../lib/localizedErrorMessage'
import { translateStockCatalogTerm, translateStockPlaceName } from '../../lib/stockLabels'

import { OneSelect } from '../OneSelect'
function StockFormSection({ title, children }) {
  return (
    <section className="stock-form-section">
      <h4 className="stock-form-section-title">{title}</h4>
      <div className="stock-form-section-body">{children}</div>
    </section>
  )
}

export function StockItemFormModal({
  initialItem,
  initialForm = null,
  onClose,
  onSubmit,
  isSaving,
  workspaceId = '',
  isWorkspaceReady = false,
  workspaceSetupMessage = '',
  suppliers = [],
  canManage = false,
  onOpenAddSupplier,
  supplierPrefill = '',
  onSupplierPrefillApplied,
}) {
  const isEditing = Boolean(initialItem?.id)
  const isDuplicating = Boolean(initialForm && !initialItem?.id)
  const [form, setForm] = useState(() => {
    if (initialItem?.id) return stockItemToForm(initialItem)
    if (initialForm) return initialForm
    return buildEmptyStockItemForm()
  })
  const [storagePar, setStoragePar] = useState('')
  const [workspaceStorages, setWorkspaceStorages] = useState([])
  const [error, setError] = useState('')

  useEscapeToClose(() => {
    if (!isSaving) onClose?.()
  })

  useEffect(() => {
    if (isEditing) return undefined
    const workspaceKey = `${workspaceId ?? ''}`.trim()
    if (!workspaceKey) return undefined
    let cancelled = false
    listWorkspaceStorages(workspaceKey)
      .then((rows) => {
        if (!cancelled) setWorkspaceStorages(Array.isArray(rows) ? rows : [])
      })
      .catch(() => {
        if (!cancelled) setWorkspaceStorages([])
      })
    return () => {
      cancelled = true
    }
  }, [isEditing, workspaceId])

  const parStorageLabel = useMemo(() => {
    const key = `${form.storageLocation ?? ''}`.trim()
    const match = findWorkspaceStorageForLocation(workspaceStorages, key)
    return translateStockPlaceName(`${match?.name ?? ''}`.trim() || key) || t('default storage')
  }, [form.storageLocation, workspaceStorages])

  useEffect(() => {
    if (!supplierPrefill) return
    const nextSupplier = normalizeSupplierName(supplierPrefill)
    if (!nextSupplier) return
    setForm((current) => ({ ...current, supplier: nextSupplier }))
    onSupplierPrefillApplied?.()
  }, [supplierPrefill, onSupplierPrefillApplied])

  const supplierOptions = useMemo(
    () => buildStockItemSupplierOptions(suppliers, form.supplier),
    [suppliers, form.supplier],
  )

  const hasInactiveSupplierSelected = useMemo(
    () => supplierOptions.some((option) => option.disabled && option.value === form.supplier),
    [supplierOptions, form.supplier],
  )

  const typeOptions = useMemo(
    () => (form.category ? getStockTypeOptionsForCategory(form.category) : []),
    [form.category],
  )

  useEffect(() => {
    if (initialItem?.id) {
      setForm(stockItemToForm(initialItem))
      setStoragePar('')
      setError('')
      return
    }
    if (initialForm) {
      setForm(initialForm)
      setStoragePar('')
      setError('')
      return
    }
    setForm(buildEmptyStockItemForm())
    setStoragePar('')
    setError('')
  }, [initialItem, initialForm])

  const unitPresets = useMemo(
    () => getStockUnitPresetsForCategory(form.category),
    [form.category],
  )

  const handleCategoryChange = (category) => {
    if (!`${category ?? ''}`.trim()) {
      setForm((current) => ({
        ...current,
        category: '',
        itemType: '',
        storageLocation: '',
        unitPreset: '',
        customUnit: '',
      }))
      return
    }

    const normalizedCategory = normalizeStockCategory(category)

    setForm((current) => ({
      ...current,
      category: normalizedCategory,
      // No silent default: the first option (Beverages→Beer,
      // Meat and Seafood→Beef) is wrong for most products, e.g. a soft
      // drink or shrimp. The select stays on "Choose a subcategory"
      // and validation requires an explicit choice.
      itemType: '',
      storageLocation: getDefaultLocationForCategory(normalizedCategory),
      unitPreset: getDefaultUnitForCategory(normalizedCategory),
      customUnit: '',
    }))
  }

  const handleSubmit = async (event) => {
    event.preventDefault()

    if (isSaving) return

    if (!isWorkspaceReady || !`${workspaceId ?? ''}`.trim()) {
      setError(localizedErrorMessage(workspaceSetupMessage, t("Workspace is still loading. Please wait a moment and try again."), { log: false }))
      return
    }

    const validationError = validateStockItemForm(form)
    if (validationError) {
      setError(localizedErrorMessage(validationError, t("Unable to save this item right now. Please try again."), { log: false }))
      return
    }

    if (!isEditing) {
      const parsedPar = parseStorageParInput(storagePar)
      if (!parsedPar.ok) {
        setError(parsedPar.error)
        return
      }
    }

    const inactiveSupplierSelected = supplierOptions.some(
      (option) => option.disabled && option.value === normalizeSupplierName(form.supplier),
    )
    if (inactiveSupplierSelected) {
      setError(t('Select an active supplier before saving.'))
      return
    }

    try {
      setError('')
      await onSubmit(stockFormToPayload(form), {
        storagePar: isEditing ? '' : storagePar,
      })
      onClose()
    } catch (submitError) {
      setError(localizedErrorMessage(submitError, t("Unable to save this item right now. Please try again.")))
    }
  }

  const resolvedUnit = resolveStockFormUnit(form)
  const cardTitle = buildProductDisplayName({
    brand: form.brand,
    name: form.name,
    size: form.size,
  })
  const storedProductName = `${form.name ?? ''}`.trim()

  return (
    <div className="employee-modal-backdrop task-modal-backdrop">
      <div
        className="employee-modal stock-item-form-modal task-form-modal is-responsive-sheet"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="stock-item-form-title"
      >
        <div className="stock-item-form-header">
          <div>
            <p className="eyebrow">{t("Stock")}</p>
            <h3 id="stock-item-form-title">
              {isEditing ? t("Edit Stock Item") : isDuplicating ? t("Duplicate Stock Item") : t("New Stock Item")}
            </h3>
            <p className="stock-item-form-subtitle">
              {isEditing
                ? t("Update product details and stock levels.")
                : isDuplicating
                  ? t("Create a similar product. Update the name and starting quantity.")
                  : t("Add a product to your inventory.")}
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t("Close")}>✕</button>
        </div>

        <form className="stock-item-form" onSubmit={handleSubmit}>
          <div className="stock-item-form-scroll">
            {!isWorkspaceReady && workspaceSetupMessage ? (
              <div className="staff-status-banner">{workspaceSetupMessage}</div>
            ) : null}

            <StockFormSection title={t("Identity")}>
              <label className="stock-form-field stock-form-field-full">
                <span>{t("Product Name")}</span>
                <input
                  type="text"
                  value={form.name}
                  onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                  placeholder={t("e.g. Belvedere Vodka")}
                  autoFocus
                />
                {cardTitle && cardTitle !== storedProductName ? (
                  <p className="stock-item-form-shown-as">{t('Shown on cards as {{title}}', { title: cardTitle })}</p>
                ) : null}
              </label>

              <label className="stock-form-field stock-form-field-full">
                <span>{t("Brand (optional)")}</span>
                <input
                  type="text"
                  value={form.brand ?? ''}
                  maxLength={PRODUCT_METADATA_LIMITS.brand}
                  onChange={(event) => setForm((current) => ({ ...current, brand: event.target.value }))}
                  placeholder={t("e.g. Belvedere")}
                />
              </label>

              <div className="stock-form-row">
                <label className="stock-form-field">
                  <span>{t("Category")}</span>
                  <OneSelect
                    value={form.category}
                    onChange={(event) => handleCategoryChange(event.target.value)}
                  >
                    <option value="">{t("Choose a category")}</option>
                    {STOCK_CATEGORIES.map((category) => (
                      <option key={category} value={category}>{translateStockCatalogTerm(category)}</option>
                    ))}
                  </OneSelect>
                </label>

                <label className="stock-form-field">
                  <span>{t("Subcategory")}</span>
                  <OneSelect
                    value={form.itemType}
                    onChange={(event) => setForm((current) => ({ ...current, itemType: event.target.value }))}
                    disabled={!form.category}
                    required
                  >
                    <option value="">{t("Choose a subcategory")}</option>
                    {typeOptions.map((type) => (
                      <option key={type} value={type}>{translateStockCatalogTerm(type)}</option>
                    ))}
                  </OneSelect>
                </label>
              </div>
            </StockFormSection>

            <StockFormSection title={t("Inventory")}>
              <div className="stock-form-field stock-form-field-full">
                <span>{t("Inventory Unit")}</span>
                <div className="stock-unit-preset-grid" role="group" aria-label={t("Inventory unit presets")}>
                  {unitPresets.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className={`stock-unit-preset${form.unitPreset === preset ? ' active' : ''}`}
                      onClick={() => setForm((current) => ({
                        ...current,
                        unitPreset: preset,
                        customUnit: '',
                      }))}
                    >
                      {translateStockCatalogTerm(preset)}
                    </button>
                  ))}
                </div>
              </div>

              {form.unitPreset === STOCK_UNIT_CUSTOM_VALUE && form.customUnit ? (
                <p className="stock-unit-selected">
                  {t('Current: {{unit}}. Select a physical unit above to update.', { unit: form.customUnit })}{' '}
                  {t('Size belongs in Size; packaging belongs in Packaging Note.')}
                </p>
              ) : (
                <p className="stock-unit-selected">{t('Selected: {{unit}}', { unit: translateStockCatalogTerm(resolvedUnit) || '—' })}</p>
              )}

              <label className="stock-form-field stock-form-field-full">
                <span>{t("Size (optional)")}</span>
                <input
                  type="text"
                  value={form.size ?? ''}
                  maxLength={PRODUCT_METADATA_LIMITS.size}
                  onChange={(event) => setForm((current) => ({ ...current, size: event.target.value }))}
                  placeholder={t("e.g. 700 ml, 1 L, 250 ml")}
                />
              </label>

              <label className="stock-form-field stock-form-field-full">
                <span>{t("Packaging note (optional)")}</span>
                <input
                  type="text"
                  value={form.packagingNote ?? ''}
                  maxLength={240}
                  onChange={(event) => setForm((current) => ({
                    ...current,
                    packagingNote: event.target.value,
                  }))}
                  placeholder={t("e.g. Usually supplied in cases")}
                />
              </label>

              {isStockPackSchemaAvailable() ? (
                <div className="stock-form-field stock-form-field-full stock-pack-size-field">
                  <span>{t("Pack size (optional)")}</span>
                  <div className="stock-pack-size-row">
                    <span className="stock-pack-size-prefix">1</span>
                    <input
                      type="text"
                      aria-label={t("Pack name")}
                      value={form.packUnit ?? ''}
                      maxLength={40}
                      onChange={(event) => setForm((current) => ({ ...current, packUnit: event.target.value }))}
                      placeholder={t("Case")}
                    />
                    <span className="stock-pack-size-prefix">=</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label={t("Units in one pack")}
                      value={form.unitsPerPack ?? ''}
                      onChange={(event) => setForm((current) => ({ ...current, unitsPerPack: event.target.value }))}
                      placeholder="6"
                    />
                    <span className="stock-pack-size-unit">{resolvedUnit ? formatQuantityWithUnit(2, resolvedUnit).replace(/^2 /, '') : t('units')}</span>
                  </div>
                  <small className="stock-pack-size-hint">
                    {`${form.packUnit ?? ''}`.trim() && normalizeUnitsPerPack(form.unitsPerPack)
                      ? t('Staff can take whole {{pack}}. Stock is still kept in {{unit}}.', {
                        pack: formatQuantityWithUnit(2, `${form.packUnit}`.trim()).replace(/^2 /, ''),
                        unit: resolvedUnit ? formatQuantityWithUnit(2, resolvedUnit).replace(/^2 /, '') : t('units'),
                      })
                      : t("Lets staff take whole cases. Stock is still kept in the unit above.")}
                  </small>
                </div>
              ) : null}

              <label className="stock-form-field stock-form-field-full">
                <span>{t("Barcode (optional)")}</span>
                <input
                  type="text"
                  value={form.barcode ?? ''}
                  maxLength={PRODUCT_METADATA_LIMITS.barcode}
                  onChange={(event) => setForm((current) => ({ ...current, barcode: event.target.value }))}
                  placeholder={t("Optional product barcode")}
                />
              </label>
            </StockFormSection>

            <StockFormSection title={t("Purchasing")}>
              <div className="stock-form-field stock-form-field-full stock-supplier-field">
                <span>{t("Supplier")}</span>
                <div className="stock-supplier-field-row">
                  <OneSelect
                    className="stock-supplier-select"
                    value={form.supplier}
                    onChange={(event) => setForm((current) => ({
                      ...current,
                      supplier: normalizeSupplierName(event.target.value),
                    }))}
                    aria-describedby={hasInactiveSupplierSelected ? 'stock-supplier-inactive-note' : undefined}
                  >
                    {supplierOptions.map((option) => (
                      <option
                        key={option.value || 'no-supplier'}
                        value={option.value}
                        disabled={option.disabled}
                      >
                        {option.label}
                      </option>
                    ))}
                  </OneSelect>
                  {canManage ? (
                    <button
                      type="button"
                      className="ghost-btn stock-add-supplier-btn"
                      onClick={onOpenAddSupplier}
                      disabled={isSaving}
                    >
                      {t('+ Add supplier')}
                    </button>
                  ) : null}
                </div>
                {hasInactiveSupplierSelected ? (
                  <p id="stock-supplier-inactive-note" className="stock-supplier-field-note">
                    {t("Current supplier is inactive or not in the directory. Select an active supplier to update.")}
                  </p>
                ) : null}
              </div>

              <label className="stock-form-field stock-form-field-full">
                <span>{t('Purchase price (€ per unit)')}</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.purchasePrice}
                  onChange={(event) => setForm((current) => ({ ...current, purchasePrice: event.target.value }))}
                  placeholder="0.00"
                />
              </label>
            </StockFormSection>

            <StockFormSection title={t("Storage")}>
              <div className="stock-form-field stock-form-field-full">
                <span>{t("Default Storage")}</span>
                <WorkspaceStorageSelector
                  workspaceId={workspaceId}
                  value={form.storageLocation}
                  variant="grid"
                  disabled={isSaving}
                  onChange={(locationKey) => setForm((current) => ({
                    ...current,
                    storageLocation: locationKey,
                  }))}
                />
              </div>

              {!isEditing ? (
                <label className="stock-form-field stock-form-field-full">
                  <span>{t('Par in {{place}}', { place: parStorageLabel })}</span>
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    inputMode="decimal"
                    value={storagePar}
                    onChange={(event) => setStoragePar(event.target.value)}
                    placeholder={t("Optional")}
                    data-testid="stock-item-default-storage-par"
                  />
                </label>
              ) : null}

              <div className="stock-form-row">
                <label className="stock-form-field">
                  <span>{t("Minimum")}</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={form.minimumQuantity}
                    onChange={(event) => setForm((current) => ({ ...current, minimumQuantity: event.target.value }))}
                    placeholder="0"
                  />
                </label>

                <label className="stock-form-field">
                  <span>{t("Target")}</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={form.targetQuantity}
                    onChange={(event) => setForm((current) => ({ ...current, targetQuantity: event.target.value }))}
                    placeholder={t("Par level")}
                  />
                </label>
              </div>
              <p className="stock-form-opening-hint" data-testid="stock-opening-quantity-hint">
                {t("Opening stock is set by receiving or counting a storage.")}
              </p>
            </StockFormSection>

            {error ? <div className="staff-status-banner">{error}</div> : null}
          </div>

          <div className="stock-item-form-footer">
            <button type="button" className="ghost-btn stock-item-form-cancel" onClick={onClose}>
              {t("Cancel")}
            </button>
            <button type="submit" className="primary-btn stock-item-form-submit" disabled={isSaving || !isWorkspaceReady}>
              {isSaving ? t('Saving…') : isEditing ? t("Save changes") : isDuplicating ? t("Create duplicate") : t("+ Create stock item")}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
