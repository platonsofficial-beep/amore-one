import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { t } from '../i18n/i18n'
import { useCloseAnchoredMenuOnScroll } from '../lib/anchoredMenu'
import { parseOneSelectOptions } from '../lib/oneSelectOptions'
import './oneSelect.css'

/**
 * ONE picker — the app-wide replacement for the native <select>.
 *
 * Drop-in: callers keep writing <OneSelect value onChange><option …/></OneSelect>
 * exactly as they wrote <select>, and onChange still receives an event whose
 * target.value is the chosen value. The visible control is a ONE-styled
 * button opening a portalled list (never the iOS native picker, Platon
 * 2026-12-30); a visually-hidden backing <select> keeps form semantics
 * (name/required/submission) and is never tappable or tabbable.
 *
 * Long lists (products, timezones…) get a search field; short ones and
 * hour/minute-style numeric lists do not. Scrolling outside the list closes
 * it instead of leaving it floating away from its field, matching every
 * other anchored menu in the app.
 */

const SEARCH_MIN_OPTIONS = 16

export function OneSelect({
  value,
  defaultValue,
  onChange,
  children,
  className = '',
  disabled = false,
  required = false,
  id,
  name,
  style,
  title,
  onBlur,
  onFocus,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
  ...rest
}) {
  const generatedId = useId()
  const fieldId = id ?? generatedId
  const menuId = `${fieldId}-one-select-menu`
  const groups = useMemo(() => parseOneSelectOptions(children), [children])
  const options = useMemo(() => groups.flatMap((group) => group.options), [groups])

  const [uncontrolledValue, setUncontrolledValue] = useState(
    () => (defaultValue == null ? (options[0]?.value ?? '') : `${defaultValue}`),
  )
  const currentValue = value == null ? uncontrolledValue : `${value}`
  const selected = options.find((option) => option.value === currentValue) ?? null
  const isPlaceholder = !selected || selected.value === ''

  const [isOpen, setIsOpen] = useState(false)
  const [menuStyle, setMenuStyle] = useState(null)
  const [query, setQuery] = useState('')
  const [searchFocused, setSearchFocused] = useState(false)
  const triggerRef = useRef(null)
  const menuRef = useRef(null)
  const searchRef = useRef(null)

  const searchable = options.length > SEARCH_MIN_OPTIONS
    && options.some((option) => option.label.length > 4)
  const visibleGroups = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return groups
    return groups
      .map((group) => ({
        ...group,
        options: group.options.filter((option) => option.label.toLowerCase().includes(needle)),
      }))
      .filter((group) => group.options.length > 0)
  }, [groups, query])

  const close = () => {
    setIsOpen(false)
    setQuery('')
    setSearchFocused(false)
  }

  useEffect(() => {
    if (disabled) close()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled])

  useEffect(() => {
    if (!isOpen) return undefined
    const handlePointerDown = (event) => {
      if (triggerRef.current?.contains(event.target)) return
      if (menuRef.current?.contains(event.target)) return
      close()
    }
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        close()
        triggerRef.current?.focus({ preventScroll: true })
      }
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen])

  // Page scroll / keyboard pan closes the list instead of detaching it.
  // While the search field is focused the keyboard is ours, so the viewport
  // change must not dismiss the picker (it repositions instead).
  useCloseAnchoredMenuOnScroll(isOpen, close, menuRef, {
    graceMs: searchFocused ? 700 : 0,
    closeOnViewportChange: !searchFocused,
  })

  useLayoutEffect(() => {
    if (!isOpen) {
      setMenuStyle(null)
      return undefined
    }
    const placeMenu = () => {
      const rect = triggerRef.current?.getBoundingClientRect()
      if (!rect) return
      const viewportHeight = window.visualViewport?.height ?? window.innerHeight
      const viewportWidth = window.visualViewport?.width ?? window.innerWidth
      const width = Math.min(
        Math.max(rect.width, 180),
        Math.max(160, viewportWidth - 16),
      )
      const left = Math.min(Math.max(8, rect.left), Math.max(8, viewportWidth - width - 8))
      const spaceBelow = viewportHeight - rect.bottom - 12
      const spaceAbove = rect.top - 12
      const openUpward = spaceBelow < 220 && spaceAbove > spaceBelow
      const maxHeight = Math.max(140, Math.min(340, openUpward ? spaceAbove : spaceBelow))
      setMenuStyle({
        position: 'fixed',
        left: `${left}px`,
        width: `${width}px`,
        maxHeight: `${maxHeight}px`,
        zIndex: 12160,
        top: openUpward ? 'auto' : `${rect.bottom + 4}px`,
        bottom: openUpward ? `${window.innerHeight - rect.top + 4}px` : 'auto',
      })
    }
    placeMenu()
    window.addEventListener('resize', placeMenu)
    window.visualViewport?.addEventListener('resize', placeMenu)
    return () => {
      window.removeEventListener('resize', placeMenu)
      window.visualViewport?.removeEventListener('resize', placeMenu)
    }
  }, [isOpen, searchFocused])

  // Keep the chosen option in view when the list opens (long lists).
  // Scroll only the list itself — scrollIntoView would also scroll the page
  // under the fixed menu and close it.
  useEffect(() => {
    if (!isOpen || !menuStyle) return
    const list = menuRef.current?.querySelector('.one-select-options')
    const selectedEl = list?.querySelector('.one-select-option.is-selected')
    if (!list || !selectedEl) return
    list.scrollTop = Math.max(0, selectedEl.offsetTop - list.clientHeight / 2)
  }, [isOpen, menuStyle])

  const choose = (option) => {
    if (option.disabled) return
    if (value == null) setUncontrolledValue(option.value)
    close()
    onChange?.({
      target: { value: option.value, name: name ?? '' },
      currentTarget: { value: option.value, name: name ?? '' },
    })
    triggerRef.current?.focus({ preventScroll: true })
  }

  // Programmatic compatibility: code that set .value on the old <select>
  // and dispatched change (form helpers, tests) keeps working on the trigger.
  useEffect(() => {
    const trigger = triggerRef.current
    if (!trigger) return undefined
    const handleChange = (event) => {
      const next = `${event.target?.value ?? ''}`
      if (next === currentValue) return
      if (!options.some((option) => option.value === next && !option.disabled)) return
      if (value == null) setUncontrolledValue(next)
      onChange?.(event)
    }
    trigger.addEventListener('change', handleChange)
    return () => trigger.removeEventListener('change', handleChange)
  }, [currentValue, options, value, onChange])

  const handleTriggerKeyDown = (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!isOpen) setIsOpen(true)
    }
  }

  const handleMenuKeyDown = (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const items = Array.from(
      menuRef.current?.querySelectorAll('.one-select-option:not(:disabled)') ?? [],
    )
    if (items.length === 0) return
    event.preventDefault()
    const index = items.indexOf(document.activeElement)
    const next = event.key === 'ArrowDown'
      ? items[Math.min(items.length - 1, index + 1)]
      : items[Math.max(0, index - 1)]
    next?.focus()
  }

  return (
    <>
      <button
        {...rest}
        ref={triggerRef}
        id={fieldId}
        type="button"
        title={title}
        style={style}
        className={`${className ? `${className} ` : ''}one-select-trigger${isOpen ? ' is-open' : ''}${isPlaceholder ? ' is-empty-value' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        data-one-select-value={currentValue}
        value={currentValue}
        disabled={disabled}
        onFocus={onFocus}
        onBlur={onBlur}
        onKeyDown={handleTriggerKeyDown}
        onClick={() => {
          if (disabled) return
          if (isOpen) close()
          else setIsOpen(true)
        }}
      >
        <span className="one-select-label">{selected?.label ?? ''}</span>
        <span className="one-select-chevron" aria-hidden="true">▾</span>
      </button>

      {/* Form backing field: name/required/submission only. Never visible,
          tappable or tabbable — the button above is the control. */}
      <select
        className="one-select-backing"
        aria-hidden="true"
        tabIndex={-1}
        name={name}
        value={currentValue}
        required={required}
        disabled={disabled}
        onChange={(event) => {
          if (value == null) setUncontrolledValue(event.target.value)
          onChange?.(event)
        }}
      >
        {options.map((option, index) => (
          <option key={`${option.value}-${index}`} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>

      {isOpen && menuStyle ? createPortal(
        <div
          ref={menuRef}
          id={menuId}
          className="one-select-menu"
          role="listbox"
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          style={menuStyle}
          onKeyDown={handleMenuKeyDown}
        >
          {searchable ? (
            <div className="one-select-search">
              <input
                ref={searchRef}
                type="search"
                value={query}
                placeholder={t('Search')}
                aria-label={t('Search')}
                onChange={(event) => setQuery(event.target.value)}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setSearchFocused(false)}
              />
            </div>
          ) : null}
          <div className="one-select-options">
            {visibleGroups.map((group, groupIndex) => (
              <div key={`${group.label ?? ''}-${groupIndex}`} className="one-select-group">
                {group.label ? <div className="one-select-group-label">{group.label}</div> : null}
                {group.options.map((option, optionIndex) => (
                  <button
                    key={`${option.value}-${optionIndex}`}
                    type="button"
                    role="option"
                    aria-selected={option.value === currentValue}
                    disabled={option.disabled}
                    className={`one-select-option${option.value === currentValue ? ' is-selected' : ''}${option.value === '' ? ' is-placeholder' : ''}`}
                    data-one-select-option={option.value}
                    onClick={() => choose(option)}
                  >
                    <span className="one-select-option-check" aria-hidden="true">
                      {option.value === currentValue ? '✓' : ''}
                    </span>
                    <span className="one-select-option-label">{option.label}</span>
                  </button>
                ))}
              </div>
            ))}
            {visibleGroups.length === 0 ? (
              <div className="one-select-empty">{t('No results')}</div>
            ) : null}
          </div>
        </div>,
        document.body,
      ) : null}
    </>
  )
}
