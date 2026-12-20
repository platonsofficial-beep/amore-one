/**
 * P8.30.2–P8.30.7 — Storage detail products + action launches.
 *
 * Shows products with quantity in THIS storage only.
 * Fast Count / Receive / Transfer / Adjustment reuse existing engines.
 * Reuses StockProductHistoryDrawer for product detail — no forked drawer.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { buildProductDisplayNameFromItem, formatProductSizeDetail } from '../../lib/stockProductIdentity'
import {
  STORAGE_PAR_LABEL,
  STORAGE_PAR_UNAVAILABLE_MESSAGE,
  isBelowStoragePar,
  normalizeStorageParQuantity,
  parseStorageParInput,
  storageParShort,
} from '../../lib/stockStoragePar'
import { canSubmitStaffShelfCount } from '../../lib/permissions'
import { formatStockInventoryValue, formatStockQuantity } from '../../lib/stockUtils'
import {
  STOCK_STORAGE_PRODUCT_SORT_OPTIONS,
  filterStorageProductRows,
  getWorkspaceStorageProducts,
  sortStorageProductRows,
} from '../../services/stockStorageCenterService'
import {
  clearStockItemStoragePar,
  setStockItemStoragePar,
} from '../../services/stockItemStorageParService'
import {
  findOpenCountForStorage,
  startStorageFastCountSession,
} from '../../services/stockStorageFastCountService'
import { listInventoryCountHomeSessions } from '../../services/inventoryCountService'
import { useEscapeToClose } from '../../lib/useEscapeToClose'
import { StaffShelfCountSheet } from './StaffShelfCountSheet'
import {
  takeFromSupplyStorage,
  transferStockBetweenLocations,
} from '../../services/stockMutationService'
import { StockProductHistoryDrawer } from './StockProductHistoryDrawer'
import { StockStorageDetailActionBar } from './StockStorageDetailActionBar'
import { StockMovementModal } from './StockMovementModal'
import { StockStorageReceiveProductPicker } from './StockStorageReceiveProductPicker'
import { StockTransferModal } from './StockTransferModal'
import { StockSupplyRefillSheet } from './StockSupplyRefillSheet'
import {
  STAFF_REFILL_BLOCKED_MESSAGE,
  TAKE_FROM_SUPPLY_LABEL,
} from '../../lib/stockSupplyRefill'
import { t } from '../../i18n/i18n'
import { localizedErrorMessage } from '../../lib/localizedErrorMessage'
import { translateStockCatalogTerm, translateStockPlaceName } from '../../lib/stockLabels'

function escapeParItemSelector(value) {
  const text = `${value ?? ''}`
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(text)
  return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

function readNextStorageParItemId(currentItemId) {
  const inputs = [...document.querySelectorAll('[data-storage-par-input="true"]')]
  const index = inputs.findIndex((node) => node.getAttribute('data-par-item-id') === `${currentItemId}`)
  if (index < 0) return ''
  return `${inputs[index + 1]?.getAttribute('data-par-item-id') ?? ''}`
}

function formatStorageShort(shortQuantity, unit) {
  if (shortQuantity == null || Number(shortQuantity) === 0) return '—'
  return formatStockQuantity(shortQuantity, unit)
}

/**
 * @param {{
 *   row: object,
 *   disabled?: boolean,
 *   onCommit?: (row: object, parsed: { clear: boolean, value: number|null }, meta?: { nextItemId?: string }) => {t("Promise")}<void>,
 *   onFocusItem?: (stockItemId: string) => void,
 * }} props
 */
function StorageParEditor({ row, disabled = false, onCommit, onFocusItem }) {
  const [draft, setDraft] = useState(row.parQuantity == null ? '' : `${row.parQuantity}`)
  const [error, setError] = useState('')
  const lastCommitted = useRef(row.parQuantity ?? null)
  const commitLock = useRef(false)

  useEffect(() => {
    const parQuantity = row.parQuantity == null ? null : row.parQuantity
    lastCommitted.current = parQuantity
    setDraft(parQuantity == null ? '' : `${parQuantity}`)
  }, [row.stockItemId, row.parQuantity])

  const commit = async (raw, { nextItemId = '' } = {}) => {
    const parsed = parseStorageParInput(raw)
    if (!parsed.ok) {
      setError(parsed.error)
      return
    }
    const nextValue = parsed.clear ? null : parsed.value
    if (Object.is(nextValue, lastCommitted.current)) {
      setError('')
      if (nextItemId) onFocusItem?.(nextItemId)
      return
    }
    if (commitLock.current) return
    commitLock.current = true
    try {
      setError('')
      await onCommit?.(row, parsed, { nextItemId })
      lastCommitted.current = nextValue
    } catch (commitError) {
      setError(localizedErrorMessage(commitError, t("Unable to save the shelf par.")))
    } finally {
      commitLock.current = false
    }
  }

  return (
    <div className="stock-storage-par-field">
      <span>{t("Par")}</span>
      <div className="stock-storage-par-edit">
        <input
          className="stock-storage-par-input"
          data-storage-par-input="true"
          data-par-item-id={row.stockItemId}
          inputMode="decimal"
          aria-label={t('{{label}} for {{name}}', { label: t(STORAGE_PAR_LABEL), name: row.name || t('product') })}
          value={draft}
          disabled={disabled}
          placeholder={t("Not tracked")}
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => {
            setDraft(event.target.value)
            if (error) setError('')
          }}
          onBlur={(event) => {
            if (commitLock.current) return
            void commit(event.target.value)
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            const nextItemId = readNextStorageParItemId(row.stockItemId)
            void commit(event.currentTarget.value, { nextItemId })
          }}
        />
        <button
          type="button"
          className="stock-storage-par-clear"
          data-action="clear-par"
          disabled={disabled || row.parQuantity == null}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            setDraft('')
            void commit('')
          }}
        >
          {t("Clear")}
        </button>
      </div>
      {error ? (
        <span className="stock-storage-par-error" role="alert">{error}</span>
      ) : null}
    </div>
  )
}

