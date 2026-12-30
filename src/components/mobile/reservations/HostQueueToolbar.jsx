import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { clampOverlayLeft, readCssPx } from '../../../lib/safeInline'
import { HOST_QUEUE_FILTER_MENU_SECTIONS } from '../../../lib/hostQueuePipeline'
import { t } from '../../../i18n/i18n'
import { useCloseAnchoredMenuOnScroll } from '../../../lib/anchoredMenu'

const MENU_MARGIN = 8
const MENU_Z_INDEX = 11990

function computeMenuPosition(anchorRect, menuWidth, menuHeight) {
  const viewport = window.visualViewport
  const viewportWidth = viewport?.width || window.innerWidth
  const viewportHeight = viewport?.height || window.innerHeight
  const offsetTop = viewport?.offsetTop || 0
  const offsetLeft = viewport?.offsetLeft || 0
  const safeTop = Math.max(readCssPx('--one-safe-area-top'), 0)
  const safeBottom = Math.max(readCssPx('--one-safe-area-bottom'), 0)
  const topLimit = offsetTop + safeTop + MENU_MARGIN
  const bottomLimit = offsetTop + viewportHeight - safeBottom - MENU_MARGIN

  let left = anchorRect.left
  let top = anchorRect.bottom + MENU_MARGIN

  left = clampOverlayLeft(left - offsetLeft, menuWidth, viewportWidth, MENU_MARGIN) + offsetLeft

  const available = Math.max(120, bottomLimit - topLimit)
  const usedHeight = Math.min(menuHeight, available)

  if (top + usedHeight > bottomLimit) {
    const above = anchorRect.top - MENU_MARGIN - usedHeight
    top = above >= topLimit ? above : topLimit
  }
  top = Math.max(topLimit, Math.min(top, Math.max(topLimit, bottomLimit - usedHeight)))

  return {
    top,
    left,
    maxHeight: Math.max(80, bottomLimit - top),
  }
}

function HostQueueToolbarMenu({
  label,
  compactLabel = '',
  ariaLabel,
  options = [],
  sections = null,
  selectedId = null,
  selectedIds = [],
  onSelect,
  onToggle,
  multiSelect = false,
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [anchorRect, setAnchorRect] = useState(null)
  const buttonRef = useRef(null)
  const panelRef = useRef(null)
  const [position, setPosition] = useState({ top: 0, left: 0 })
  const [isPositioned, setIsPositioned] = useState(false)

  useLayoutEffect(() => {
    if (!isOpen || !anchorRect || !panelRef.current) {
      setIsPositioned(false)
      return
    }

    const { width, height } = panelRef.current.getBoundingClientRect()
    setPosition(computeMenuPosition(anchorRect, width, height))
    setIsPositioned(true)
  }, [anchorRect, isOpen, options.length, sections, selectedId, selectedIds.join('|')])

  const renderMenuOption = (option) => {
    const isSelected = multiSelect
      ? selectedIds.includes(option.id)
      : selectedId === option.id

    return (
      <li key={option.id}>
        <button
          type="button"
          role="option"
          aria-selected={isSelected}
          className={`host-queue-toolbar-menu-item${isSelected ? ' is-selected' : ''}`}
          onClick={() => {
            if (multiSelect) {
              onToggle?.(option.id)
              return
            }
            onSelect?.(option.id)
            setIsOpen(false)
          }}
        >
          <span>{t(option.label)}</span>
          {isSelected ? <span aria-hidden="true">✓</span> : null}
        </button>
      </li>
    )
  }

  const menuOptions = sections ?? [{ options }]

  useEffect(() => {
    if (!isOpen) return undefined

    const handlePointerDown = (event) => {
      if (panelRef.current?.contains(event.target) || buttonRef.current?.contains(event.target)) {
        return
      }
      setIsOpen(false)
    }

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setIsOpen(false)
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])

  useCloseAnchoredMenuOnScroll(isOpen, () => setIsOpen(false), panelRef)

  const handleOpen = () => {
    const rect = buttonRef.current?.getBoundingClientRect()
    if (!rect) return
    setAnchorRect(rect)
    setIsOpen((current) => !current)
  }

  const menu = isOpen ? createPortal(
    <div
      ref={panelRef}
      className={`host-queue-toolbar-menu${isPositioned ? ' is-visible' : ''}`}
      style={{
        top: position.top,
        left: position.left,
        maxHeight: position.maxHeight,
        zIndex: MENU_Z_INDEX,
        overflowY: 'auto',
        WebkitOverflowScrolling: 'touch',
      }}
      role="dialog"
      aria-label={ariaLabel}
    >
      <ul className="host-queue-toolbar-menu-list" role="listbox" aria-label={ariaLabel}>
        {menuOptions.map((section, index) => (
          <li
            key={section.label ?? `section-${index}`}
            className={`host-queue-toolbar-menu-section${section.label ? ' has-label' : ''}`}
          >
            {section.label ? (
              <p className="host-queue-toolbar-menu-section-label">{section.label}</p>
            ) : null}
            <ul className="host-queue-toolbar-menu-section-list">
              {section.options.map((option) => renderMenuOption(option))}
            </ul>
          </li>
        ))}
      </ul>
    </div>,
    document.body,
  ) : null

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`host-queue-toolbar-btn${isOpen ? ' is-open' : ''}`}
        aria-label={ariaLabel}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        onClick={handleOpen}
      >
        <span className="host-queue-toolbar-label">{label}</span>
        {compactLabel ? (
          <span className="host-queue-toolbar-label-short">{compactLabel}</span>
        ) : null}
        <span aria-hidden="true"> ▾</span>
      </button>
      {menu}
    </>
  )
}

