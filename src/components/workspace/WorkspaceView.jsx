import { useEffect, useRef, useState } from 'react'
import { t, liveLabels } from '../../i18n/i18n'
import { LanguagePicker } from '../../i18n/LanguagePicker'
import { LIMITED_SETTINGS_SUBTITLE } from '../../lib/settingsSections'
import { WorkspaceBusinessProfileSection } from './WorkspaceBusinessProfileSection'
import { WorkspacePositionsSection } from './WorkspacePositionsSection'
import { WorkspaceVenueSetupSection } from './WorkspaceVenueSetupSection'
import { WorkspaceReservationSeatingsSection } from './WorkspaceReservationSeatingsSection'
import { WorkspaceTeamSection } from './WorkspaceTeamSection'
import { WorkspaceSystemSection } from './WorkspaceSystemSection'
import { PrivacySettingsSection } from '../privacy/PrivacySections'
import { OnlineReservationsSection } from './OnlineReservationsSection'

const WORKSPACE_SECTIONS = liveLabels(() => ([
  { id: 'profile', label: t("Business Profile"), shortLabel: 'Profile', icon: '🏢' },
  { id: 'positions', label: 'Positions', shortLabel: 'Positions', icon: '👔' },
  { id: 'venue', label: t("Venue Setup"), shortLabel: 'Venue', icon: '📍' },
  { id: 'reservations', label: 'Reservations', shortLabel: 'Seatings', icon: '🍽️' },
  { id: 'team', label: 'Team', shortLabel: 'Team', icon: '👥' },
  { id: 'notifications', label: 'Notifications', shortLabel: 'Alerts', icon: '🔔' },
  { id: 'system', label: 'System', shortLabel: 'System', icon: '⚙️' },
  { id: 'privacy', label: 'Privacy', shortLabel: 'Privacy', icon: '🔒' },
]))

function readChipRow() {
  if (typeof window.matchMedia !== 'function') return false
  const wideEnoughToScroll = window.matchMedia('(max-width: 960px)').matches
  const portraitWrap = window.matchMedia('(max-width: 640px) and (orientation: portrait)').matches
  return wideEnoughToScroll && !portraitWrap
}

