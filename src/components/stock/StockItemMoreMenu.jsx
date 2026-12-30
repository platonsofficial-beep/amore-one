import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { clampOverlayLeft } from '../../lib/safeInline'
import { t } from '../../i18n/i18n'
import { useCloseAnchoredMenuOnScroll } from '../../lib/anchoredMenu'

const MENU_Z_INDEX = 12000
const MENU_MARGIN = 8
const MOBILE_SHEET_QUERY = '(max-width: 900px), (max-height: 520px)'

const MENU_ITEMS = [
  { id: 'label-stock', type: 'label', label: 'Stock' },
  { id: 'receive', label: 'Receive delivery', group: 'operations' },
  { id: 'count', label: 'Count', group: 'operations' },
  { id: 'usage', label: 'Usage', group: 'operations' },
  { id: 'waste', label: 'Waste', group: 'operations' },
  { id: 'adjust', label: 'Adjust', group: 'operations' },
  { id: 'label-product', type: 'label', label: 'Product' },
  { id: 'edit', label: 'Edit', group: 'management' },
  { id: 'duplicate', label: 'Duplicate', group: 'management' },
  { id: 'history', label: 'History & details', group: 'management' },
  { id: 'label-status', type: 'label', label: 'Status' },
  { id: 'deactivate', label: 'Deactivate', group: 'lifecycle' },
  { id: 'sep-delete', type: 'separator' },
  { id: 'permanently_delete', label: 'Delete product', danger: true, group: 'destructive' },
]

function groupMenuSections(items) {
  const sections = []
  let current = null
  for (const entry of items) {
    if (entry.type === 'label') {
      current = { id: entry.id, label: entry.label, items: [] }
      sections.push(current)
      continue
    }
    if (!current) {
      current = { id: 'section-actions', label: '', items: [] }
      sections.push(current)
    }
    current.items.push(entry)
  }
  return sections
}

function filterBarBottom() {
  if (typeof document === 'undefined') return 0
  const bar = document.querySelector('[data-stock-compact-browse-toolbar="true"]')
  if (!bar?.getBoundingClientRect) return 0
  return bar.getBoundingClientRect().bottom
}

export function computeMenuPosition(anchorRect, menuWidth, menuHeight) {
  const viewportWidth = window.innerWidth
  const viewportHeight = window.innerHeight
  const minTop = Math.max(MENU_MARGIN, filterBarBottom() + MENU_MARGIN)
  const maxBottom = viewportHeight - MENU_MARGIN
  const safeHeight = Math.max(menuHeight, 0)

  let left = clampOverlayLeft(anchorRect.right - menuWidth, menuWidth, viewportWidth, MENU_MARGIN)

  const belowTop = anchorRect.bottom + MENU_MARGIN
  const spaceBelow = Math.max(0, maxBottom - belowTop)
  const spaceAbove = Math.max(0, anchorRect.top - MENU_MARGIN - minTop)

  let placement = 'below'
  let top = belowTop
  let maxHeight = null

  if (safeHeight <= spaceBelow) {
    placement = 'below'
    top = belowTop
  } else if (safeHeight <= spaceAbove) {
    placement = 'above'
    top = anchorRect.top - MENU_MARGIN - safeHeight
  } else if (spaceAbove > spaceBelow) {
    placement = 'above'
    maxHeight = spaceAbove
    top = Math.max(minTop, anchorRect.top - MENU_MARGIN - maxHeight)
  } else {
    placement = 'below'
    maxHeight = spaceBelow
    top = belowTop
  }

  if (top < minTop) top = minTop
  const usedHeight = maxHeight ?? safeHeight
  if (top + usedHeight > maxBottom) {
    maxHeight = Math.max(0, maxBottom - top)
  }

  return { top, left, placement, maxHeight }
}

function hasValidAnchorRect(anchorEl) {
  if (!anchorEl?.getBoundingClientRect) return false

  const rect = anchorEl.getBoundingClientRect()
  return rect.width > 0 && rect.height > 0
}