/**
 * @param {{
 *   row: object,
 *   canManage?: boolean,
 *   showPar?: boolean,
 *   parBusy?: boolean,
 *   menuOpen?: boolean,
 *   onOpenDetails?: (row: object) => void,
 *   onToggleMenu?: (row: object, anchorEl: HTMLElement|null) => void,
 *   onMenuAction?: (actionId: string, row: object) => void,
 *   onCommitPar?: (row: object, parsed: { clear: boolean, value: number|null }, meta?: { nextItemId?: string }) => {t("Promise")}<void>,
 *   onFocusParItem?: (stockItemId: string) => void,
 * }} props
 */
function StorageProductRow({
  row,
  canManage = false,
  showPar = false,
  parBusy = false,
  menuOpen = false,
  onOpenDetails,
  onToggleMenu,
  onMenuAction,
  onCommitPar,
  onFocusParItem,
}) {
  const sizeDetail = formatProductSizeDetail(row)
  return (
    <div
      className={`stock-storage-product-row-wrap${row.active ? '' : ' is-inactive'}${menuOpen ? ' is-menu-open' : ''}`}
      data-stock-item-id={row.stockItemId}
    >
      <button
        type="button"
        className="stock-storage-product-row"
        onClick={() => onOpenDetails?.(row)}
      >
        <div className="stock-storage-product-row-main">
          <strong className="stock-storage-product-name">{buildProductDisplayNameFromItem(row)}</strong>
          {sizeDetail ? <span className="stock-item-size-detail">{sizeDetail}</span> : null}
          <span className="stock-storage-product-category">{translateStockCatalogTerm(row.category || 'Other')}</span>
        </div>
        <div className="stock-storage-product-row-meta">
          <span className="stock-storage-product-qty">
            {formatStockQuantity(row.quantity, row.unit)}
          </span>
          <span className={`stock-storage-product-badge tone-${row.active ? 'active' : 'inactive'}`}>
            {row.active ? t("Active") : t("Inactive")}
          </span>
        </div>
      </button>
      <button
        type="button"
        className={`ghost-btn stock-storage-product-more-btn${menuOpen ? ' is-open' : ''}`}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        aria-label={t('More actions for {{name}}', { name: buildProductDisplayNameFromItem(row) })}
        data-storage-product-menu-trigger="true"
        onClick={(event) => {
          event.stopPropagation()
          onToggleMenu?.(row, event.currentTarget)
        }}
      >
        ⋯
      </button>
      {menuOpen ? (
        <div
          className="stock-storage-product-menu"
          role="menu"
          aria-label={t('Actions for {{name}}', { name: buildProductDisplayNameFromItem(row) })}
          data-testid="stock-storage-product-menu"
        >
          <button
            type="button"
            role="menuitem"
            className="stock-storage-product-menu-item"
            data-menu-action="view_details"
            onClick={() => onOpenDetails?.(row)}
          >
            {t("View Details")}
          </button>
          {canManage ? (
            <>
              <button
                type="button"
                role="menuitem"
                className="stock-storage-product-menu-item"
                data-menu-action="receive"
                onClick={() => onMenuAction?.('receive', row)}
              >
                {t("Receive")}
              </button>
              <button
                type="button"
                role="menuitem"
                className="stock-storage-product-menu-item"
                data-menu-action="transfer"
                onClick={() => onMenuAction?.('transfer', row)}
              >
                {t("Transfer")}
              </button>
              <button
                type="button"
                role="menuitem"
                className="stock-storage-product-menu-item"
                data-menu-action="adjustment"
                onClick={() => onMenuAction?.('adjustment', row)}
              >
                {t("Adjustment")}
              </button>
              <button
                type="button"
                role="menuitem"
                className="stock-storage-product-menu-item"
                data-menu-action="waste"
                onClick={() => onMenuAction?.('waste', row)}
              >
                {t("Waste")}
              </button>
              <button
                type="button"
                role="menuitem"
                className="stock-storage-product-menu-item"
                data-menu-action="fast_count"
                onClick={() => onMenuAction?.('fast_count', row)}
              >
                {t("Fast Count")}
              </button>
            </>
          ) : null}
        </div>
      ) : null}
      {showPar ? (
        <div
          className={`stock-storage-product-par${isBelowStoragePar(row.parQuantity, row.quantity) ? ' is-below-par' : ''}`}
          data-testid="storage-par-line"
        >
          <div className="stock-storage-par-readout">
            <span>{t("On hand")}</span>
            <strong>{formatStockQuantity(row.quantity, row.unit)}</strong>
          </div>
          {canManage ? (
            <StorageParEditor
              row={row}
              disabled={parBusy}
              onCommit={onCommitPar}
              onFocusItem={onFocusParItem}
            />
          ) : (
            <div className="stock-storage-par-readout">
              <span>{t("Par")}</span>
              <strong>{row.parQuantity == null ? '—' : formatStockQuantity(row.parQuantity, row.unit)}</strong>
            </div>
          )}
          <div className="stock-storage-par-readout">
            <span>{t("Short")}</span>
            <strong data-testid="storage-par-short">{formatStorageShort(row.shortQuantity, row.unit)}</strong>
          </div>
        </div>
      ) : null}
    </div>
  )
}