export function WorkspaceView({
  activeSection,
  onSectionChange,
  workspace,
  businessProfileProps,
  positionsProps,
  venueSetupProps,
  reservationSeatingsProps,
  showOnlineReservations = false,
  onlineBookingProps = null,
  teamProps,
  systemProps,
  notificationSettings = null,
  billingSection = null,
  visibleSectionIds = null,
  limitedAccess = false,
}) {
  const baseSections = Array.isArray(visibleSectionIds)
    ? WORKSPACE_SECTIONS.filter((section) => visibleSectionIds.includes(section.id))
    : WORKSPACE_SECTIONS
  const withOnline = showOnlineReservations
    ? [
      ...baseSections.slice(0, baseSections.findIndex((section) => section.id === 'reservations') + 1),
      { id: 'online', label: 'Online reservations', shortLabel: 'Booking link', icon: '🔗' },
      ...baseSections.slice(baseSections.findIndex((section) => section.id === 'reservations') + 1),
    ].filter((section, index, list) => list.findIndex((entry) => entry.id === section.id) === index)
    : baseSections
  const sections = withOnline.concat(billingSection ? [{ id: 'billing', label: t("Plans & billing"), shortLabel: 'Billing', icon: '✦' }] : [])
  const sectionKey = sections.map((section) => section.id).join('|')
  const sectionIds = new Set(sections.map((section) => section.id))
  const resolvedSection = sectionIds.has(activeSection)
    ? activeSection
    : (sections[0]?.id ?? activeSection)
  const scrollerRef = useRef(null)
  const [chipRow, setChipRow] = useState(readChipRow)
  const [edges, setEdges] = useState({ start: false, end: false })

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined
    const widthQuery = window.matchMedia('(max-width: 960px)')
    const portraitQuery = window.matchMedia('(max-width: 640px) and (orientation: portrait)')
    const sync = () => setChipRow(readChipRow())
    sync()
    widthQuery.addEventListener?.('change', sync)
    portraitQuery.addEventListener?.('change', sync)
    return () => {
      widthQuery.removeEventListener?.('change', sync)
      portraitQuery.removeEventListener?.('change', sync)
    }
  }, [])

  useEffect(() => {
    const el = scrollerRef.current
    if (!el) return undefined
    const update = () => {
      const style = getComputedStyle(el)
      const gap = Number.parseFloat(style.columnGap) || Number.parseFloat(style.gap) || 0
      const kids = [...el.children]
      const content = kids.reduce((sum, kid, index) => (
        sum + kid.getBoundingClientRect().width + (index > 0 ? gap : 0)
      ), 0)
      const hidden = content - el.clientWidth
      setEdges({
        start: hidden > 8 && el.scrollLeft > 8,
        end: hidden > 8 && el.scrollLeft + el.clientWidth < content - 8,
      })
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null
    observer?.observe(el)
    return () => {
      el.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      observer?.disconnect()
    }
  }, [sectionKey, chipRow])

  const scrollNav = (direction) => {
    const el = scrollerRef.current
    if (!el) return
    el.scrollBy({ left: direction * Math.max(140, el.clientWidth * 0.6), behavior: 'smooth' })
  }

  const navClass = [
    'workspace-nav',
    chipRow && edges.start ? 'can-scroll-start' : '',
    chipRow && edges.end ? 'can-scroll-end' : '',
  ].filter(Boolean).join(' ')

  return (
    <section className="staff-page workspace-page">
      <LanguagePicker className="mobile-profile-language" />
      {limitedAccess ? (
        <p className="workspace-limited-note">{t(LIMITED_SETTINGS_SUBTITLE)}.</p>
      ) : null}
      <div className="workspace-layout">
        <aside className={navClass} aria-label={t("Settings sections")}>
          {chipRow && edges.start ? (
            <button
              type="button"
              className="workspace-nav-chevron is-start"
              aria-label={t("Earlier settings sections")}
              onClick={() => scrollNav(-1)}
            >
              ‹
            </button>
          ) : null}
          <div className="workspace-nav-links" ref={scrollerRef}>
            {sections.map((section) => (
              <button
                key={section.id}
                type="button"
                className={`workspace-nav-link${resolvedSection === section.id ? ' active' : ''}`}
                data-help={`settings.${section.id}`}
                data-help-nav=""
                onClick={() => onSectionChange(section.id)}
              >
                <span className="workspace-nav-icon" aria-hidden="true">{section.icon}</span>
                <span className="workspace-nav-label">
                  <span className="workspace-nav-label-full">{t(section.label)}</span>
                  <span className="workspace-nav-label-short">{t(section.shortLabel)}</span>
                </span>
              </button>
            ))}
          </div>
          {chipRow && edges.end ? (
            <button
              type="button"
              className="workspace-nav-chevron is-end"
              aria-label={t("More settings sections")}
              onClick={() => scrollNav(1)}
            >
              ›
            </button>
          ) : null}
        </aside>

        <div className="workspace-content">
          {resolvedSection === 'profile' ? (
            <WorkspaceBusinessProfileSection {...businessProfileProps} />
          ) : null}
          {resolvedSection === 'positions' ? (
            <WorkspacePositionsSection {...positionsProps} />
          ) : null}
          {resolvedSection === 'venue' ? (
            <WorkspaceVenueSetupSection {...venueSetupProps} />
          ) : null}
          {resolvedSection === 'reservations' ? (
            <WorkspaceReservationSeatingsSection {...reservationSeatingsProps} />
          ) : null}
          {resolvedSection === 'online' && showOnlineReservations ? (
            <OnlineReservationsSection {...(onlineBookingProps || {})} />
          ) : null}
          {resolvedSection === 'team' ? (
            <WorkspaceTeamSection {...teamProps} workspace={workspace} />
          ) : null}
          {resolvedSection === 'notifications' ? notificationSettings : null}
          {resolvedSection === 'system' ? (
            <WorkspaceSystemSection {...systemProps} />
          ) : null}
          {resolvedSection === 'privacy' ? <PrivacySettingsSection /> : null}
          {resolvedSection === 'billing' ? billingSection : null}
        </div>
      </div>
    </section>
  )
}