export function HostQueueToolbar({
  areaOptions = [],
  areaFilterId,
  onAreaFilterChange,
  activeFilterIds = [],
  onToggleFilter,
  onClearFilters,
  sortId,
  onSortChange,
  sortOptions = [],
}) {
  const activeFilterCount = activeFilterIds.filter((entry) => entry && entry !== 'all').length
  const selectedArea = areaOptions.find((entry) => entry.id === areaFilterId)
  const selectedSort = sortOptions.find((entry) => entry.id === sortId)

  return (
    <div className="host-queue-toolbar" role="toolbar" aria-label={t("Host queue filters")}>
      <HostQueueToolbarMenu
        label={t("Area · {{name}}", { name: selectedArea?.label ?? t("All areas") })}
        compactLabel={t("Area")}
        ariaLabel={t("Area filter, {{name}}", { name: selectedArea?.label ?? t("All areas") })}
        options={areaOptions}
        selectedId={areaFilterId}
        onSelect={onAreaFilterChange}
      />
      <HostQueueToolbarMenu
        label={activeFilterCount > 0 ? t("Filter · {{count}}", { count: activeFilterCount }) : t("Filter")}
        compactLabel={t("Filter")}
        ariaLabel={t("Operational filters")}
        sections={HOST_QUEUE_FILTER_MENU_SECTIONS}
        selectedIds={activeFilterIds}
        onToggle={onToggleFilter}
        multiSelect
      />
      <HostQueueToolbarMenu
        label={t("Sort · {{name}}", { name: selectedSort?.label ?? t("Time") })}
        compactLabel={t("Sort")}
        ariaLabel={t("Sort reservations, {{name}}", { name: selectedSort?.label ?? t("Time") })}
        options={sortOptions}
        selectedId={sortId}
        onSelect={onSortChange}
      />
      {activeFilterCount > 0 ? (
        <button
          type="button"
          className="host-queue-toolbar-clear"
          onClick={onClearFilters}
        >
          {t("Clear filters")}
        </button>
      ) : null}
    </div>
  )
}
