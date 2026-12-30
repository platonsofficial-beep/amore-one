/**
 * P8.16.0–P8.27.4 — Inventory Import Wizard Shell.
 *
 * File selection through Ready review, then staging session create → stage →
 * mark ready → apply → completion summary. Uses existing import service wrappers
 * and staging serializer only.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { useWorkspaceStockCatalog } from '../../hooks/useWorkspaceStockCatalog'
import * as inventoryImportFileDecoder from '../../lib/inventoryImportFileDecoder'
import * as inventoryImportFormatDetector from '../../lib/inventoryImportFormatDetector'
import * as inventoryOperationalSheetParser from '../../lib/inventoryOperationalSheetParser'
import * as inventoryImportTabularParser from '../../lib/inventoryImportTabularParser'
import * as inventoryOperationalProductMatcher from '../../lib/inventoryOperationalProductMatcher'
import * as inventoryOperationalImportPreview from '../../lib/inventoryOperationalImportPreview'
import * as inventoryOperationalMatchResolutions from '../../lib/inventoryOperationalMatchResolutions'
import * as inventoryNewProductDrafts from '../../lib/inventoryNewProductDrafts'
import { buildInventoryImportStagingPayload } from '../../lib/inventoryImportStagingPayload'
import {
  buildStandardInventoryImportPreview,
  buildStandardInventoryImportStagingPayload,
  listStandardImportContinueMessages,
} from '../../lib/inventoryStandardImportPreview'
import {
  INVENTORY_IMPORT_ELIGIBILITY_BLOCKER,
  INVENTORY_IMPORT_ELIGIBILITY_WARNING,
  INVENTORY_IMPORT_QUANTITY_POLICY,
  evaluateInventoryImportReadyEligibility,
} from '../../lib/inventoryImportEligibility'
import {
  buildOperationalLocationColumnBindings,
  INVENTORY_OPERATIONAL_BAR_LOCATION_KEY,
  resolveWorkspaceStorageByLocationKey,
} from '../../lib/inventoryLocationColumnBindings'
import { detectInventoryImportQuantitySourceColumns } from '../../lib/inventoryImportLocationAllocation'
import {
  INVENTORY_IMPORT_COLUMN_FIELD_OPTIONS,
  buildInventoryImportColumnMappingSummary,
  buildInventoryImportMapSamplePreview,
  buildInventoryImportStepSummary,
  buildInventoryImportValidateAssistant,
  buildInventoryImportValidateGroups,
  buildStandardInventoryImportRowReview,
  listInventoryImportColumnsContinueMessages,
} from '../../lib/inventoryImportWizardUx'
import {
  applyInventoryImportSession as applyInventoryImportSessionDefault,
  checkInventoryImportUndoEligibility as checkInventoryImportUndoEligibilityDefault,
  createInventoryImportSession as createInventoryImportSessionDefault,
  formatInventoryImportWizardError,
  markInventoryImportSessionReady as markInventoryImportSessionReadyDefault,
  stageInventoryImportRows as stageInventoryImportRowsDefault,
  undoInventoryImportSession as undoInventoryImportSessionDefault,
} from '../../services/inventoryImportService'
import { listWorkspaceStorages } from '../../services/workspaceStorageService'
import { InventoryImportUndoConfirm } from './InventoryImportUndoConfirm'
import { InventoryImportValidateAssistant } from './InventoryImportValidateAssistant'
import { InventoryOperationalImportPreview } from './InventoryOperationalImportPreview'
import {
  InventoryOperationalMatchResolution,
  listOperationalPossibleMatchRows,
} from './InventoryOperationalMatchResolution'
import { InventoryNewProductReview } from './InventoryNewProductReview'
import {
  subscribeWorkspaceStorageListChanged,
  WorkspaceStorageSelector,
} from './WorkspaceStorageSelector'
import { t, liveLabels } from '../../i18n/i18n'
import { localizedErrorMessage } from '../../lib/localizedErrorMessage'
import { translateStockCatalogTerm, translateStockPlaceName } from '../../lib/stockLabels'
import { formatInventoryUnitLabel } from '../../lib/inventoryUnitDisplay'

import { OneSelect } from '../OneSelect'
/**
 * @returns {string}
 */
function createInventoryImportApplyIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `import-apply-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
}

const DEFAULT_IMPORT_SESSION_POLICY = Object.freeze({
  quantityPolicy: INVENTORY_IMPORT_QUANTITY_POLICY.NO_CHANGE,
  existingQuantityOverwriteConfirmed: false,
  newProductLocationFallback: null,
})

const IMPORT_ELIGIBILITY_BLOCKER_LABELS = liveLabels(() => (Object.freeze({
  [INVENTORY_IMPORT_ELIGIBILITY_BLOCKER.QUANTITY_POLICY_UNSET]:
    t("Choose a stock quantity policy"),
  [INVENTORY_IMPORT_ELIGIBILITY_BLOCKER.UNRESOLVED_MATCHES]:
    t("Resolve remaining possible matches"),
  [INVENTORY_IMPORT_ELIGIBILITY_BLOCKER.FORBIDDEN_UPDATE_ACTION]:
    t("Metadata updates are not allowed in this import"),
  [INVENTORY_IMPORT_ELIGIBILITY_BLOCKER.MISSING_CREATE_NAME]:
    t("New products need a product name"),
  [INVENTORY_IMPORT_ELIGIBILITY_BLOCKER.MISSING_CREATE_UNIT]:
    t("New products need a unit"),
  [INVENTORY_IMPORT_ELIGIBILITY_BLOCKER.UNRESOLVED_CREATE_LOCATION]:
    t("Choose a location or fallback for new products"),
  [INVENTORY_IMPORT_ELIGIBILITY_BLOCKER.INVALID_LOCATION_FALLBACK]:
    t("Fallback location must be a valid Stock location"),
  [INVENTORY_IMPORT_ELIGIBILITY_BLOCKER.MISSING_OPENING_QUANTITY]:
    t("Opening stock requires a quantity on every applicable row"),
  [INVENTORY_IMPORT_ELIGIBILITY_BLOCKER.INVALID_OPENING_QUANTITY]:
    t("Opening stock quantities must be zero or greater"),
  [INVENTORY_IMPORT_ELIGIBILITY_BLOCKER.EXISTING_QUANTITY_OVERWRITE_UNCONFIRMED]:
    t("Confirm replacing quantities on existing products"),
  [INVENTORY_IMPORT_ELIGIBILITY_BLOCKER.DUPLICATE_EXISTING_TARGET]:
    t("More than one row targets the same existing product"),
  [INVENTORY_IMPORT_ELIGIBILITY_BLOCKER.REMAINING_OPERATIONAL_BLOCKER]:
    t("Resolve remaining review issues"),
  [INVENTORY_IMPORT_ELIGIBILITY_BLOCKER.LOCATION_QUANTITY_MALFORMED]:
    t("Fix malformed location quantities in the spreadsheet"),
  [INVENTORY_IMPORT_ELIGIBILITY_BLOCKER.LOCATION_QUANTITY_NEGATIVE]:
    t("Location quantities cannot be negative"),
  [INVENTORY_IMPORT_ELIGIBILITY_BLOCKER.LOCATION_BINDING_UNMAPPED]:
    t("Map each quantity column to a workspace storage"),
  [INVENTORY_IMPORT_ELIGIBILITY_BLOCKER.LOCATION_BINDING_AMBIGUOUS]:
    t("Resolve ambiguous storage bindings for quantity columns"),
  [INVENTORY_IMPORT_ELIGIBILITY_BLOCKER.DUPLICATE_LOCATION_DESTINATION]:
    t("Two quantity columns cannot target the same storage"),
})))

const IMPORT_ELIGIBILITY_WARNING_LABELS = liveLabels(() => (Object.freeze({
  [INVENTORY_IMPORT_ELIGIBILITY_WARNING.CATEGORY_DEFAULTED_TO_OTHER]:
    t("Some new products use category Other"),
  [INVENTORY_IMPORT_ELIGIBILITY_WARNING.EXISTING_LOCATION_CONFLICT]:
    t("Source location differs from an existing product location"),
  [INVENTORY_IMPORT_ELIGIBILITY_WARNING.MATCHED_ITEM_INACTIVE]:
    t("Some matched products are inactive"),
  [INVENTORY_IMPORT_ELIGIBILITY_WARNING.SOURCE_QUANTITY_EVIDENCE_ONLY]:
    t("Spreadsheet quantities are kept as evidence only"),
  [INVENTORY_IMPORT_ELIGIBILITY_WARNING.SOURCE_LOCATION_EVIDENCE_ONLY]:
    t("Some source locations still need a fallback"),
})))

/**
 * @param {string|undefined} code
 * @returns {string}
 */
export function getInventoryImportEligibilityBlockerLabel(code) {
  if (typeof code !== 'string' || !code) return String(code ?? '')
  return IMPORT_ELIGIBILITY_BLOCKER_LABELS[code] ?? code
}

/**
 * @param {string|undefined} code
 * @returns {string}
 */
export function getInventoryImportEligibilityWarningLabel(code) {
  if (typeof code !== 'string' || !code) return String(code ?? '')
  return IMPORT_ELIGIBILITY_WARNING_LABELS[code] ?? code
}

/**
 * Presentational messages for a disabled Import Preview Continue control.
 * Maps evaluator blocker codes only — does not re-implement eligibility rules.
 *
 * @param {{
 *   canContinue?: boolean,
 *   eligibility?: { isReady?: boolean, blockingReasons?: string[] }|null,
 * }} [input]
 * @returns {string[]}
 */
export function listInventoryImportPreviewContinueMessages({
  canContinue = false,
  eligibility = null,
} = {}) {
  if (canContinue) return []

  /** @type {string[]} */
  const messages = []
  const reasons = Array.isArray(eligibility?.blockingReasons)
    ? eligibility.blockingReasons
    : []

  for (const code of reasons) {
    messages.push(getInventoryImportEligibilityBlockerLabel(code))
  }

  if (messages.length === 0) {
    messages.push(t('Finish required validation before continuing.'))
  }

  return messages
}

export const INVENTORY_IMPORT_WIZARD_STEPS = liveLabels(() => (Object.freeze([
  { id: 'upload', label: t("Upload File"), number: 1 },
  { id: 'columns', label: t("Map Columns"), number: 2 },
  { id: 'data', label: t("Validate Import"), number: 3 },
  { id: 'preview', label: t("Import Preview"), number: 4 },
  { id: 'ready', label: t("Ready to Import"), number: 5 },
])))

export const INVENTORY_IMPORT_ACCEPTED_EXTENSIONS = Object.freeze([
  'csv',
  'xlsx',
  'xls',
])

const INVENTORY_IMPORT_FILE_ACCEPT = '.csv,.xlsx,.xls'
const INVENTORY_IMPORT_FILE_INPUT_ID = 'inventory-import-file-input'

/**
 * Presentational messages for a disabled Review Data Continue control.
 * Derived only from existing gate inputs — does not invent validation rules.
 *
 * @param {{
 *   canContinue?: boolean,
 *   previewStatus?: string,
 *   unresolvedPossibleMatches?: number|null,
 * }} [input]
 * @returns {string[]}
 */
export function listInventoryImportReviewDataContinueMessages({
  canContinue = false,
  previewStatus = 'idle',
  unresolvedPossibleMatches = null,
} = {}) {
  if (canContinue) return []

  /** @type {string[]} */
  const messages = []

  if (previewStatus !== 'ready' && previewStatus !== 'error') {
    messages.push(t('Review remaining products.'))
  }

  if (Number.isFinite(unresolvedPossibleMatches) && unresolvedPossibleMatches > 0) {
    messages.push(
      t('{{count}} possible match requires review', { count: unresolvedPossibleMatches }),
    )
  }

  if (messages.length === 0) {
    messages.push(t('Finish required validation before continuing.'))
  }

  messages.push(t('Finish all required validations to continue'))
  return messages
}

/**
 * @param {{ messages: string[] }} props
 */
function InventoryImportContinueValidationPanel({ messages }) {
  if (!Array.isArray(messages) || messages.length === 0) return null

  return (
    <div
      className="inventory-import-wizard-validation-panel"
      role="status"
      aria-live="polite"
    >
      <p className="inventory-import-wizard-validation-title">
        {t("Continue is unavailable")}
      </p>
      <ul className="inventory-import-wizard-validation-list">
        {messages.map((message) => (
          <li key={message}>{message}</li>
        ))}
      </ul>
    </div>
  )
}

/**
 * @param {string} filename
 * @returns {string}
 */
export function getInventoryImportFileExtension(filename) {
  const match = /\.([^.]+)$/.exec(String(filename || '').trim())
  return match ? match[1].toLowerCase() : ''
}

/**
 * @param {number} bytes
 * @returns {string}
 */
export function formatInventoryImportFileSize(bytes) {
  const size = Number(bytes)
  if (!Number.isFinite(size) || size < 0) return '0 B'
  if (size < 1024) return `${Math.round(size)} B`
  if (size < 1024 * 1024) {
    const kb = size / 1024
    return `${kb >= 10 ? kb.toFixed(0) : kb.toFixed(1)} KB`
  }
  const mb = size / (1024 * 1024)
  return `${mb >= 10 ? mb.toFixed(0) : mb.toFixed(1)} MB`
}

/**
 * @param {string} extension
 * @returns {boolean}
 */
function isAcceptedInventoryImportExtension(extension) {
  return INVENTORY_IMPORT_ACCEPTED_EXTENSIONS.includes(extension)
}

/**
 * Honest Map Columns status. A header that is not assigned to a ONE field
 * is Unmapped, never Ready.
 *
 * @param {{ isBlank?: boolean, isDuplicate?: boolean }} header
 * @param {{ role?: string, duplicate?: boolean }|null} [field]
 * @returns {'Ready'|'Blank header'|'Duplicate header'|'Duplicate mapping'|'Unmapped'|'Ignored'}
 */
export function getInventoryImportHeaderStatusLabel(header, field = null) {
  if (field?.role === 'ignore') return 'Ignored'
  if (header?.isBlank) return t("Blank header")
  if (header?.isDuplicate) return t("Duplicate header")
  if (field?.duplicate) return t("Duplicate mapping")
  if (!field || field.role === 'unmapped' || field.role === 'blank') return 'Unmapped'
  return 'Ready'
}

/**
 * @param {string} status
 * @returns {string}
 */
function inventoryImportHeaderStatusPillClass(status) {
  if (status === 'Ready') return 'ready'
  if (status === 'Blank header') return 'blank'
  if (status === 'Ignored') return 'ignored'
  if (status === 'Unmapped') return 'unmapped'
  return 'duplicate'
}

/**
 * @param {unknown} sourceHeader
 * @param {boolean} isBlank
 * @returns {string}
 */
export function formatInventoryImportSourceHeaderDisplay(sourceHeader, isBlank) {
  if (isBlank) return t("Blank header")
  if (typeof sourceHeader === 'string') return sourceHeader
  if (typeof sourceHeader === 'number' || typeof sourceHeader === 'boolean') {
    return String(sourceHeader)
  }
  return t("Blank header")
}

/**
 * @param {unknown} error
 * @returns {string}
 */
function getSafeProcessErrorMessage(error) {
  if (
    error instanceof inventoryImportFileDecoder.InventoryImportDecoderError
    || error instanceof inventoryImportTabularParser.InventoryImportParserError
    || error instanceof inventoryImportFormatDetector.InventoryImportFormatDetectorError
    || error instanceof inventoryOperationalSheetParser.InventoryOperationalSheetParserError
  ) {
    return localizedErrorMessage(error, t("Unable to read the selected file."))
  }
  return t("Unable to read the selected file.")
}

/**
 * @param {{
 *   headers: unknown[],
 *   rows: unknown[][],
 *   headerRowNumber: number,
 *   sourceFormat?: string,
 * }} decoded
 */
function detectAndParseDecodedTable(decoded) {
  const detection = inventoryImportFormatDetector.detectInventoryImportFormat({
    headers: decoded.headers,
    rows: decoded.rows,
    headerRowNumber: decoded.headerRowNumber,
    sourceFormat: decoded.sourceFormat,
  })
  const parsed = inventoryImportTabularParser.parseInventoryImportTable({
    headers: decoded.headers,
    rows: decoded.rows,
    headerRowNumber: decoded.headerRowNumber,
  })

  let operationalModel = null
  if (detection.format === inventoryImportFormatDetector.INVENTORY_IMPORT_FORMAT.OPERATIONAL) {
    operationalModel = inventoryOperationalSheetParser.parseInventoryOperationalSheet({
      headers: decoded.headers,
      rows: decoded.rows,
      headerRowNumber: decoded.headerRowNumber,
      sourceFormat: decoded.sourceFormat,
    })
  }

  return { detection, parsed, operationalModel }
}

/**
 * Fullscreen Inventory Import wizard shell.
 *
 * @param {{
 *   onClose?: () => void,
 *   workspaceId?: string,
 *   loadWorkspaceStockItems?: (workspaceId: string) => {t("Promise")}<object[]>,
 *   createInventoryImportSession?: typeof createInventoryImportSessionDefault,
 *   stageInventoryImportRows?: typeof stageInventoryImportRowsDefault,
 *   markInventoryImportSessionReady?: typeof markInventoryImportSessionReadyDefault,
 *   applyInventoryImportSession?: typeof applyInventoryImportSessionDefault,
 *   checkInventoryImportUndoEligibility?: typeof checkInventoryImportUndoEligibilityDefault,
 *   undoInventoryImportSession?: typeof undoInventoryImportSessionDefault,
 * }} props
 */
export function InventoryImportWizardShell({
  onClose = undefined,
  workspaceId = '',
  loadWorkspaceStockItems = undefined,
  createInventoryImportSession = createInventoryImportSessionDefault,
  stageInventoryImportRows = stageInventoryImportRowsDefault,
  markInventoryImportSessionReady = markInventoryImportSessionReadyDefault,
  applyInventoryImportSession = applyInventoryImportSessionDefault,
  checkInventoryImportUndoEligibility = checkInventoryImportUndoEligibilityDefault,
  undoInventoryImportSession = undoInventoryImportSessionDefault,
} = {}) {
  const fileInputRef = useRef(null)
  const processingLockRef = useRef(false)
  const applyLockRef = useRef(false)
  const importApplySessionIdRef = useRef(/** @type {string|null} */ (null))
  const importApplySessionReadyRef = useRef(false)
  const standardOpeningDefaultAppliedRef = useRef(false)
  const [wizardView, setWizardView] = useState('upload')
  const [selectedFile, setSelectedFile] = useState(null)
  const [selectionError, setSelectionError] = useState('')
  const [parseResult, setParseResult] = useState(null)
  const [columnFieldOverrides, setColumnFieldOverrides] = useState({})
  const [formatDetection, setFormatDetection] = useState(null)
  const [operationalModel, setOperationalModel] = useState(null)
  const [isProcessing, setIsProcessing] = useState(false)
  const [worksheetOptions, setWorksheetOptions] = useState([])
  const [selectedWorksheetName, setSelectedWorksheetName] = useState('')
  const [matchResolutions, setMatchResolutions] = useState({})
  const [newProductDrafts, setNewProductDrafts] = useState({})
  const [importSessionPolicy, setImportSessionPolicy] = useState(() => ({
    ...DEFAULT_IMPORT_SESSION_POLICY,
  }))
  const [workspaceStorages, setWorkspaceStorages] = useState(
    /** @type {Array<{ id: string, locationKey: string, name?: string, active?: boolean }>|null} */ (null),
  )
  const [isApplyingImport, setIsApplyingImport] = useState(false)
  const [applyImportError, setApplyImportError] = useState('')
  const [applyImportResult, setApplyImportResult] = useState(null)
  const [standardActionOverrides, setStandardActionOverrides] = useState({})
  const [undoEligibility, setUndoEligibility] = useState(null)
  const [undoConfirmOpen, setUndoConfirmOpen] = useState(false)
  const [undoError, setUndoError] = useState('')
  const [undoCompleted, setUndoCompleted] = useState(false)
  const [isUndoingImport, setIsUndoingImport] = useState(false)

  const isOperationalFormat = formatDetection?.format
    === inventoryImportFormatDetector.INVENTORY_IMPORT_FORMAT.OPERATIONAL
  const isStandardFormat = formatDetection?.format
    === inventoryImportFormatDetector.INVENTORY_IMPORT_FORMAT.STANDARD
  const catalogViews = wizardView === 'data'
    || wizardView === 'preview'
    || wizardView === 'ready'
    || wizardView === 'completed'
  const workspaceStockCatalog = useWorkspaceStockCatalog({
    workspaceId,
    enabled: Boolean(`${workspaceId ?? ''}`.trim())
      && catalogViews
      && (
        (isOperationalFormat && Boolean(operationalModel))
        || isStandardFormat
      ),
    ...(loadWorkspaceStockItems ? { loadItems: loadWorkspaceStockItems } : {}),
  })

  const operationalMatchingResult = useMemo(() => {
    if (!operationalModel) return null
    if (workspaceStockCatalog.status !== 'success') return null

    try {
      return inventoryOperationalProductMatcher.matchInventoryOperationalProducts({
        operationalModel,
        existingStockItems: workspaceStockCatalog.items,
      })
    } catch {
      return null
    }
  }, [operationalModel, workspaceStockCatalog.status, workspaceStockCatalog.items])

  const operationalImportPreviewState = useMemo(() => {
    if (!operationalModel || !operationalMatchingResult) {
      return { status: 'idle', preview: null, errorMessage: '' }
    }
    if (workspaceStockCatalog.status !== 'success') {
      return { status: 'idle', preview: null, errorMessage: '' }
    }

    try {
      return {
        status: 'ready',
        preview: inventoryOperationalImportPreview.buildInventoryOperationalImportPreview({
          operationalModel,
          matchingResult: operationalMatchingResult,
          existingStockItems: workspaceStockCatalog.items,
        }),
        errorMessage: '',
      }
    } catch (error) {
      const message = error instanceof inventoryOperationalImportPreview.InventoryOperationalImportPreviewError
        ? localizedErrorMessage(error, t("Unable to build the operational import preview."), { log: false })
        : t("Unable to build the operational import preview.")
      return {
        status: 'error',
        preview: null,
        errorMessage: message,
      }
    }
  }, [
    operationalModel,
    operationalMatchingResult,
    workspaceStockCatalog.status,
    workspaceStockCatalog.items,
  ])

  const resolutionOperationalImportPreview = useMemo(() => {
    if (operationalImportPreviewState.status !== 'ready' || !operationalImportPreviewState.preview) {
      return null
    }
    try {
      return inventoryOperationalMatchResolutions.applyInventoryOperationalMatchResolutions({
        preview: operationalImportPreviewState.preview,
        resolutions: matchResolutions,
      })
    } catch {
      return operationalImportPreviewState.preview
    }
  }, [operationalImportPreviewState, matchResolutions])

  const quantitySourceColumns = useMemo(
    () => detectInventoryImportQuantitySourceColumns(parseResult),
    [parseResult],
  )

  const resolvedOperationalImportPreview = useMemo(() => {
    if (!resolutionOperationalImportPreview) return null
    try {
      return inventoryNewProductDrafts.applyInventoryNewProductDrafts({
        preview: resolutionOperationalImportPreview,
        drafts: newProductDrafts,
        quantitySourceColumns,
        workspaceStorages: Array.isArray(workspaceStorages) ? workspaceStorages : null,
        preferredStorageLocationKey: importSessionPolicy.newProductLocationFallback,
      })
    } catch {
      return resolutionOperationalImportPreview
    }
  }, [
    resolutionOperationalImportPreview,
    newProductDrafts,
    quantitySourceColumns,
    workspaceStorages,
    importSessionPolicy.newProductLocationFallback,
  ])

  useEffect(() => {
    let cancelled = false
    const workspaceKey = `${workspaceId ?? ''}`.trim()
    const storageViews = wizardView === 'preview'
      || wizardView === 'ready'
      || wizardView === 'data'
    const shouldLoad = Boolean(workspaceKey)
      && storageViews
      && (isOperationalFormat || isStandardFormat)

    async function reloadStorages() {
      if (!workspaceKey) {
        setWorkspaceStorages(null)
        return
      }
      try {
        const storages = await listWorkspaceStorages(workspaceKey)
        if (cancelled) return
        setWorkspaceStorages(Array.isArray(storages) ? storages : [])
      } catch {
        if (!cancelled) setWorkspaceStorages([])
      }
    }

    if (!shouldLoad) return undefined

    reloadStorages()
    const unsubscribe = subscribeWorkspaceStorageListChanged(() => {
      reloadStorages()
    })

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [workspaceId, isOperationalFormat, isStandardFormat, wizardView])

  const importPolicyWithLocationBindings = useMemo(() => ({
    ...importSessionPolicy,
    workspaceStorages: Array.isArray(workspaceStorages) ? workspaceStorages : null,
    existingStockItems: workspaceStockCatalog.status === 'success'
      ? workspaceStockCatalog.items
      : null,
  }), [importSessionPolicy, workspaceStorages, workspaceStockCatalog.status, workspaceStockCatalog.items])

  const barBindingStatus = useMemo(() => {
    if (!Array.isArray(workspaceStorages)) return null
    return resolveWorkspaceStorageByLocationKey(
      workspaceStorages,
      INVENTORY_OPERATIONAL_BAR_LOCATION_KEY,
    )
  }, [workspaceStorages])

  const sessionLocationBindingsPreview = useMemo(() => {
    if (!Array.isArray(workspaceStorages)) return null
    const fallbackKey = importSessionPolicy.newProductLocationFallback
    return buildOperationalLocationColumnBindings({
      workspaceStorages,
      storageDestination: fallbackKey ? { locationKey: fallbackKey } : null,
    })
  }, [workspaceStorages, importSessionPolicy.newProductLocationFallback])

  const readyEligibility = useMemo(() => {
    if (!resolvedOperationalImportPreview) return null
    return evaluateInventoryImportReadyEligibility({
      preview: resolvedOperationalImportPreview,
      policy: importPolicyWithLocationBindings,
    })
  }, [resolvedOperationalImportPreview, importPolicyWithLocationBindings])

  const columnMappingSummary = useMemo(
    () => buildInventoryImportColumnMappingSummary(parseResult, {
      overrides: columnFieldOverrides,
      requireStandardFields: !isOperationalFormat,
    }),
    [parseResult, columnFieldOverrides, isOperationalFormat],
  )
  const standardRowReview = useMemo(
    () => (
      isOperationalFormat
        ? null
        : buildStandardInventoryImportRowReview(parseResult, columnMappingSummary)
    ),
    [isOperationalFormat, parseResult, columnMappingSummary],
  )
  const mapSamplePreview = useMemo(
    () => buildInventoryImportMapSamplePreview(parseResult),
    [parseResult],
  )
  const validateImportGroups = useMemo(() => {
    if (!isOperationalFormat && wizardView === 'data' && standardRowReview) {
      return standardRowReview.groups
    }
    return buildInventoryImportValidateGroups(resolvedOperationalImportPreview)
  }, [
    isOperationalFormat,
    wizardView,
    standardRowReview,
    resolvedOperationalImportPreview,
  ])
  const validateAssistant = useMemo(() => {
    const basePreview = operationalImportPreviewState.status === 'ready'
      ? operationalImportPreviewState.preview
      : null
    return buildInventoryImportValidateAssistant({
      validateImportGroups,
      preview: resolvedOperationalImportPreview,
      unresolvedPossibleMatches:
        resolvedOperationalImportPreview?.summary?.unresolvedPossibleMatches ?? null,
      possibleMatchCount: listOperationalPossibleMatchRows(basePreview).length,
    })
  }, [
    validateImportGroups,
    resolvedOperationalImportPreview,
    operationalImportPreviewState,
  ])
  const standardPreview = useMemo(() => {
    if (!isStandardFormat || operationalModel) return null
    if (workspaceStockCatalog.status !== 'success') return null
    if (!Array.isArray(workspaceStorages)) return null
    return buildStandardInventoryImportPreview({
      parseResult,
      columnMappingSummary,
      existingStockItems: workspaceStockCatalog.items,
      workspaceStorages,
      actionOverrides: standardActionOverrides,
      quantityPolicy: importSessionPolicy.quantityPolicy,
    })
  }, [
    isStandardFormat,
    operationalModel,
    workspaceStockCatalog.status,
    workspaceStockCatalog.items,
    workspaceStorages,
    parseResult,
    columnMappingSummary,
    standardActionOverrides,
    importSessionPolicy.quantityPolicy,
  ])

  const standardReady = Boolean(
    standardPreview?.isReady
    && !(
      importSessionPolicy.quantityPolicy === INVENTORY_IMPORT_QUANTITY_POLICY.OPENING_STOCK
      && (standardPreview?.counts?.link ?? 0) > 0
      && !importSessionPolicy.existingQuantityOverwriteConfirmed
    ),
  )
  const summaryEligibility = useMemo(() => (
    standardPreview && !operationalModel
      ? {
          isReady: standardReady,
          counts: standardPreview.counts,
        }
      : readyEligibility
  ), [standardPreview, operationalModel, standardReady, readyEligibility])

  const stepSummary = useMemo(() => buildInventoryImportStepSummary({
    wizardView,
    selectedFile,
    selectedWorksheetName,
    parseResult,
    columnMappingSummary,
    operationalModel,
    validateImportGroups,
    readyEligibility: summaryEligibility,
    importSessionPolicy,
  }), [
    wizardView,
    selectedFile,
    selectedWorksheetName,
    parseResult,
    columnMappingSummary,
    operationalModel,
    validateImportGroups,
    importSessionPolicy,
    summaryEligibility,
  ])

  const newProductCategoryOptions = useMemo(() => (
    inventoryNewProductDrafts.listNewProductCategoryOptions({
      catalogItems: workspaceStockCatalog.items,
      preview: resolutionOperationalImportPreview,
    })
  ), [workspaceStockCatalog.items, resolutionOperationalImportPreview])

  const progressStep = wizardView === 'ready' || wizardView === 'completed'
    ? 5
    : wizardView === 'preview'
      ? 4
      : wizardView === 'data'
        ? 3
        : wizardView === 'columns'
          ? 2
          : 1

  function resetWorksheetState() {
    setWorksheetOptions([])
    setSelectedWorksheetName('')
  }

  function resetImportApplyState() {
    importApplySessionIdRef.current = null
    importApplySessionReadyRef.current = false
    applyLockRef.current = false
    setIsApplyingImport(false)
    setApplyImportError('')
    setApplyImportResult(null)
    setUndoEligibility(null)
    setUndoConfirmOpen(false)
    setUndoError('')
    setUndoCompleted(false)
    setIsUndoingImport(false)
  }

  function clearDetectionAndParse() {
    setParseResult(null)
    setColumnFieldOverrides({})
    setFormatDetection(null)
    setOperationalModel(null)
    setMatchResolutions({})
    setNewProductDrafts({})
    setStandardActionOverrides({})
    standardOpeningDefaultAppliedRef.current = false
    setImportSessionPolicy({ ...DEFAULT_IMPORT_SESSION_POLICY })
    resetImportApplyState()
  }

  function handleQuantityPolicyChange(nextPolicy) {
    const normalized = nextPolicy === INVENTORY_IMPORT_QUANTITY_POLICY.OPENING_STOCK
      ? INVENTORY_IMPORT_QUANTITY_POLICY.OPENING_STOCK
      : INVENTORY_IMPORT_QUANTITY_POLICY.NO_CHANGE
    setImportSessionPolicy((current) => ({
      ...current,
      quantityPolicy: normalized,
      existingQuantityOverwriteConfirmed: normalized === INVENTORY_IMPORT_QUANTITY_POLICY.OPENING_STOCK
        ? current.existingQuantityOverwriteConfirmed
        : false,
    }))
  }

  function handleOverwriteConfirmationChange(confirmed) {
    setImportSessionPolicy((current) => ({
      ...current,
      existingQuantityOverwriteConfirmed: confirmed === true,
    }))
  }

  function handleLocationFallbackChange(nextLocation) {
    const trimmed = `${nextLocation ?? ''}`.trim()
    setImportSessionPolicy((current) => ({
      ...current,
      newProductLocationFallback: trimmed === '' ? null : trimmed,
    }))
  }

  function handleMatchResolutionChange(rowKey, next) {
    setMatchResolutions((current) => ({
      ...current,
      [rowKey]: {
        decision: next.decision,
        selectedStockItemId: next.selectedStockItemId ?? null,
      },
    }))
  }

  function handleNewProductDraftChange(rowKey, next) {
    setNewProductDrafts((current) => ({
      ...current,
      [rowKey]: {
        productName: next.productName,
        category: next.category,
        unit: next.unit ?? null,
        storage: next.storage ?? null,
        supplier: next.supplier ?? '',
        supplierId: next.supplierId ?? null,
        skipped: next.skipped === true,
      },
    }))
  }

  function handleNewProductDraftsBulk(updates) {
    setNewProductDrafts((current) => {
      const next = { ...current }
      Object.entries(updates ?? {}).forEach(([rowKey, draft]) => {
        next[rowKey] = {
          productName: draft.productName,
          category: draft.category,
          unit: draft.unit ?? null,
          storage: draft.storage ?? null,
          supplier: draft.supplier ?? '',
          supplierId: draft.supplierId ?? null,
          skipped: draft.skipped === true,
        }
      })
      return next
    })
  }

  function openFilePicker() {
    if (isProcessing) return
    fileInputRef.current?.click()
  }

  function clearSelectedFile() {
    if (isProcessing) return
    setSelectedFile(null)
    setSelectionError('')
    clearDetectionAndParse()
    resetWorksheetState()
    setWizardView('upload')
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  function handleFileChange(event) {
    if (isProcessing) return
    const file = event.target.files?.[0]
    if (!file) return

    const extension = getInventoryImportFileExtension(file.name)
    if (!isAcceptedInventoryImportExtension(extension)) {
      setSelectedFile(null)
      clearDetectionAndParse()
      resetWorksheetState()
      setWizardView('upload')
      setSelectionError(
        t('Unsupported file type. Choose a .csv, .xlsx, or .xls file.'),
      )
      event.target.value = ''
      return
    }

    setSelectionError('')
    clearDetectionAndParse()
    resetWorksheetState()
    setWizardView('upload')
    setSelectedFile({
      file,
      name: file.name,
      extension,
      sizeLabel: formatInventoryImportFileSize(file.size),
    })
    event.target.value = ''
  }

  async function handleContinueFromUpload() {
    if (processingLockRef.current) return
    if (wizardView !== 'upload' || !selectedFile?.file || isProcessing) return

    processingLockRef.current = true
    setIsProcessing(true)
    setSelectionError('')
    clearDetectionAndParse()

    try {
      const extension = selectedFile.extension

      if (extension === 'csv') {
        const decoded = await inventoryImportFileDecoder.decodeInventoryImportFile(
          selectedFile.file,
        )
        const { detection, parsed, operationalModel: nextOperationalModel } = detectAndParseDecodedTable(decoded)
        setFormatDetection(detection)
        setParseResult(parsed)
        setOperationalModel(nextOperationalModel)
        resetWorksheetState()
        setWizardView('columns')
        return
      }

      const inspection = await inventoryImportFileDecoder.inspectInventoryImportWorkbook(
        selectedFile.file,
      )

      if (inspection.worksheetCount === 1) {
        const decoded = await inventoryImportFileDecoder.decodeInventoryImportWorksheet(
          selectedFile.file,
          inspection.worksheets[0].name,
        )
        const { detection, parsed, operationalModel: nextOperationalModel } = detectAndParseDecodedTable(decoded)
        setFormatDetection(detection)
        setParseResult(parsed)
        setOperationalModel(nextOperationalModel)
        resetWorksheetState()
        setWizardView('columns')
        return
      }

      setWorksheetOptions(inspection.worksheets)
      setSelectedWorksheetName('')
      clearDetectionAndParse()
      setWizardView('worksheets')
    } catch (error) {
      clearDetectionAndParse()
      setSelectionError(getSafeProcessErrorMessage(error))
    } finally {
      setIsProcessing(false)
      processingLockRef.current = false
    }
  }

  async function handleContinueFromWorksheetSelection() {
    if (processingLockRef.current) return
    if (
      wizardView !== 'worksheets'
      || !selectedFile?.file
      || !selectedWorksheetName
      || isProcessing
    ) {
      return
    }

    processingLockRef.current = true
    setIsProcessing(true)
    setSelectionError('')
    clearDetectionAndParse()

    try {
      const decoded = await inventoryImportFileDecoder.decodeInventoryImportWorksheet(
        selectedFile.file,
        selectedWorksheetName,
      )
      const { detection, parsed, operationalModel: nextOperationalModel } = detectAndParseDecodedTable(decoded)
      setFormatDetection(detection)
      setParseResult(parsed)
      setOperationalModel(nextOperationalModel)
      setWizardView('columns')
    } catch (error) {
      clearDetectionAndParse()
      setSelectionError(getSafeProcessErrorMessage(error))
    } finally {
      setIsProcessing(false)
      processingLockRef.current = false
    }
  }

  function handleBackFromWorksheets() {
    if (isProcessing) return
    resetWorksheetState()
    setSelectionError('')
    clearDetectionAndParse()
    setWizardView('upload')
  }

  function handleBackFromColumns() {
    if (isProcessing) return
    setWizardView('upload')
    setSelectionError('')
    clearDetectionAndParse()
    resetWorksheetState()
  }

  function columnsContinueBlockers() {
    return listInventoryImportColumnsContinueMessages({
      isOperational: isOperationalFormat,
      operationalProductCount: operationalModel?.summary?.productCount,
      mappings: columnMappingSummary?.mapped ?? [],
    })
  }

  function canContinueFromColumnsToReviewData() {
    return columnsContinueBlockers().length === 0
  }

  function handleColumnFieldChange(columnIndex, nextFieldId) {
    setColumnFieldOverrides((current) => {
      const next = { ...current }
      if (!nextFieldId) {
        delete next[columnIndex]
        return next
      }
      next[columnIndex] = nextFieldId
      return next
    })
  }

  function handleContinueFromColumns() {
    if (wizardView !== 'columns') return
    if (!canContinueFromColumnsToReviewData()) return
    setWizardView('data')
  }

  function handleBackFromData() {
    if (isProcessing) return
    setWizardView('columns')
  }

  function canContinueFromDataToImportPreview() {
    if (isStandardFormat && !operationalModel) {
      if (!standardRowReview || standardRowReview.rows.length === 0) return false
      if ((standardRowReview.groups?.summary?.errors ?? 0) > 0) return false
      if (!`${workspaceId ?? ''}`.trim()) return false
      if (workspaceStockCatalog.status !== 'success') return false
      if (!Array.isArray(workspaceStorages)) return false
      return true
    }
    if (operationalImportPreviewState.status === 'error') return true
    if (operationalImportPreviewState.status !== 'ready') return false
    if (!resolvedOperationalImportPreview?.summary) return false
    return resolvedOperationalImportPreview.summary.unresolvedPossibleMatches === 0
  }

  function handleContinueFromData() {
    if (wizardView !== 'data') return
    if (!canContinueFromDataToImportPreview()) return
    if (isStandardFormat && !operationalModel && !standardOpeningDefaultAppliedRef.current) {
      standardOpeningDefaultAppliedRef.current = true
      setImportSessionPolicy((current) => ({
        ...current,
        quantityPolicy: INVENTORY_IMPORT_QUANTITY_POLICY.OPENING_STOCK,
      }))
    }
    setWizardView('preview')
  }

  function handleBackFromPreview() {
    if (isProcessing) return
    setWizardView('data')
  }

  function canContinueFromPreviewToReady() {
    if (isStandardFormat && !operationalModel) return standardReady
    if (operationalImportPreviewState.status === 'error') return false
    if (operationalImportPreviewState.status !== 'ready') return false
    return readyEligibility?.isReady === true
  }

  function handleContinueFromPreview() {
    if (wizardView !== 'preview') return
    if (!canContinueFromPreviewToReady()) return
    setApplyImportError('')
    setWizardView('ready')
  }

  function handleBackFromReady() {
    if (isProcessing || isApplyingImport) return
    // Abandon staged session identity so a later Apply can restage changed review.
    importApplySessionIdRef.current = null
    importApplySessionReadyRef.current = false
    setApplyImportError('')
    setWizardView('preview')
  }

  /**
   * Review → create (once) → stage → mark ready → apply → completion.
   */
  async function handleApplyImport() {
    if (applyLockRef.current || isApplyingImport) return
    if (wizardView !== 'ready') return
    const usingStandard = isStandardFormat && !operationalModel && standardReady && standardPreview
    if (!usingStandard && !readyEligibility?.isReady) return
    if (!usingStandard && !resolvedOperationalImportPreview) return
    if (!selectedFile) return

    const normalizedWorkspaceId = `${workspaceId ?? ''}`.trim()
    if (!normalizedWorkspaceId) {
      setApplyImportError(t('Workspace is required to apply this import.'))
      return
    }

    applyLockRef.current = true
    setIsApplyingImport(true)
    setApplyImportError('')

    try {
      const stagingPayload = usingStandard
        ? buildStandardInventoryImportStagingPayload({
          workspaceId: normalizedWorkspaceId,
          selectedFile,
          selectedWorksheetName,
          headerRowNumber: parseResult?.headerRowNumber ?? null,
          preview: standardPreview,
          policy: importSessionPolicy,
          mapping: columnMappingSummary ?? {},
        })
        : buildInventoryImportStagingPayload({
          workspaceId: normalizedWorkspaceId,
          selectedFile,
          selectedWorksheetName,
          headerRowNumber: parseResult?.headerRowNumber ?? null,
          sourceFormat: formatDetection?.signals?.sourceFormat ?? selectedFile.extension ?? null,
          preview: resolvedOperationalImportPreview,
          policy: importPolicyWithLocationBindings,
          eligibility: readyEligibility,
        })

      let sessionId = importApplySessionIdRef.current
      if (!sessionId) {
        const created = await createInventoryImportSession({
          workspaceId: normalizedWorkspaceId,
          sourceFilename: stagingPayload.session.source_filename,
          sourceFormat: stagingPayload.session.source_format,
          sourceFileSizeBytes: stagingPayload.session.source_file_size_bytes,
          sourceFingerprint: stagingPayload.session.source_fingerprint,
          selectedSheet: stagingPayload.session.selected_sheet,
          headerRowNumber: stagingPayload.session.header_row_number,
          parserVersion: stagingPayload.session.parser_version,
          normalizationVersion: stagingPayload.session.normalization_version,
          validationVersion: stagingPayload.session.validation_version,
          contractVersion: stagingPayload.session.contract_version,
          mapping: stagingPayload.session.mapping,
          confirmations: stagingPayload.session.confirmations,
          sourceMetadata: stagingPayload.session.source_metadata,
          stagingVersion: stagingPayload.stagingVersion,
        })
        sessionId = `${created.sessionId ?? ''}`.trim()
        if (!sessionId) {
          throw new Error('Create inventory import session returned no session.')
        }
        importApplySessionIdRef.current = sessionId
        importApplySessionReadyRef.current = false
      }

      if (!importApplySessionReadyRef.current) {
        await stageInventoryImportRows({
          workspaceId: normalizedWorkspaceId,
          sessionId,
          rows: stagingPayload.rows,
        })
        await markInventoryImportSessionReady({
          workspaceId: normalizedWorkspaceId,
          sessionId,
        })
        importApplySessionReadyRef.current = true
      }

      const applyIdempotencyKey = createInventoryImportApplyIdempotencyKey()
      const result = await applyInventoryImportSession({
        workspaceId: normalizedWorkspaceId,
        sessionId,
        applyIdempotencyKey,
      })
      setApplyImportResult(result)
      setWizardView('completed')
    } catch (error) {
      setApplyImportError(formatInventoryImportWizardError(error))
    } finally {
      setIsApplyingImport(false)
      applyLockRef.current = false
    }
  }

  async function handleConfirmUndo() {
    if (isUndoingImport) return
    const sessionId = `${applyImportResult?.sessionId ?? importApplySessionIdRef.current ?? ''}`.trim()
    const normalizedWorkspaceId = `${workspaceId ?? ''}`.trim()
    if (!sessionId || !normalizedWorkspaceId) return
    setIsUndoingImport(true)
    setUndoError('')
    try {
      await undoInventoryImportSession({
        workspaceId: normalizedWorkspaceId,
        sessionId,
      })
      setUndoCompleted(true)
      setUndoConfirmOpen(false)
      setUndoEligibility(null)
    } catch (error) {
      setUndoError(formatInventoryImportWizardError(error, t('Failed to undo this import.')))
    } finally {
      setIsUndoingImport(false)
    }
  }

  useEffect(() => {
    if (wizardView !== 'completed' || undoCompleted) return undefined
    const sessionId = `${applyImportResult?.sessionId ?? importApplySessionIdRef.current ?? ''}`.trim()
    const normalizedWorkspaceId = `${workspaceId ?? ''}`.trim()
    if (!sessionId || !normalizedWorkspaceId) return undefined
    let cancelled = false
    checkInventoryImportUndoEligibility({
      workspaceId: normalizedWorkspaceId,
      sessionId,
    }).then((result) => {
      if (!cancelled) setUndoEligibility(result?.allowed === true ? result : null)
    }).catch(() => {
      if (!cancelled) setUndoEligibility(null)
    })
    return () => {
      cancelled = true
    }
  }, [
    wizardView,
    undoCompleted,
    applyImportResult,
    workspaceId,
    checkInventoryImportUndoEligibility,
  ])

  const hasSelectedFile = selectedFile != null
  const showUploadFooter = hasSelectedFile && wizardView === 'upload'
  const showWorksheetFooter = wizardView === 'worksheets'
  const showColumnsFooter = wizardView === 'columns'
  const showDataFooter = wizardView === 'data'
  const showPreviewFooter = wizardView === 'preview'
  const showReadyFooter = wizardView === 'ready'
  const showCompletedFooter = wizardView === 'completed'
  const columnsContinueMessages = columnsContinueBlockers()
  const canContinueFromColumns = columnsContinueMessages.length === 0
  const canContinueFromData = canContinueFromDataToImportPreview()
  const canContinueFromPreview = canContinueFromPreviewToReady()
  const canApplyImport = (
    !isApplyingImport
    && Boolean(`${workspaceId ?? ''}`.trim())
    && Boolean(selectedFile)
    && (
      (
        readyEligibility?.isReady === true
        && Boolean(resolvedOperationalImportPreview)
      )
      || (isStandardFormat && !operationalModel && standardReady)
    )
  )
  const applyProcessedTotal = applyImportResult
    ? (
      applyImportResult.eligibleRowCount
      ?? (
        (Number(applyImportResult.createdCount) || 0)
        + (Number(applyImportResult.linkedCount) || 0)
        + (Number(applyImportResult.skippedCount) || 0)
      )
    )
    : null
  const reviewDataContinueMessages = wizardView === 'data' && isStandardFormat && !operationalModel
    ? (
      canContinueFromData
        ? []
        : [
          ...(!`${workspaceId ?? ''}`.trim()
            ? ['A workspace is required before this list can be previewed.']
            : []),
          ...(workspaceStockCatalog.status === 'loading' || (
            `${workspaceId ?? ''}`.trim() && workspaceStorages == null
          )
            ? ['Loading workspace stock…']
            : []),
          ...(workspaceStockCatalog.status === 'error'
            ? ['Unable to load workspace stock']
            : []),
          ...((standardRowReview?.groups?.summary?.errors ?? 0) > 0
            ? ['Fix rows that need attention before preview.']
            : []),
          ...(
            `${workspaceId ?? ''}`.trim()
            && workspaceStockCatalog.status === 'success'
            && Array.isArray(workspaceStorages)
            && (standardRowReview?.groups?.summary?.errors ?? 0) === 0
            && !canContinueFromData
              ? ['Finish required validation before continuing.']
              : []
          ),
        ]
    )
    : listInventoryImportReviewDataContinueMessages({
      canContinue: canContinueFromData,
      previewStatus: operationalImportPreviewState.status,
      unresolvedPossibleMatches:
        resolvedOperationalImportPreview?.summary?.unresolvedPossibleMatches ?? null,
    })
  const previewContinueMessages = isStandardFormat && !operationalModel
    ? (canContinueFromPreview ? [] : listStandardImportContinueMessages(standardPreview, importSessionPolicy))
    : listInventoryImportPreviewContinueMessages({
      canContinue: canContinueFromPreview,
      eligibility: readyEligibility,
    })
  const linkedOpeningCount = isStandardFormat && !operationalModel
    ? (standardPreview?.counts?.link ?? 0)
    : (readyEligibility?.quantity?.linkedItemsAffectedByOpeningStock ?? 0)
  const showOverwriteConfirmation = (
    importSessionPolicy.quantityPolicy === INVENTORY_IMPORT_QUANTITY_POLICY.OPENING_STOCK
    && linkedOpeningCount > 0
  )
  const showLocationFallbackControl = (readyEligibility?.counts?.create ?? 0) > 0
  const locationFallbackAffectedCount = importSessionPolicy.newProductLocationFallback
    ? (readyEligibility?.location?.fallbackAffectedRowCount ?? 0)
    : (readyEligibility?.location?.unresolvedCreateLocationCount ?? 0)

  return (
    <div
      className="employee-modal-backdrop inventory-import-wizard-backdrop"
      role="presentation"
    >
      <div
        className="inventory-import-wizard"
        role="dialog"
        aria-modal="true"
        aria-labelledby="inventory-import-wizard-title"
        aria-describedby="inventory-import-wizard-subtitle"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="inventory-import-wizard-header">
          <div className="inventory-import-wizard-header-copy">
            <h2
              id="inventory-import-wizard-title"
              className="inventory-import-wizard-title"
            >
              {t("Inventory Import")}
            </h2>
            <p
              id="inventory-import-wizard-subtitle"
              className="inventory-import-wizard-subtitle"
            >
              {t("Import inventory from CSV or Excel")}
            </p>
          </div>
          <div className="inventory-import-wizard-header-actions">
            <button
              type="button"
              className="ghost-btn inventory-import-wizard-exit-btn"
              onClick={typeof onClose === 'function' ? onClose : undefined}
              aria-label={t("Close")}
              disabled={isApplyingImport}
            >
              {t("Close (Exit)")}
            </button>
          </div>
        </header>

        <nav
          className="inventory-import-wizard-progress"
          aria-label={t("Import wizard progress")}
        >
          <ol className="inventory-import-wizard-steps">
            {INVENTORY_IMPORT_WIZARD_STEPS.map((step) => {
              let stateClass = ' is-upcoming'
              if (step.number < progressStep) stateClass = ' is-completed'
              else if (step.number === progressStep) stateClass = ' is-active'

              return (
                <li
                  key={step.id}
                  className={`inventory-import-wizard-step${stateClass}`}
                  aria-current={step.number === progressStep ? 'step' : undefined}
                >
                  <span className="inventory-import-wizard-step-index" aria-hidden="true">
                    {step.number < progressStep ? '✓' : step.number}
                  </span>
                  <span className="inventory-import-wizard-step-label">{step.label}</span>
                </li>
              )
            })}
          </ol>
        </nav>

        {stepSummary ? (
          <section
            className={`inventory-import-step-summary is-${stepSummary.stepId}`}
            aria-label={t("Import step summary")}
            data-step-summary={stepSummary.stepId}
            data-workspace-stock-status={
              wizardView === 'data' ? workspaceStockCatalog.status : undefined
            }
            data-workspace-stock-count={
              wizardView === 'data' && workspaceStockCatalog.status === 'success'
                ? workspaceStockCatalog.productCount
                : undefined
            }
          >
            <div className="inventory-import-step-summary-grid">
              {stepSummary.items.map((item) => (
                <div
                  key={item.id}
                  className={`inventory-import-step-summary-item${item.tone ? ` is-${item.tone}` : ''}`}
                >
                  <span className="inventory-import-step-summary-label">{item.label}</span>
                  <span className="inventory-import-step-summary-value">{item.value}</span>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <div className="inventory-import-wizard-body">
          {wizardView === 'columns' && parseResult ? (
            <div className="inventory-import-wizard-map-columns">
              <div className="inventory-import-wizard-step-hero is-map">
                <p className="inventory-import-wizard-step-kicker">{t("Step 2 · Map")}</p>
                <h3 className="inventory-import-wizard-review-title">
                  {t("Map Columns")}
                </h3>
                <p className="inventory-import-wizard-step-purpose">
                  {t("Match spreadsheet columns to ONE fields. This is not a product review.")}
                </p>
              </div>

              {formatDetection ? (
                <section
                  className={`inventory-import-wizard-format-card is-${formatDetection.format}`}
                  aria-label={t("Detected worksheet format")}
                  data-operational-category-count={operationalModel?.summary.categoryCount ?? ''}
                  data-operational-product-count={operationalModel?.summary.productCount ?? ''}
                >
                  <div className="inventory-import-wizard-format-card-head">
                    <h4 className="inventory-import-wizard-format-label">
                      {formatDetection.label}
                    </h4>
                    {formatDetection.matchStrength === 'strong' ? (
                      <span className="inventory-import-wizard-format-strength">
                        {t("Strong match")}
                      </span>
                    ) : null}
                    {formatDetection.matchStrength === 'possible' ? (
                      <span className="inventory-import-wizard-format-strength">
                        {t("Possible match")}
                      </span>
                    ) : null}
                  </div>
                  <p className="inventory-import-wizard-format-summary">
                    {formatDetection.summary}
                  </p>
                  {formatDetection.evidence.length > 0 ? (
                    <ul className="inventory-import-wizard-format-evidence">
                      {formatDetection.evidence.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  ) : null}
                  {formatDetection.format === inventoryImportFormatDetector.INVENTORY_IMPORT_FORMAT.UNKNOWN ? (
                    <p className="inventory-import-wizard-format-notice">
                      {t("You can still map the detected columns below.")}
                    </p>
                  ) : null}
                </section>
              ) : null}

              <div className="inventory-import-wizard-review-table-wrap">
                <table className="inventory-import-wizard-review-table">
                  <thead>
                    <tr>
                      <th scope="col">{t("Column")}</th>
                      <th scope="col">{t("Source Header")}</th>
                      <th scope="col">{t("ONE Field")}</th>
                      <th scope="col">{t("Status")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parseResult.headers.map((header) => {
                      const field = columnMappingSummary.mapped.find(
                        (item) => item.columnIndex === header.columnIndex,
                      ) ?? null
                      const status = getInventoryImportHeaderStatusLabel(header, field)
                      const sourceDisplay = formatInventoryImportSourceHeaderDisplay(
                        header.sourceHeader,
                        header.isBlank,
                      )

                      return (
                        <tr key={`col-${header.columnIndex}`}>
                          <td>{header.columnIndex + 1}</td>
                          <td>
                            <span
                              className={
                                header.isBlank
                                  ? 'inventory-import-wizard-header-placeholder'
                                  : undefined
                              }
                            >
                              {sourceDisplay}
                            </span>
                          </td>
                          <td>
                            <OneSelect
                              className="inventory-import-column-map-select"
                              aria-label={t('ONE field for {{name}}', { name: sourceDisplay })}
                              data-column-index={header.columnIndex}
                              value={field?.id || 'unmapped'}
                              onChange={(event) => {
                                handleColumnFieldChange(header.columnIndex, event.target.value)
                              }}
                            >
                              {INVENTORY_IMPORT_COLUMN_FIELD_OPTIONS.map((option) => (
                                <option key={option.id} value={option.id}>
                                  {t(option.label)}
                                </option>
                              ))}
                            </OneSelect>
                          </td>
                          <td>
                            <span
                              className={`inventory-import-wizard-status-pill is-${inventoryImportHeaderStatusPillClass(status)}`}
                            >
                              {t(status)}
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              <section
                className="inventory-import-map-sample"
                aria-label={t("Sample rows preview")}
              >
                <div className="inventory-import-map-sample-head">
                  <h4 className="inventory-import-map-sample-title">{t("Sample preview")}</h4>
                  <p className="inventory-import-map-sample-copy">
                    {t("Up to 5 rows so you can confirm mapping — not the full product list.")}
                  </p>
                </div>
                {mapSamplePreview.rows.length === 0 ? (
                  <p className="inventory-import-map-sample-empty" role="status">
                    {t("No data rows to preview.")}
                  </p>
                ) : (
                  <div className="inventory-import-wizard-review-table-wrap">
                    <table className="inventory-import-wizard-review-table inventory-import-map-sample-table">
                      <thead>
                        <tr>
                          {mapSamplePreview.headers.map((header, index) => (
                            <th key={`sample-h-${index}`} scope="col">{header}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {mapSamplePreview.rows.map((row, rowIndex) => (
                          <tr key={`sample-r-${rowIndex}`}>
                            {row.map((cell, cellIndex) => (
                              <td key={`sample-c-${rowIndex}-${cellIndex}`}>{cell}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          ) : null}

          {wizardView === 'data' && (operationalModel || standardRowReview) ? (
            <div className="inventory-import-wizard-validate">
              <div className="inventory-import-wizard-step-hero is-validate">
                <p className="inventory-import-wizard-step-kicker">{t("Step 3 · Validate")}</p>
                <h3 className="inventory-import-wizard-review-title">
                  {t("Validate Import")}
                </h3>
                <p className="inventory-import-wizard-step-purpose">
                  {t("Analyze import quality and fix blockers before previewing what ONE will do.")}
                </p>
              </div>

              {workspaceStockCatalog.status === 'loading' ? (
                <p className="inventory-workspace-stock-loading" role="status">
                  {t("Loading workspace stock for validation…")}
                </p>
              ) : null}

              {workspaceStockCatalog.status === 'error' ? (
                <div
                  className="inventory-operational-review-empty inventory-workspace-stock-error"
                  role="alert"
                  data-workspace-stock-status="error"
                >
                  <p className="inventory-operational-review-empty-title">
                    {t("Unable to load workspace stock")}
                  </p>
                  <p className="inventory-operational-review-empty-copy">
                    {workspaceStockCatalog.errorMessage
                      || t("Something went wrong while reading stock items for this workspace.")}
                  </p>
                </div>
              ) : null}

              {!operationalModel && standardRowReview ? (
                <section
                  className="inventory-import-standard-review"
                  aria-label={t("Validated rows")}
                  data-standard-import-review="true"
                >
                  <p className="inventory-import-wizard-step-purpose">
                    {standardRowReview.rows.length === 1
                      ? '1 row uses the column mapping from the previous step.'
                      : `${standardRowReview.rows.length} rows use the column mapping from the previous step.`}
                  </p>
                  {standardRowReview.rows.length === 0 ? (
                    <p className="inventory-import-map-sample-empty" role="status">
                      {t("No data rows to validate.")}
                    </p>
                  ) : (
                    <div className="inventory-import-wizard-review-table-wrap">
                      <table className="inventory-import-wizard-review-table">
                        <thead>
                          <tr>
                            <th scope="col">{t("Product name")}</th>
                            <th scope="col">{t("Unit")}</th>
                            <th scope="col">{t("Quantity")}</th>
                            <th scope="col">{t("Status")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {standardRowReview.rows.map((row) => (
                            <tr key={`std-${row.sourceRowNumber}`}>
                              <td>{row.productName || '—'}</td>
                              <td>{formatInventoryUnitLabel(row.unit) || '—'}</td>
                              <td>{row.quantity || '—'}</td>
                              <td>
                                {row.status}
                                {row.issues.length > 0 ? ` · ${row.issues.join(', ')}` : ''}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              ) : null}

              {operationalModel && workspaceStockCatalog.status === 'success' ? (
                <InventoryImportValidateAssistant
                  assistant={validateAssistant}
                  decisionsContent={
                    operationalImportPreviewState.status === 'ready'
                    && validateAssistant.decisions.hasDecisions
                      ? (
                        <InventoryOperationalMatchResolution
                          basePreview={operationalImportPreviewState.preview}
                          resolutions={matchResolutions}
                          onChangeResolution={handleMatchResolutionChange}
                        />
                      )
                      : null
                  }
                  newProductsContent={
                    operationalImportPreviewState.status === 'ready'
                      ? (
                        <InventoryNewProductReview
                          preview={resolutionOperationalImportPreview}
                          drafts={newProductDrafts}
                          categoryOptions={newProductCategoryOptions}
                          workspaceId={workspaceId}
                          workspaceStorages={Array.isArray(workspaceStorages) ? workspaceStorages : null}
                          quantitySourceColumns={quantitySourceColumns}
                          preferredStorageLocationKey={importSessionPolicy.newProductLocationFallback}
                          onChangeDraft={handleNewProductDraftChange}
                          onChangeDraftsBulk={handleNewProductDraftsBulk}
                        />
                      )
                      : null
                  }
                />
              ) : null}
            </div>
          ) : null}

          {wizardView === 'preview' && (operationalModel || standardPreview) ? (
            <div className="inventory-import-wizard-import-preview">
              <div className="inventory-import-wizard-step-hero is-preview">
                <p className="inventory-import-wizard-step-kicker">{t("Step 4 · Preview")}</p>
                <h3 className="inventory-import-wizard-review-title">
                  {t("Import Preview")}
                </h3>
                <p className="inventory-import-wizard-step-purpose">
                  {t("Review exactly what ONE will create, link, or skip.")}
                </p>
              </div>

              {(operationalImportPreviewState.status === 'ready' && readyEligibility) || standardPreview ? (
                <section
                  className="inventory-import-policy-panel"
                  aria-label={t("Import policies")}
                >
                  <div className="inventory-import-policy-section">
                    <h4 className="inventory-import-policy-title">
                      {t("Stock quantity policy")}
                    </h4>
                    <div
                      className="inventory-import-policy-options"
                      role="radiogroup"
                      aria-label={t("Stock quantity policy")}
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={
                          importSessionPolicy.quantityPolicy
                          === INVENTORY_IMPORT_QUANTITY_POLICY.NO_CHANGE
                        }
                        className={`inventory-import-policy-option${
                          importSessionPolicy.quantityPolicy
                          === INVENTORY_IMPORT_QUANTITY_POLICY.NO_CHANGE
                            ? ' is-selected'
                            : ''
                        }`}
                        onClick={() => handleQuantityPolicyChange(
                          INVENTORY_IMPORT_QUANTITY_POLICY.NO_CHANGE,
                        )}
                      >
                        <span className="inventory-import-policy-option-label">
                          {t("Do not change current stock quantities")}
                        </span>
                        <span className="inventory-import-policy-option-copy">
                          {t("New products will start at 0. Existing quantities will remain unchanged. No stock movements will be created.")}
                        </span>
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={
                          importSessionPolicy.quantityPolicy
                          === INVENTORY_IMPORT_QUANTITY_POLICY.OPENING_STOCK
                        }
                        className={`inventory-import-policy-option${
                          importSessionPolicy.quantityPolicy
                          === INVENTORY_IMPORT_QUANTITY_POLICY.OPENING_STOCK
                            ? ' is-selected'
                            : ''
                        }`}
                        onClick={() => handleQuantityPolicyChange(
                          INVENTORY_IMPORT_QUANTITY_POLICY.OPENING_STOCK,
                        )}
                      >
                        <span className="inventory-import-policy-option-label">
                          {t("Apply spreadsheet quantities as opening stock")}
                        </span>
                        <span className="inventory-import-policy-option-copy">
                          {t("Quantities will replace current stock values. Values are absolute, not added. Intended for onboarding or controlled initialization.")}
                        </span>
                      </button>
                    </div>
                  </div>

                  {showOverwriteConfirmation ? (
                    <label className="inventory-import-policy-confirm">
                      <input
                        type="checkbox"
                        checked={importSessionPolicy.existingQuantityOverwriteConfirmed}
                        onChange={(event) => {
                          handleOverwriteConfirmationChange(event.target.checked)
                        }}
                      />
                      <span>
                        I understand that the current quantities of
                        {' '}
                        {linkedOpeningCount}
                        {' '}
                        existing products will be replaced.
                      </span>
                    </label>
                  ) : null}

                  {showLocationFallbackControl ? (
                    <div className="inventory-import-policy-section">
                      <label
                        className="inventory-import-policy-field-label"
                        htmlFor="inventory-import-location-fallback"
                      >
                        {t("Fallback location for unresolved new products")}
                      </label>
                      <p className="inventory-import-policy-field-copy">
                        {t('Applies only to new products without a recognized location. Existing linked products keep their current location.')}
                      </p>
                      <WorkspaceStorageSelector
                        id="inventory-import-location-fallback"
                        className="inventory-import-policy-select"
                        workspaceId={workspaceId}
                        value={importSessionPolicy.newProductLocationFallback ?? ''}
                        emptyLabel={t('No fallback selected')}
                        aria-label={t("Fallback location for unresolved new products")}
                        onChange={(locationKey) => {
                          handleLocationFallbackChange(locationKey)
                        }}
                      />
                      <p className="inventory-import-policy-affected" role="status">
                        {t('{{count}} unresolved new product will use this fallback', { count: locationFallbackAffectedCount })}
                      </p>
                    </div>
                  ) : null}

                  {operationalModel && Array.isArray(workspaceStorages) ? (
                    <div
                      className="inventory-import-policy-section"
                      data-testid="inventory-import-location-bindings"
                    >
                      <p className="inventory-import-policy-field-label">
                        {t("Location quantity columns")}
                      </p>
                      <p className="inventory-import-policy-field-copy">
                        {t('Storage quantities use each product’s selected location. BAR maps to the workspace storage named Bar when present.')}
                      </p>
                      <ul className="inventory-import-eligibility-summary-list">
                        <li>
                          {t('Storage → product / fallback location')}
                          {importSessionPolicy.newProductLocationFallback
                            ? ` (${translateStockPlaceName(importSessionPolicy.newProductLocationFallback)})`
                            : ''}
                        </li>
                        <li>
                          BAR →
                          {' '}
                          {barBindingStatus?.status === 'mapped'
                            ? `${translateStockPlaceName('Bar')} (${barBindingStatus.storage?.id})`
                            : barBindingStatus?.status === 'ambiguous'
                              ? t('ambiguous Bar storage — resolve in workspace storages')
                              : 'unmapped (add a Bar storage to import BAR quantities)'}
                        </li>
                      </ul>
                      {sessionLocationBindingsPreview
                        && sessionLocationBindingsPreview.some((binding) => (
                          binding.sourceField === 'bar' && binding.bindingStatus !== 'mapped'
                        ))
                        && importSessionPolicy.quantityPolicy
                          === INVENTORY_IMPORT_QUANTITY_POLICY.OPENING_STOCK
                        ? (
                          <p className="inventory-import-policy-affected" role="status">
                            {t("Non-empty BAR cells require a mapped Bar workspace storage.")}
                          </p>
                        )
                        : null}
                    </div>
                  ) : null}

                  <div
                    className={`inventory-import-eligibility-summary${
                      summaryEligibility?.isReady ? ' is-ready' : ' is-blocked'
                    }`}
                    role="status"
                    aria-live="polite"
                  >
                    {summaryEligibility?.isReady ? (
                      <>
                        <p className="inventory-import-eligibility-summary-title">
                          {t("Ready to continue")}
                        </p>
                        <p className="inventory-import-eligibility-summary-meta">
                          {summaryEligibility.counts?.create ?? 0}
                          {' '}
                          create ·
                          {' '}
                          {summaryEligibility.counts?.link ?? 0}
                          {' '}
                          link ·
                          {' '}
                          {summaryEligibility.counts?.skip ?? 0}
                          {' '}
                          skip
                          {importSessionPolicy.quantityPolicy
                          === INVENTORY_IMPORT_QUANTITY_POLICY.OPENING_STOCK
                            ? (
                              <>
                                {' '}
                                ·
                                {' '}
                                {linkedOpeningCount}
                                {' '}
                                existing quantities replaced
                              </>
                            )
                            : null}
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="inventory-import-eligibility-summary-title">
                          {t("Resolve the remaining items before continuing")}
                        </p>
                        <ul className="inventory-import-eligibility-summary-list">
                          {(readyEligibility?.blockingReasons ?? []).map((code) => (
                            <li key={code}>
                              {getInventoryImportEligibilityBlockerLabel(code)}
                            </li>
                          ))}
                          {isStandardFormat && !operationalModel
                            ? listStandardImportContinueMessages(
                              standardPreview,
                              importSessionPolicy,
                            ).map((message) => (
                              <li key={message}>{message}</li>
                            ))
                            : null}
                        </ul>
                      </>
                    )}
                    {(readyEligibility?.warningReasons ?? []).length > 0 ? (
                      <ul className="inventory-import-eligibility-warning-list">
                        {readyEligibility.warningReasons.map((code) => (
                          <li key={code}>
                            {getInventoryImportEligibilityWarningLabel(code)}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                </section>
              ) : null}

              {operationalModel && (
                operationalImportPreviewState.status === 'ready'
                || operationalImportPreviewState.status === 'error'
              ) ? (
                <InventoryOperationalImportPreview
                  preview={resolvedOperationalImportPreview}
                  errorMessage={operationalImportPreviewState.errorMessage}
                />
              ) : null}

              {standardPreview && !operationalModel ? (
                <section
                  className="inventory-import-standard-preview"
                  aria-label={t("Standard import preview")}
                  data-standard-import-preview="true"
                >
                  <p className="inventory-import-wizard-step-purpose">
                    {t("Cost price is sent with each new product. If the cost update is not installed yet, new products are stored with cost 0.")}
                  </p>
                  <p className="inventory-import-wizard-step-purpose">
                    {t("Supplier names are saved on each product. A matching supplier record is linked, or created, only after that update is installed.")}
                  </p>
                  <div className="inventory-import-wizard-review-table-wrap">
                    <table className="inventory-import-wizard-review-table">
                      <thead>
                        <tr>
                          <th scope="col">{t("Product")}</th>
                          <th scope="col">{t("Action")}</th>
                          <th scope="col">{t("Opening stock")}</th>
                          <th scope="col">{t("Notes")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {standardPreview.rows.map((row) => (
                          <tr key={row.productKey} data-standard-product={row.productKey}>
                            <td>
                              <div>{row.name || '—'}</div>
                              <div>{formatInventoryUnitLabel(row.unit) || '—'} · {translateStockCatalogTerm(row.category || 'Other')}</div>
                            </td>
                            <td>
                              <div
                                className="inventory-import-standard-actions"
                                role="group"
                                aria-label={t('Action for {{name}}', { name: row.name || t('this row') })}
                              >
                                {row.createOffered ? (
                                  <button
                                    type="button"
                                    className={`ghost-btn inventory-import-standard-action${row.action === 'create' ? ' is-selected' : ''}`}
                                    aria-pressed={row.action === 'create'}
                                    onClick={() => {
                                      setStandardActionOverrides((current) => ({
                                        ...current,
                                        [row.productKey]: 'create',
                                      }))
                                    }}
                                  >
                                    {t("Create")}
                                  </button>
                                ) : null}
                                {row.linkOffered ? (
                                  <button
                                    type="button"
                                    className={`ghost-btn inventory-import-standard-action${row.action === 'link' ? ' is-selected' : ''}`}
                                    aria-pressed={row.action === 'link'}
                                    onClick={() => {
                                      setStandardActionOverrides((current) => ({
                                        ...current,
                                        [row.productKey]: 'link',
                                      }))
                                    }}
                                  >
                                    {t("Link")}
                                  </button>
                                ) : null}
                                {row.skipOffered ? (
                                  <button
                                    type="button"
                                    className={`ghost-btn inventory-import-standard-action${row.action === 'skip' ? ' is-selected' : ''}`}
                                    aria-pressed={row.action === 'skip'}
                                    onClick={() => {
                                      setStandardActionOverrides((current) => ({
                                        ...current,
                                        [row.productKey]: 'skip',
                                      }))
                                    }}
                                  >
                                    {t("Skip")}
                                  </button>
                                ) : null}
                              </div>
                            </td>
                            <td>
                              {row.locationQuantities.length === 0
                                ? '—'
                                : row.locationQuantities.map((location) => (
                                  `${translateStockPlaceName(location.destinationLocationKey)} ${location.parsedQuantity}`
                                )).join(', ')}
                            </td>
                            <td>{row.messages.join(' ') || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              ) : null}
            </div>
          ) : null}

          {wizardView === 'ready' && (operationalModel || standardPreview) ? (
            <div className="inventory-import-wizard-ready">
              <div className="inventory-import-wizard-step-hero is-ready">
                <p className="inventory-import-wizard-step-kicker">{t("Step 5 · Import")}</p>
                <h3 className="inventory-import-wizard-review-title">
                  {t("Ready to Import")}
                </h3>
                <p className="inventory-import-wizard-step-purpose">
                  {t("Final confirmation. Apply creates the staging session and writes stock.")}
                </p>
              </div>
              <div className="inventory-operational-review-empty" role="status">
                <p className="inventory-operational-review-empty-title">
                  {t("Ready to Import")}
                </p>
                <p className="inventory-operational-review-empty-copy">
                  Review is complete. Apply Import will create a staging session,
                  mark it ready, and apply opening stock where selected.
                </p>
              </div>
              {applyImportError ? (
                <p
                  className="inventory-import-wizard-selection-error"
                  role="alert"
                >
                  {applyImportError}
                </p>
              ) : null}
              {isApplyingImport ? (
                <p
                  className="inventory-import-wizard-processing"
                  aria-live="polite"
                >
                  {t("Applying import…")}
                </p>
              ) : null}
            </div>
          ) : null}

          {wizardView === 'completed' && applyImportResult ? (
            <div className="inventory-import-wizard-ready">
              <div className="inventory-import-wizard-review-summary">
                <h3 className="inventory-import-wizard-review-title">
                  {t("Import Complete")}
                </h3>
                <p className="inventory-import-wizard-review-meta">
                  <span>{selectedFile?.name}</span>
                  <span>{t("Apply finished")}</span>
                </p>
              </div>
              <div className="inventory-operational-review-empty" role="status">
                <p className="inventory-operational-review-empty-title">
                  {t("Import Complete")}
                </p>
                <p className="inventory-operational-review-empty-copy">
                  {t('Products created: {{count}}', { count: applyImportResult.createdCount ?? 0 })}
                </p>
                <p className="inventory-operational-review-empty-copy">
                  {t('Products linked: {{count}}', { count: applyImportResult.linkedCount ?? 0 })}
                </p>
                <p className="inventory-operational-review-empty-copy">
                  {t('Skipped rows: {{count}}', { count: applyImportResult.skippedCount ?? 0 })}
                </p>
                <p className="inventory-operational-review-empty-copy">
                  {t('Opening stock movements: {{count}}', { count: applyImportResult.movementCount ?? 0 })}
                </p>
                <p className="inventory-operational-review-empty-copy">
                  {t('Total processed: {{count}}', { count: applyProcessedTotal ?? 0 })}
                </p>
                <p className="inventory-operational-review-empty-copy">
                  {t("Done returns to Import. This import stays under Recent imports, where Undo remains available when it is still allowed.")}
                </p>
              </div>
              {undoCompleted ? (
                <p className="inventory-import-wizard-step-purpose" role="status">
                  {t("Import undone. Created products were removed.")}
                </p>
              ) : null}
              {undoEligibility?.allowed === true && !undoCompleted ? (
                <button
                  type="button"
                  className="ghost-btn inventory-import-undo-btn"
                  data-undo-import="open"
                  onClick={() => {
                    setUndoError('')
                    setUndoConfirmOpen(true)
                  }}
                >
                  {t("Undo import")}
                </button>
              ) : null}
              {undoError ? (
                <p className="inventory-import-wizard-selection-error" role="alert">
                  {undoError}
                </p>
              ) : null}
              {undoConfirmOpen ? (
                <InventoryImportUndoConfirm
                  onCancel={() => {
                    if (!isUndoingImport) setUndoConfirmOpen(false)
                  }}
                  onConfirm={handleConfirmUndo}
                  isUndoing={isUndoingImport}
                />
              ) : null}
            </div>
          ) : null}

          {wizardView === 'worksheets' ? (
            <div className="inventory-import-wizard-worksheet-card">
              <div className="inventory-import-wizard-worksheet-copy">
                <h3 className="inventory-import-wizard-worksheet-title">
                  {t("Choose Worksheet")}
                </h3>
                <p className="inventory-import-wizard-worksheet-subtitle">
                  {t("This workbook contains multiple worksheets.")}
                </p>
                <p className="inventory-import-wizard-worksheet-hint">
                  {t("Select the worksheet you want to import.")}
                </p>
              </div>

              <div
                className="inventory-import-wizard-worksheet-list"
                role="radiogroup"
                aria-label={t("Worksheets")}
              >
                {worksheetOptions.map((sheet) => {
                  const isSelected = selectedWorksheetName === sheet.name
                  return (
                    <button
                      key={sheet.name}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      className={`inventory-import-wizard-worksheet-option${isSelected ? ' is-selected' : ''}`}
                      disabled={isProcessing}
                      onClick={() => setSelectedWorksheetName(sheet.name)}
                    >
                      <span className="inventory-import-wizard-worksheet-name">
                        {sheet.name}
                      </span>
                      <span className="inventory-import-wizard-worksheet-meta">
                        {sheet.estimatedRowCount} estimated rows · {sheet.estimatedColumnCount} estimated columns
                      </span>
                    </button>
                  )
                })}
              </div>

              {isProcessing ? (
                <p
                  className="inventory-import-wizard-processing"
                  aria-live="polite"
                >
                  {t("Reading file…")}
                </p>
              ) : null}

              {selectionError ? (
                <p
                  className="inventory-import-wizard-selection-error"
                  role="alert"
                >
                  {selectionError}
                </p>
              ) : null}
            </div>
          ) : null}

          {wizardView === 'upload' ? (
            <div
              className={`inventory-import-wizard-upload-card${hasSelectedFile ? ' is-selected' : ''}`}
            >
              <label htmlFor={INVENTORY_IMPORT_FILE_INPUT_ID} className="sr-only">
                {t("Choose inventory CSV or Excel file")}
              </label>
              <input
                id={INVENTORY_IMPORT_FILE_INPUT_ID}
                ref={fileInputRef}
                type="file"
                accept={INVENTORY_IMPORT_FILE_ACCEPT}
                className="sr-only"
                onChange={handleFileChange}
                disabled={isProcessing}
              />

              {hasSelectedFile ? (
                <>
                  <div className="inventory-import-wizard-upload-visual" aria-hidden="true">
                    <span className="inventory-import-wizard-upload-icon inventory-import-wizard-upload-icon-success">
                      ✓
                    </span>
                  </div>
                  <div className="inventory-import-wizard-upload-copy">
                    <h3 className="inventory-import-wizard-upload-title">
                      {t("File selected")}
                    </h3>
                    <p className="inventory-import-wizard-selected-name">
                      {selectedFile.name}
                    </p>
                    <div className="inventory-import-wizard-selected-meta">
                      <span className="inventory-import-wizard-extension-badge">
                        .{selectedFile.extension}
                      </span>
                      <span className="inventory-import-wizard-selected-size">
                        {selectedFile.sizeLabel}
                      </span>
                    </div>
                    {isProcessing ? (
                      <p
                        className="inventory-import-wizard-processing"
                        aria-live="polite"
                      >
                        {t("Reading file…")}
                      </p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    className="primary-btn inventory-import-wizard-choose-btn"
                    onClick={openFilePicker}
                    aria-controls={INVENTORY_IMPORT_FILE_INPUT_ID}
                    disabled={isProcessing}
                  >
                    {t("Choose Different File")}
                  </button>
                </>
              ) : (
                <>
                  <div className="inventory-import-wizard-upload-visual" aria-hidden="true">
                    <span className="inventory-import-wizard-upload-icon">▤</span>
                  </div>
                  <div className="inventory-import-wizard-upload-copy">
                    <h3 className="inventory-import-wizard-upload-title">
                      {t("Upload Inventory File")}
                    </h3>
                    <p className="inventory-import-wizard-upload-description">
                      {t("Choose a CSV or Excel file to begin importing your inventory.")}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="primary-btn inventory-import-wizard-choose-btn"
                    onClick={openFilePicker}
                    aria-controls={INVENTORY_IMPORT_FILE_INPUT_ID}
                    disabled={isProcessing}
                  >
                    {t("Choose File")}
                  </button>
                </>
              )}

              {selectionError ? (
                <p
                  className="inventory-import-wizard-selection-error"
                  role="alert"
                >
                  {selectionError}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>

        {showUploadFooter ? (
          <footer className="inventory-import-wizard-footer">
            <button
              type="button"
              className="ghost-btn inventory-import-wizard-nav-btn"
              onClick={clearSelectedFile}
              disabled={isProcessing}
            >
              {t("Back")}
            </button>
            <button
              type="button"
              className="primary-btn inventory-import-wizard-nav-btn inventory-import-wizard-continue-btn"
              onClick={handleContinueFromUpload}
              disabled={isProcessing}
            >
              {t("Continue to Map Columns")}
            </button>
          </footer>
        ) : null}

        {showWorksheetFooter ? (
          <footer className="inventory-import-wizard-footer">
            <button
              type="button"
              className="ghost-btn inventory-import-wizard-nav-btn"
              onClick={handleBackFromWorksheets}
              disabled={isProcessing}
            >
              {t("Back")}
            </button>
            <button
              type="button"
              className="primary-btn inventory-import-wizard-nav-btn inventory-import-wizard-continue-btn"
              onClick={handleContinueFromWorksheetSelection}
              disabled={isProcessing || !selectedWorksheetName}
            >
              {t("Continue to Map Columns")}
            </button>
          </footer>
        ) : null}

        {showColumnsFooter ? (
          <footer className="inventory-import-wizard-footer inventory-import-wizard-footer-stack">
            <InventoryImportContinueValidationPanel messages={columnsContinueMessages} />
            <div className="inventory-import-wizard-footer-actions">
              <button
                type="button"
                className="ghost-btn inventory-import-wizard-nav-btn"
                onClick={handleBackFromColumns}
              >
                {t("Back")}
              </button>
              <button
                type="button"
                className="primary-btn inventory-import-wizard-nav-btn inventory-import-wizard-continue-btn"
                onClick={handleContinueFromColumns}
                disabled={!canContinueFromColumns}
                aria-disabled={!canContinueFromColumns ? 'true' : undefined}
              >
                {t("Continue")}
              </button>
            </div>
          </footer>
        ) : null}

        {showDataFooter ? (
          <footer className="inventory-import-wizard-footer inventory-import-wizard-footer-stack">
            <InventoryImportContinueValidationPanel messages={reviewDataContinueMessages} />
            <div className="inventory-import-wizard-footer-actions">
              <button
                type="button"
                className="ghost-btn inventory-import-wizard-nav-btn"
                onClick={handleBackFromData}
              >
                {t("Back")}
              </button>
              <button
                type="button"
                className="primary-btn inventory-import-wizard-nav-btn inventory-import-wizard-continue-btn"
                onClick={handleContinueFromData}
                disabled={!canContinueFromData}
                aria-disabled={!canContinueFromData ? 'true' : undefined}
              >
                {t("Continue")}
              </button>
            </div>
          </footer>
        ) : null}

        {showPreviewFooter ? (
          <footer className="inventory-import-wizard-footer inventory-import-wizard-footer-stack">
            <InventoryImportContinueValidationPanel messages={previewContinueMessages} />
            <div className="inventory-import-wizard-footer-actions">
              <button
                type="button"
                className="ghost-btn inventory-import-wizard-nav-btn"
                onClick={handleBackFromPreview}
              >
                {t("Back")}
              </button>
              <button
                type="button"
                className="primary-btn inventory-import-wizard-nav-btn inventory-import-wizard-continue-btn"
                onClick={handleContinueFromPreview}
                disabled={!canContinueFromPreview}
                aria-disabled={!canContinueFromPreview ? 'true' : undefined}
              >
                {t("Continue")}
              </button>
            </div>
          </footer>
        ) : null}

        {showReadyFooter ? (
          <footer className="inventory-import-wizard-footer">
            <button
              type="button"
              className="ghost-btn inventory-import-wizard-nav-btn"
              onClick={handleBackFromReady}
              disabled={isApplyingImport}
            >
              {t("Back")}
            </button>
            <button
              type="button"
              className="primary-btn inventory-import-wizard-nav-btn inventory-import-wizard-continue-btn"
              onClick={handleApplyImport}
              disabled={!canApplyImport}
              aria-disabled={!canApplyImport ? 'true' : undefined}
            >
              {isApplyingImport ? 'Applying…' : t("Apply Import")}
            </button>
          </footer>
        ) : null}

        {showCompletedFooter ? (
          <footer className="inventory-import-wizard-footer">
            <button
              type="button"
              className="primary-btn inventory-import-wizard-nav-btn inventory-import-wizard-continue-btn"
              onClick={() => {
                if (typeof onClose === 'function') onClose()
              }}
            >
              {t("Done")}
            </button>
          </footer>
        ) : null}
      </div>
    </div>
  )
}