/**
 * @param {{
 *   workspaceId?: string,
 *   storage: object,
 *   searchTerm?: string,
 *   role?: string,
 *   canManage?: boolean,
 *   onBack?: () => void,
 *   onOpenActiveCountSession?: (sessionId: string) => void,
 *   onStartFastCount?: (storage: object) => void|Promise<void>,
 *   onReceive?: (storage: object) => void,
 *   onRecordReceive?: (payload: object) => void|Promise<void>,
 *   onTransfer?: (storage: object) => void,
 *   onRecordTransfer?: (payload: object) => void|Promise<void>,
 *   onAdjustment?: (storage: object) => void,
 *   onRecordAdjustment?: (payload: object) => void|Promise<void>,
 *   onRecordWaste?: (payload: object) => void|Promise<void>,
 *   onRename?: (storage: object) => void,
 *   isSavingReceive?: boolean,
 *   isSavingTransfer?: boolean,
 *   isSavingAdjustment?: boolean,
 *   onSupplyRefillComplete?: () => void|Promise<void>,
 *   loadProducts?: typeof getWorkspaceStorageProducts,
 *   startFastCountSession?: typeof startStorageFastCountSession,
 *   loadCountHome?: typeof listInventoryCountHomeSessions,
 * }} props
 */
export function StockStorageDetailWorkspace({
  workspaceId = '',
  storage,
  searchTerm = '',
  role = '',
  canManage = false,
  onBack,
  onOpenActiveCountSession,
  onStartFastCount,
  onReceive,
  onRecordReceive,
  onTransfer,
  onRecordTransfer,
  onAdjustment,
  onRecordAdjustment,
  onRecordWaste,
  onRename,
  isSavingReceive = false,
  isSavingTransfer = false,
  isSavingAdjustment = false,
  onSupplyRefillComplete,
  loadProducts = getWorkspaceStorageProducts,
  startFastCountSession = startStorageFastCountSession,
  loadCountHome = listInventoryCountHomeSessions,
  saveStoragePar = setStockItemStoragePar,
  clearStoragePar = clearStockItemStoragePar,
  timeZone = '',
} = {}) {
  const allowShelfCount = canSubmitStaffShelfCount(role)
  const [status, setStatus] = useState(/** @type {'loading'|'ready'|'empty'|'error'} */ ('loading'))
  const [errorMessage, setErrorMessage] = useState('')
  const [payload, setPayload] = useState(/** @type {Awaited<ReturnType<typeof getWorkspaceStorageProducts>>|null} */ (null))
  const [sortKey, setSortKey] = useState('name-asc')
  const [historyItem, setHistoryItem] = useState(/** @type {object|null} */ (null))
  const [reloadToken, setReloadToken] = useState(0)
  const [openMenuItemId, setOpenMenuItemId] = useState(/** @type {string|null} */ (null))
  const [isLaunchingFastCount, setIsLaunchingFastCount] = useState(false)
  const [fastCountConfirmOpen, setFastCountConfirmOpen] = useState(false)
  const [fastCountError, setFastCountError] = useState('')
  const [shelfCountOpen, setShelfCountOpen] = useState(false)
  const [receivePickerOpen, setReceivePickerOpen] = useState(false)
  const [receiveRow, setReceiveRow] = useState(/** @type {object|null} */ (null))
  const [transferPickerOpen, setTransferPickerOpen] = useState(false)
  const [transferRow, setTransferRow] = useState(/** @type {object|null} */ (null))
  const [adjustmentPickerOpen, setAdjustmentPickerOpen] = useState(false)
  const [adjustmentRow, setAdjustmentRow] = useState(/** @type {object|null} */ (null))
  const [wastePickerOpen, setWastePickerOpen] = useState(false)
  const [wasteRow, setWasteRow] = useState(/** @type {object|null} */ (null))
  const [belowParOnly, setBelowParOnly] = useState(false)
  const [refillOpen, setRefillOpen] = useState(false)
  const [parBusy, setParBusy] = useState(false)
  const [parError, setParError] = useState('')
  const [parFocusRequest, setParFocusRequest] = useState(0)
  const listRef = useRef(/** @type {HTMLDivElement|null} */ (null))
  const pendingParFocusIdRef = useRef('')
  const fastCountRequestIdRef = useRef(0)

  const storageId = `${storage?.id ?? ''}`.trim()
  const staffTakeOpen = !canManage && storage?.isSupply !== true
  // No probe call on open. A blocked or missing take shows its reason when it is tried.
  const staffTakeReady = staffTakeOpen

  const storageTitle = translateStockPlaceName(storage?.name || storage?.locationKey || 'Storage')

  const requestParFocus = (stockItemId) => {
    const itemId = `${stockItemId ?? ''}`.trim()
    if (!itemId) return
    pendingParFocusIdRef.current = itemId
    setParFocusRequest((current) => current + 1)
  }

  useEffect(() => {
    if (parBusy) return
    const itemId = pendingParFocusIdRef.current
    if (!itemId) return
    const input = listRef.current?.querySelector(
      `[data-storage-par-input="true"][data-par-item-id="${escapeParItemSelector(itemId)}"]`,
    )
    if (!(input instanceof HTMLInputElement) || input.disabled) {
      if (!parBusy) pendingParFocusIdRef.current = ''
      return
    }
    pendingParFocusIdRef.current = ''
    input.focus()
  }, [parBusy, parFocusRequest, payload])

  useEffect(() => {
    let cancelled = false
    const workspaceKey = `${workspaceId ?? ''}`.trim()

    if (!workspaceKey || !storageId) {
      setStatus('empty')
      setPayload(null)
      setErrorMessage('')
      return undefined
    }

    setStatus('loading')
    setErrorMessage('')

    ;(async () => {
      try {
        const next = await loadProducts(workspaceKey, storageId)
        if (cancelled) return
        setPayload(next)
        setStatus(next.products.length === 0 ? 'empty' : 'ready')
      } catch (error) {
        if (cancelled) return
        setPayload(null)
        setStatus('error')
        setErrorMessage(localizedErrorMessage(error, t("Unable to load storage products right now.")))
      }
    })()

    return () => {
      cancelled = true
    }
  }, [workspaceId, storageId, loadProducts, reloadToken])

  useEffect(() => {
    if (!openMenuItemId) return undefined

    const handlePointerDown = (event) => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (target.closest('[data-testid="stock-storage-product-menu"]')) return
      if (target.closest('[data-storage-product-menu-trigger="true"]')) return
      setOpenMenuItemId(null)
    }

    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [openMenuItemId])

  const visibleProducts = useMemo(() => {
    const rows = payload?.products ?? []
    const filtered = filterStorageProductRows(rows, searchTerm)
    const shelfFiltered = belowParOnly
      ? filtered.filter((row) => isBelowStoragePar(row?.parQuantity, row?.quantity))
      : filtered
    return sortStorageProductRows(shelfFiltered, sortKey)
  }, [payload, searchTerm, sortKey, belowParOnly])

  const summary = payload?.summary
  const parsAvailable = payload?.parsAvailable === true
  const belowParCount = (payload?.products ?? []).filter((row) => (
    isBelowStoragePar(row?.parQuantity, row?.quantity)
  )).length
  const headerProductCount = summary?.productCount ?? storage?.productCount ?? 0
  const headerQuantity = summary?.totalQuantity ?? storage?.totalQuantity ?? 0
  const headerValue = summary?.inventoryValue ?? storage?.inventoryValue ?? 0

  const handleStartFastCount = async () => {
    if (isLaunchingFastCount || fastCountConfirmOpen || storage?.active === false) return

    setOpenMenuItemId(null)
    setFastCountError('')

    const requestId = fastCountRequestIdRef.current + 1
    fastCountRequestIdRef.current = requestId
    setIsLaunchingFastCount(true)

    try {
      const home = await loadCountHome({ workspaceId })
      if (fastCountRequestIdRef.current !== requestId) return
      const existingId = `${findOpenCountForStorage(home, storage)?.id ?? ''}`.trim()
      if (existingId) {
        onOpenActiveCountSession?.(existingId)
        return
      }
      setFastCountConfirmOpen(true)
    } catch (error) {
      if (fastCountRequestIdRef.current !== requestId) return
      setFastCountError(localizedErrorMessage(error, t("Unable to check open counts right now.")))
    } finally {
      if (fastCountRequestIdRef.current === requestId) {
        setIsLaunchingFastCount(false)
      }
    }
  }

  const handleConfirmFastCount = async () => {
    if (isLaunchingFastCount || storage?.active === false) return

    setFastCountConfirmOpen(false)
    setFastCountError('')

    const requestId = fastCountRequestIdRef.current + 1
    fastCountRequestIdRef.current = requestId
    setIsLaunchingFastCount(true)

    try {
      if (typeof onStartFastCount === 'function') {
        await onStartFastCount(storage)
        return
      }

      const { session } = await startFastCountSession({
        workspaceId,
        storage,
      })
      const sessionId = `${session?.id ?? ''}`.trim()
      if (!sessionId) {
        throw new Error('Inventory count session response was empty or invalid.')
      }
      if (fastCountRequestIdRef.current !== requestId) return
      onOpenActiveCountSession?.(sessionId)
    } catch (error) {
      if (fastCountRequestIdRef.current !== requestId) return
      setFastCountError(localizedErrorMessage(error, t("Unable to start Fast Count right now.")))
    } finally {
      if (fastCountRequestIdRef.current === requestId) {
        setIsLaunchingFastCount(false)
      }
    }
  }

  useEscapeToClose(() => setFastCountConfirmOpen(false), { enabled: fastCountConfirmOpen })

  const handleOpenDetails = (row) => {
    setOpenMenuItemId(null)
    setHistoryItem(row.item)
  }

  const handleStartReceive = () => {
    if (storage?.active === false) return
    setOpenMenuItemId(null)
    if (typeof onReceive === 'function') {
      onReceive(storage)
      return
    }
    setReceiveRow(null)
    setReceivePickerOpen(true)
  }

  const handleReceiveProductSelected = (row) => {
    setReceivePickerOpen(false)
    setReceiveRow(row)
  }

  const handleRecordReceiveSubmit = async ({ item, type, quantity, note, workspaceStorageId, expectedQuantityVersion }) => {
    if (typeof onRecordReceive !== 'function') {
      throw new Error('Receiving is not available right now.')
    }
    await onRecordReceive({
      item,
      type,
      quantity,
      note,
      workspaceStorageId,
      expectedQuantityVersion,
      storage,
    })
    setReceiveRow(null)
    setReloadToken((token) => token + 1)
  }

  const handleStartTransfer = () => {
    if (storage?.active === false) return
    setOpenMenuItemId(null)
    if (typeof onTransfer === 'function') {
      onTransfer(storage)
      return
    }
    setTransferRow(null)
    setTransferPickerOpen(true)
  }

  const handleTransferProductSelected = (row) => {
    setTransferPickerOpen(false)
    setTransferRow(row)
  }

  const handleRecordTransferSubmit = async (payload) => {
    if (typeof onRecordTransfer !== 'function') {
      throw new Error(t('Transfer is not available right now.'))
    }
    await onRecordTransfer({
      ...payload,
      storage,
    })
    setTransferRow(null)
    setReloadToken((token) => token + 1)
  }

  const handleStartAdjustment = () => {
    if (storage?.active === false) return
    setOpenMenuItemId(null)
    if (typeof onAdjustment === 'function') {
      onAdjustment(storage)
      return
    }
    setAdjustmentRow(null)
    setAdjustmentPickerOpen(true)
  }

  const handleAdjustmentProductSelected = (row) => {
    setAdjustmentPickerOpen(false)
    setAdjustmentRow(row)
  }

  const handleRecordAdjustmentSubmit = async ({
    item,
    type,
    quantity,
    note,
    workspaceStorageId,
    expectedQuantityVersion,
  }) => {
    if (typeof onRecordAdjustment !== 'function') {
      throw new Error('Adjustment is not available right now.')
    }
    await onRecordAdjustment({
      item,
      type,
      quantity,
      note,
      workspaceStorageId,
      expectedQuantityVersion,
      storage,
    })
    setAdjustmentRow(null)
    setReloadToken((token) => token + 1)
  }

  const handleStartWaste = () => {
    if (storage?.active === false) return
    setOpenMenuItemId(null)
    setWasteRow(null)
    setWastePickerOpen(true)
  }

  const handleWasteProductSelected = (row) => {
    setWastePickerOpen(false)
    setWasteRow(row)
  }

  const handleRecordWasteSubmit = async ({
    item,
    type,
    quantity,
    note,
    workspaceStorageId,
    expectedQuantityVersion,
  }) => {
    if (typeof onRecordWaste !== 'function') {
      throw new Error('Waste is not available right now.')
    }
    await onRecordWaste({
      item,
      type,
      quantity,
      note,
      workspaceStorageId,
      expectedQuantityVersion,
      storage,
    })
    setWasteRow(null)
    setReloadToken((token) => token + 1)
  }

  const handleMenuAction = (actionId, row) => {
    if (actionId === 'fast_count') {
      void handleStartFastCount()
      return
    }
    if (actionId === 'receive') {
      setOpenMenuItemId(null)
      if (typeof onReceive === 'function') {
        onReceive(storage)
        return
      }
      setReceiveRow(row)
      return
    }
    if (actionId === 'transfer') {
      setOpenMenuItemId(null)
      if (typeof onTransfer === 'function') {
        onTransfer(storage)
        return
      }
      setTransferRow(row)
      return
    }
    if (actionId === 'adjustment') {
      setOpenMenuItemId(null)
      if (typeof onAdjustment === 'function') {
        onAdjustment(storage)
        return
      }
      setAdjustmentRow(row)
      return
    }
    if (actionId === 'waste') {
      setOpenMenuItemId(null)
      setWasteRow(row)
      return
    }
    setOpenMenuItemId(null)
  }

  const handleCommitPar = async (row, parsed, { nextItemId = '' } = {}) => {
    if (parBusy) return
    const workspaceKey = `${workspaceId ?? ''}`.trim()
    if (!workspaceKey || !storageId) return
    if (nextItemId) pendingParFocusIdRef.current = nextItemId
    setParError('')
    setParBusy(true)
    try {
      const saved = parsed.clear
        ? await clearStoragePar(workspaceKey, row.stockItemId, storageId)
        : await saveStoragePar(workspaceKey, row.stockItemId, storageId, parsed.value)
      const parQuantity = parsed.clear
        ? null
        : (normalizeStorageParQuantity(saved?.parQuantity) ?? parsed.value)
      setPayload((current) => {
        if (!current) return current
        const products = current.products.map((product) => {
          if (product.stockItemId !== row.stockItemId) return product
          const shortQuantity = storageParShort(parQuantity, product.quantity)
          return {
            ...product,
            parQuantity,
            shortQuantity,
          }
        })
        return { ...current, products }
      })
    } catch (commitError) {
      pendingParFocusIdRef.current = ''
      const message = localizedErrorMessage(commitError, t("Unable to save the shelf par."))
      setParError(message)
      throw commitError
    } finally {
      setParBusy(false)
    }
  }

  return (
    <section
      className="stock-storage-detail-workspace"
      aria-label={t('{{place}} products', { place: storageTitle })}
      data-testid="stock-storage-detail-workspace"
    >
      <header className="stock-storage-detail-workspace-header">
        <div className="stock-storage-detail-workspace-header-top">
          <button
            type="button"
            className="stock-storage-detail-back"
            onClick={() => onBack?.()}
            aria-label={t("Back to storages")}
          >
            {t("← Storages")}
          </button>
          <span className={`stock-storage-center-status tone-${storage?.active !== false ? 'active' : 'archived'}`}>
            {storage?.active !== false ? t("Active") : t("Archived")}
          </span>
        </div>
        <div className="stock-storage-detail-workspace-header-copy">
          <h2 className="stock-storage-detail-workspace-title">{storageTitle}</h2>
          {/* L-02: the internal location_key is never shown to people. */}
        </div>
        <div className="stock-storage-detail-workspace-stats">
          <div>
            <span className="stock-storage-stat-label">{t("Products")}</span>
            <strong className="stock-storage-stat-value">{headerProductCount}</strong>
          </div>
          <div>
            <span className="stock-storage-stat-label">{t("Quantity")}</span>
            <strong className="stock-storage-stat-value">{formatStockQuantity(headerQuantity)}</strong>
          </div>
          {canManage ? (
            <div>
              <span className="stock-storage-stat-label">{t("Inventory value")}</span>
              <strong className="stock-storage-stat-value">{formatStockInventoryValue(headerValue)}</strong>
            </div>
          ) : null}
          {parsAvailable ? (
            <div>
              <span className="stock-storage-stat-label">{t("Below par")}</span>
              <strong className="stock-storage-stat-value">{belowParCount}</strong>
            </div>
          ) : null}
        </div>
        <div className="stock-storage-detail-actions">
        <StockStorageDetailActionBar
          storage={storage}
          canManage={canManage}
          allowShelfCount={allowShelfCount}
          isLaunchingFastCount={isLaunchingFastCount}
          countDisabled={status === 'loading' || status === 'error'}
          onCountShelf={() => {
            if (storage?.active === false || status === 'loading' || status === 'error') return
            setShelfCountOpen(true)
          }}
          onStartFastCount={() => { void handleStartFastCount() }}
          onReceive={() => handleStartReceive()}
          onTransfer={() => handleStartTransfer()}
          onAdjustment={() => handleStartAdjustment()}
          onWaste={() => handleStartWaste()}
          onRename={canManage ? onRename : undefined}
        />
        {storage?.isSupply === true ? null : (
          <div className="stock-storage-refill-launch">
            <button
              type="button"
              className="ghost-btn stock-storage-detail-action-btn is-accent"
              data-testid="supply-refill-open"
              disabled={(!canManage && !staffTakeReady) || storage?.active === false || isLaunchingFastCount || status === 'loading' || status === 'error'}
              title={
                !canManage && !staffTakeReady
                  ? STAFF_REFILL_BLOCKED_MESSAGE
                  : storage?.active === false
                    ? t("Unavailable for archived storage")
                    : undefined
              }
              onClick={() => {
                if ((!canManage && !staffTakeReady) || storage?.active === false) return
                setRefillOpen(true)
              }}
            >
              {t(TAKE_FROM_SUPPLY_LABEL)}
            </button>
            {!canManage && !staffTakeReady ? (
              <p className="stock-supply-refill-staff-note" role="status" data-testid="supply-refill-staff-note">
                {STAFF_REFILL_BLOCKED_MESSAGE}
              </p>
            ) : null}
          </div>
        )}
        </div>
        {isLaunchingFastCount ? (
          <div
            className="stock-storage-fast-count-status"
            role="status"
            data-testid="stock-storage-fast-count-loading"
          >
            {t("Starting Inventory Count…")}
          </div>
        ) : null}
        {fastCountError ? (
          <div
            className="stock-storage-fast-count-status is-error"
            role="alert"
            data-testid="stock-storage-fast-count-error"
          >
            {fastCountError}
          </div>
        ) : null}
      </header>

      <div className="stock-storage-detail-workspace-toolbar">
        <label className="stock-storage-detail-sort">
          <span>{t("Sort")}</span>
          <select
            value={sortKey}
            onChange={(event) => setSortKey(event.target.value)}
            aria-label={t("Sort storage products")}
          >
            {STOCK_STORAGE_PRODUCT_SORT_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>{t(option.label)}</option>
            ))}
          </select>
        </label>
        {parsAvailable ? (
          <button
            type="button"
            className={`stock-storage-below-par-filter${belowParOnly ? ' is-on' : ''}`}
            data-action="filter-below-par"
            aria-pressed={belowParOnly}
            onClick={() => setBelowParOnly((current) => !current)}
          >
            {t("Below par")}
          </button>
        ) : null}
        <p className="stock-storage-detail-result-count" role="status">
          {status === 'ready' || status === 'empty'
            ? t('{{count}} products', { count: visibleProducts.length })
            : null}
        </p>
      </div>

      {parsAvailable && status !== 'loading' && status !== 'error' ? (
        <p className="stock-storage-par-note" data-testid="storage-par-note">
          {t("Per-shelf par. Blank = not tracked on this shelf.")}
        </p>
      ) : null}

      {payload?.parsAvailable === false && status !== 'loading' && status !== 'error' ? (
        <div className="stock-department-banner" role="status" data-testid="storage-pars-unavailable">
          {t(STORAGE_PAR_UNAVAILABLE_MESSAGE)}
        </div>
      ) : null}

      {parError ? (
        <div className="stock-department-banner is-error" role="alert" data-testid="storage-par-error">
          {parError}
        </div>
      ) : null}

      {status === 'loading' ? (
        <div className="stock-storage-center-state" role="status" data-testid="stock-storage-detail-loading">
          {t("Loading products…")}
        </div>
      ) : null}

      {status === 'error' ? (
        <div className="stock-storage-center-state is-error" role="alert" data-testid="stock-storage-detail-error">
          <p>{errorMessage}</p>
          <button
            type="button"
            className="stock-storage-center-retry"
            onClick={() => setReloadToken((token) => token + 1)}
          >
            {t("Retry")}
          </button>
        </div>
      ) : null}

      {status === 'empty' ? (
        <div className="stock-storage-center-state" role="status" data-testid="stock-storage-detail-empty">
          <p className="stock-storage-center-empty-title">{t("No products in this storage.")}</p>
          <p className="stock-storage-center-empty-copy">
            {parsAvailable
              ? t("Products appear here when they have a balance or a per-shelf par in this location.")
              : t("Products appear here when they have a balance in this location.")}
          </p>
        </div>
      ) : null}

      {refillOpen ? (
        <StockSupplyRefillSheet
          workspaceId={workspaceId}
          destinationStorage={storage}
          products={payload?.products ?? []}
          transfer={canManage ? transferStockBetweenLocations : takeFromSupplyStorage}
          onClose={() => {
            if (isLaunchingFastCount) return
            setRefillOpen(false)
          }}
          onSetUpSupply={canManage && onBack ? () => {
            setRefillOpen(false)
            onBack()
          } : undefined}
          onCompleted={async () => {
            setReloadToken((token) => token + 1)
            await onSupplyRefillComplete?.()
          }}
          loadProducts={loadProducts}
        />
      ) : null}

      {status === 'ready' && visibleProducts.length === 0 ? (
        <div className="stock-storage-center-state" role="status" data-testid="stock-storage-detail-no-matches">
          {belowParOnly ? t("No products are below storage par on this shelf.") : t("No products match this search.")}
        </div>
      ) : null}

      {status === 'ready' && visibleProducts.length > 0 ? (
        <div
          className="stock-storage-product-list"
          role="list"
          data-testid="stock-storage-product-list"
          ref={listRef}
        >
          {visibleProducts.map((row) => (
            <div key={row.stockItemId} role="listitem">
              <StorageProductRow
                row={row}
                canManage={canManage}
                showPar={parsAvailable}
                parBusy={parBusy}
                menuOpen={openMenuItemId === row.stockItemId}
                onOpenDetails={handleOpenDetails}
                onToggleMenu={(next) => {
                  setOpenMenuItemId((current) => (
                    current === next.stockItemId ? null : next.stockItemId
                  ))
                }}
                onMenuAction={handleMenuAction}
                onCommitPar={handleCommitPar}
                onFocusParItem={requestParFocus}
              />
            </div>
          ))}
        </div>
      ) : null}

      {shelfCountOpen && allowShelfCount && !canManage && storage?.isSupply !== true ? (
        <StaffShelfCountSheet
          workspaceId={workspaceId}
          storage={storage}
          products={payload?.products ?? []}
          parsAvailable={parsAvailable}
          onClose={() => setShelfCountOpen(false)}
        />
      ) : null}

      {historyItem ? (
        <StockProductHistoryDrawer
          item={historyItem}
          workspaceId={workspaceId}
          timeZone={timeZone}
          canManage={false}
          showCost={canManage}
          onClose={() => setHistoryItem(null)}
        />
      ) : null}

      {receivePickerOpen ? (
        <StockStorageReceiveProductPicker
          storage={storage}
          products={payload?.products ?? []}
          onClose={() => setReceivePickerOpen(false)}
          onSelectProduct={handleReceiveProductSelected}
        />
      ) : null}

      {receiveRow ? (
        <StockMovementModal
          item={receiveRow.item}
          movementType="receive"
          isSaving={isSavingReceive}
          destinationStorage={storage}
          destinationLocked
          expectedQuantityVersion={receiveRow.quantityVersion}
          onClose={() => setReceiveRow(null)}
          onSubmit={handleRecordReceiveSubmit}
        />
      ) : null}

      {transferPickerOpen ? (
        <StockStorageReceiveProductPicker
          storage={storage}
          products={payload?.products ?? []}
          title={t("Transfer stock")}
          subtitlePrefix="Source"
          testId="stock-storage-transfer-product-picker"
          onClose={() => setTransferPickerOpen(false)}
          onSelectProduct={handleTransferProductSelected}
        />
      ) : null}

      {transferRow ? (
        <StockTransferModal
          item={transferRow.item}
          sourceStorage={storage}
          sourceQuantity={transferRow.quantity}
          sourceQuantityVersion={transferRow.quantityVersion}
          workspaceId={workspaceId}
          isSaving={isSavingTransfer}
          onClose={() => setTransferRow(null)}
          onSubmit={handleRecordTransferSubmit}
        />
      ) : null}

      {adjustmentPickerOpen ? (
        <StockStorageReceiveProductPicker
          storage={storage}
          products={payload?.products ?? []}
          title={t("Adjust stock")}
          subtitlePrefix="Storage"
          testId="stock-storage-adjustment-product-picker"
          onClose={() => setAdjustmentPickerOpen(false)}
          onSelectProduct={handleAdjustmentProductSelected}
        />
      ) : null}

      {adjustmentRow ? (
        <StockMovementModal
          item={adjustmentRow.item}
          movementType="adjustment"
          isSaving={isSavingAdjustment}
          destinationStorage={storage}
          destinationLocked
          requireAdjustmentReason
          balanceQuantity={adjustmentRow.quantity}
          expectedQuantityVersion={adjustmentRow.quantityVersion}
          onClose={() => setAdjustmentRow(null)}
          onSubmit={handleRecordAdjustmentSubmit}
        />
      ) : null}

      {wastePickerOpen ? (
        <StockStorageReceiveProductPicker
          storage={storage}
          products={payload?.products ?? []}
          title={t("Waste")}
          subtitlePrefix="Storage"
          testId="stock-storage-waste-product-picker"
          onClose={() => setWastePickerOpen(false)}
          onSelectProduct={handleWasteProductSelected}
        />
      ) : null}

      {wasteRow ? (
        <StockMovementModal
          item={wasteRow.item}
          movementType="waste"
          isSaving={isSavingAdjustment}
          destinationStorage={storage}
          destinationLocked
          balanceQuantity={wasteRow.quantity}
          expectedQuantityVersion={wasteRow.quantityVersion}
          onClose={() => setWasteRow(null)}
          onSubmit={handleRecordWasteSubmit}
        />
      ) : null}

      {fastCountConfirmOpen ? (
        <div
          className="employee-modal-backdrop task-modal-backdrop"
          data-testid="stock-fast-count-confirm"
          onClick={() => setFastCountConfirmOpen(false)}
        >
          <div
            className="employee-modal stock-dashboard-modal task-form-modal is-responsive-sheet stock-fast-count-confirm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="stock-fast-count-confirm-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 id="stock-fast-count-confirm-title">{t("Fast Count")}</h3>
            <p>{t('Start a fast count for {{storage}}?', { storage: storageTitle })}</p>
            <div className="modal-actions stock-fast-count-confirm-actions">
              <button
                type="button"
                className="ghost-btn"
                onClick={() => setFastCountConfirmOpen(false)}
              >
                {t("Cancel")}
              </button>
              <button
                type="button"
                className="primary-btn"
                data-testid="stock-fast-count-confirm-start"
                onClick={() => { void handleConfirmFastCount() }}
              >
                {t("Start")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  )
}
