import { useEffect, useRef } from 'react'
import { t } from '../../i18n/i18n'

export function tabRowOverflows(nav) {
  if (!nav) return false
  return nav.scrollWidth > nav.clientWidth + 1
}

export function ModuleSectionTabs({
  sections,
  activeSection,
  onSectionChange,
  ariaLabel = 'Module sections',
  helpPrefix = '',
}) {
  const navRef = useRef(null)

  useEffect(() => {
    const nav = navRef.current
    if (!nav) return undefined
    const update = () => {
      if (tabRowOverflows(nav)) nav.setAttribute('data-overflow', 'true')
      else nav.removeAttribute('data-overflow')
    }
    update()
    // Keep the active tab fully visible by scrolling the ROW sideways
    // only. scrollIntoView also scrolls every ancestor, so on each
    // re-render (sections array identity changes) it could yank the
    // page back up to the tabs while the owner worked below them
    // (Platon 2026-12-30). Horizontal-only, and only when clipped.
    const active = nav.querySelector('.module-section-tab.active')
    if (active && tabRowOverflows(nav)) {
      const navRect = nav.getBoundingClientRect()
      const rect = active.getBoundingClientRect()
      if (rect.left < navRect.left) nav.scrollLeft += rect.left - navRect.left - 8
      else if (rect.right > navRect.right) nav.scrollLeft += rect.right - navRect.right + 8
    }
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    observer?.observe(nav)
    window.addEventListener('resize', update)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', update)
    }
    // Section ids, not the array identity: a rebuilt array with the
    // same sections must not re-run this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sections?.map((section) => section.id).join('|'), activeSection])

  if (!sections?.length || sections.length < 2) return null

  return (
    <nav ref={navRef} className="module-section-tabs" aria-label={ariaLabel}>
      {sections.map((section) => (
        <button
          key={section.id}
          type="button"
          className={`module-section-tab${activeSection === section.id ? ' active' : ''}`}
          data-help={helpPrefix ? `${helpPrefix}.${section.id}` : undefined}
          data-help-nav={helpPrefix ? '' : undefined}
          onClick={() => onSectionChange(section.id)}
          aria-current={activeSection === section.id ? 'page' : undefined}
        >
          {t(section.label)}
        </button>
      ))}
    </nav>
  )
}