export function StockItemMoreMenu({
  isOpen,
  onClose,
  anchorEl = null,
  item = null,
  itemName = 'product',
  onUsage,
  onWaste,
  onAdjust,
  onEdit,
  onDuplicate,
  onHistory,
  onDeactivate,
  onPermanentlyDelete,
  onReceive,
  onCount,
}) {
  const panelRef = useRef(null)
  const [position, setPosition] = useState({ top: 0, left: 0, placement: 'below', maxHeight: null })
  const [isMobileSheet, setIsMobileSheet] = useState(false)
  const [isPositioned, setIsPositioned] = useState(false)

  useEffect(() => {
    if (!isOpen) {
      setIsPositioned(false)
      return undefined
    }

    const mediaQuery = window.matchMedia(MOBILE_SHEET_QUERY)
    const updateMode = () => setIsMobileSheet(mediaQuery.matches)
    updateMode()
    mediaQuery.addEventListener('change', updateMode)

    return () => mediaQuery.removeEventListener('change', updateMode)
  }, [isOpen])

  useLayoutEffect(() => {
    if (!isOpen || isMobileSheet || !hasValidAnchorRect(anchorEl) || !panelRef.current) {
      setIsPositioned(false)
      return
    }

    const anchorRect = anchorEl.getBoundingClientRect()
    const panel = panelRef.current
    const bounds = panel.getBoundingClientRect()
    const menuHeight = Math.max(bounds.height, panel.scrollHeight)
    const menuWidth = Math.max(bounds.width, panel.offsetWidth)
    setPosition(computeMenuPosition(anchorRect, menuWidth, menuHeight))
    setIsPositioned(true)
  }, [anchorEl, isMobileSheet, isOpen, itemName])

  useEffect(() => {
    if (!isOpen) return undefined

    const handlePointerDown = (event) => {
      if (panelRef.current?.contains(event.target)) return
      if (anchorEl?.contains?.(event.target)) return
      onClose()
    }

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }

    const handleReposition = () => {
      if (isMobileSheet || !hasValidAnchorRect(anchorEl) || !panelRef.current) return
      const anchorRect = anchorEl.getBoundingClientRect()
      const panel = panelRef.current
      const bounds = panel.getBoundingClientRect()
      const menuHeight = Math.max(bounds.height, panel.scrollHeight)
      const menuWidth = Math.max(bounds.width, panel.offsetWidth)
      setPosition(computeMenuPosition(anchorRect, menuWidth, menuHeight))
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('touchstart', handlePointerDown, { passive: true })
    document.addEventListener('keydown', handleKeyDown)
    window.addEventListener('resize', handleReposition)

    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('touchstart', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('resize', handleReposition)
    }
  }, [anchorEl, isMobileSheet, isOpen, onClose])

  // Dropdown mode is anchored to its row: page scroll closes it rather
  // than leaving it floating. Sheet mode owns the screen and stays.
  useCloseAnchoredMenuOnScroll(isOpen, onClose, panelRef, { enabled: !isMobileSheet })

  useEffect(() => {
    if (!isOpen || !isMobileSheet) return undefined

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [isMobileSheet, isOpen])

  if (!isOpen || typeof document === 'undefined') return null
  if (!isMobileSheet && !hasValidAnchorRect(anchorEl)) return null

  const handlers = {
    receive: onReceive,
    count: onCount,
    usage: onUsage,
    waste: onWaste,
    adjust: onAdjust,
    edit: onEdit,
    duplicate: onDuplicate,
    history: onHistory,
  }

  const handleItemClick = (id) => {
    if (id === 'deactivate') {
      // Pass the menu's captured item — do not re-read parent derived menu state
      // after closeStockItemMenu clears openCardMenuId / activeMenuItem.
      onDeactivate?.(item)
      return
    }
    if (id === 'permanently_delete') {
      onPermanentlyDelete?.(item)
      return
    }
    handlers[id]?.()
  }

  const deactivateLabel = item?.active === false ? t('Reactivate') : t('Deactivate')
  const menuSections = groupMenuSections(MENU_ITEMS)
  const [leadSection, ...followingSections] = menuSections

  const renderEntry = (entry) => {
    if (entry.type === 'separator') {
      return (
        <div
          key={entry.id}
          className="stock-item-more-menu-separator"
          role="separator"
        />
      )
    }
    const label = entry.id === 'deactivate' ? deactivateLabel : t(entry.label)
    return (
      <button
        key={entry.id}
        type="button"
        className={`stock-item-more-menu-btn${entry.danger ? ' is-danger' : ''}`}
        role="menuitem"
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()
          handleItemClick(entry.id)
        }}
      >
        {label}
      </button>
    )
  }

  const renderSection = (section) => (
    <div key={section.id} className="stock-item-more-menu-section">
      {section.label ? (
        <p className="stock-item-more-menu-label">{t(section.label)}</p>
      ) : null}
      {section.items.map(renderEntry)}
    </div>
  )

  const isPopoverReady = isMobileSheet || isPositioned

  return createPortal(
    <>
      {isPopoverReady ? (
        <div
          className={`stock-item-more-menu-backdrop${isMobileSheet ? ' is-sheet' : ''}`}
          aria-hidden="true"
          onClick={onClose}
          style={{ zIndex: MENU_Z_INDEX - 1 }}
        />
      ) : null}
      <div
        ref={panelRef}
        className={`stock-item-more-menu-panel${isMobileSheet ? ' is-sheet' : ` is-popover is-${position.placement}`}${isPopoverReady ? ' is-visible' : ''}`}
        role="menu"
        aria-label={t('More actions for {{name}}', { name: itemName })}
        style={isMobileSheet ? { zIndex: MENU_Z_INDEX } : {
          position: 'fixed',
          top: isPositioned ? `${position.top}px` : '-10000px',
          left: isPositioned ? `${position.left}px` : '-10000px',
          visibility: isPositioned ? 'visible' : 'hidden',
          zIndex: MENU_Z_INDEX,
          maxHeight: position.maxHeight ? `${position.maxHeight}px` : undefined,
        }}
        onClick={(event) => event.stopPropagation()}
      >
        {isMobileSheet ? (
          <header className="stock-item-more-menu-sheet-header">
            <span className="stock-item-more-menu-sheet-title">{itemName}</span>
            <button type="button" className="icon-btn" onClick={onClose} aria-label={t("Close menu")}>✕</button>
          </header>
        ) : null}

        <div className="stock-item-more-menu-list">
          {leadSection ? renderSection(leadSection) : null}
          {followingSections.length > 0 ? (
            <div className="stock-item-more-menu-section-stack">
              {followingSections.map(renderSection)}
            </div>
          ) : null}
        </div>
      </div>
    </>,
    document.body,
  )
}
