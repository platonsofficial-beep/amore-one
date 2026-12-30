import { useEffect, useRef, useState } from 'react'
import { t } from '../../i18n/i18n'
import { ModuleSectionTabs } from './ModuleSectionTabs'

export function StockSectionNav({
  primary = [],
  overflow = [],
  activeSection,
  onSectionChange,
}) {
  const [isMoreOpen, setIsMoreOpen] = useState(false)
  const moreRef = useRef(null)
  const overflowActive = overflow.some((section) => section.id === activeSection)

  useEffect(() => {
    if (!isMoreOpen) return undefined

    const handlePointerDown = (event) => {
      if (!moreRef.current?.contains(event.target)) setIsMoreOpen(false)
    }
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setIsMoreOpen(false)
    }
    // Anchored menus close when the page scrolls under them instead
    // of floating detached over unrelated content (same rule as the
    // other ONE menus). Scroll inside the menu itself keeps it open.
    const handleScroll = (event) => {
      if (!moreRef.current?.contains(event.target)) setIsMoreOpen(false)
    }
    const handleResize = () => setIsMoreOpen(false)

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('scroll', handleScroll, { capture: true, passive: true })
    window.addEventListener('resize', handleResize)
    window.addEventListener('orientationchange', handleResize)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('scroll', handleScroll, { capture: true })
      window.removeEventListener('resize', handleResize)
      window.removeEventListener('orientationchange', handleResize)
    }
  }, [isMoreOpen])

  if (!overflow.length) {
    return (
      <ModuleSectionTabs
        sections={primary}
        activeSection={activeSection}
        onSectionChange={onSectionChange}
        ariaLabel="Stock sections"
        helpPrefix="stock"
      />
    )
  }

  return (
    <div className="stock-section-nav">
      <ModuleSectionTabs
        sections={primary}
        activeSection={activeSection}
        onSectionChange={onSectionChange}
        ariaLabel="Stock sections"
        helpPrefix="stock"
      />
      <div className="stock-section-more" ref={moreRef}>
        <button
          type="button"
          className={`module-section-tab stock-section-more-btn${overflowActive ? ' active' : ''}`}
          aria-haspopup="menu"
          aria-expanded={isMoreOpen}
          aria-controls="stock-section-more-menu"
          data-testid="stock-section-more"
          data-help="stock.more-sections"
          onClick={() => setIsMoreOpen((open) => !open)}
        >
          {t('More')}
        </button>
        {isMoreOpen ? (
          <div
            id="stock-section-more-menu"
            className="stock-section-more-menu"
            role="menu"
            aria-label={t("More stock sections")}
          >
            {overflow.map((section) => (
              <button
                key={section.id}
                type="button"
                role="menuitem"
                className={`stock-section-more-item${activeSection === section.id ? ' active' : ''}`}
                data-help={`stock.${section.id}`}
                data-help-nav=""
                aria-current={activeSection === section.id ? 'page' : undefined}
                onClick={() => {
                  onSectionChange(section.id)
                  setIsMoreOpen(false)
                }}
              >
                {t(section.label)}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  )
}
