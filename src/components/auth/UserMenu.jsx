import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../../context/AuthContext'
import { PersonAvatar } from '../identity/PersonAvatar'
import { getProfileInitials } from '../../lib/workspaceProfileUtils'
import { getWorkspaceRoleLabel } from '../../lib/membershipRoles'
import { resolveUserDisplayName } from '../../lib/userDisplayName'
import { placeUserMenuPanel } from '../../lib/userMenuPlacement'
import { readCssPx } from '../../lib/safeInline'
import { t } from '../../i18n/i18n'
import { useCloseAnchoredMenuOnScroll } from '../../lib/anchoredMenu'
import { canShowStockTour, setupGuideAudience } from '../../setupGuide/setupGuide'
import { replaySetupGuide, replayStockTour } from '../../setupGuide/SetupGuideUI'
import { readTutorial, replayTutorial, setTutorialChoice } from '../../setupGuide/tutorial'

function presentMemberName(name) {
  const trimmed = `${name ?? ''}`.trim()
  if (!trimmed) return ''
  return trimmed.split(/\s+/).map((part) => {
    const first = part.charAt(0)
    if (!first || first !== first.toLocaleLowerCase('el')) return part
    return `${first.toLocaleUpperCase('el')}${part.slice(1)}`
  }).join(' ')
}

function readSafeAreaInsets() {
  return {
    safeTop: readCssPx('--one-safe-area-top'),
    safeBottom: readCssPx('--one-safe-area-bottom'),
    safeLeft: readCssPx('--safe-l'),
    safeRight: readCssPx('--safe-r'),
  }
}

export function UserMenu({
  profileChipDisplay,
  employees = [],
  onOpenWorkspaceProfile,
  canOpenWorkspaceProfile = true,
  onOpenNotifications,
  accountActions = [],
  onAccountAction,
  variant = 'default',
}) {
  const {
    user,
    membership,
    role,
    roleLabel,
    isAuthDisabled,
    signOut,
  } = useAuth()
  const [isOpen, setIsOpen] = useState(false)
  const tutorialWorkspaceId = `${membership?.workspaceId ?? ''}`
  const [tutorialChoice, setTutorialChoiceState] = useState(function initialTutorial() {
    return readTutorial(user?.id, tutorialWorkspaceId, window.localStorage).choice
  })
  useEffect(function syncTutorial() {
    function refresh() {
      setTutorialChoiceState(readTutorial(user?.id, tutorialWorkspaceId, window.localStorage).choice)
    }
    refresh()
    window.addEventListener('one-tutorial-progress', refresh)
    return function cleanup() {
      window.removeEventListener('one-tutorial-progress', refresh)
    }
  }, [user?.id, tutorialWorkspaceId])
  const [isSigningOut, setIsSigningOut] = useState(false)
  const [placement, setPlacement] = useState(null)
  const containerRef = useRef(null)
  const triggerRef = useRef(null)
  const panelRef = useRef(null)

  useLayoutEffect(() => {
    if (!isOpen) return undefined

    const updatePlacement = (event) => {
      if (event?.target && panelRef.current?.contains(event.target)) return
      const trigger = triggerRef.current
      if (!trigger) return
      const rect = trigger.getBoundingClientRect()
      const safeArea = readSafeAreaInsets()
      setPlacement(placeUserMenuPanel(rect, {
        width: window.innerWidth,
        height: window.innerHeight,
        ...safeArea,
      }))
    }

    updatePlacement()
    window.addEventListener('resize', updatePlacement)
    return () => {
      window.removeEventListener('resize', updatePlacement)
    }
  }, [isOpen])

  useCloseAnchoredMenuOnScroll(isOpen, () => setIsOpen(false), panelRef)

  useEffect(() => {
    if (!isOpen) return undefined

    const handlePointerDown = (event) => {
      const target = event.target
      if (containerRef.current?.contains(target) || panelRef.current?.contains(target)) return
      setIsOpen(false)
    }

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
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

  const memberDisplayName = presentMemberName(
    resolveUserDisplayName({ membership, employees, user })
    || `${profileChipDisplay?.name ?? ''}`.trim(),
  ) || t("Profile not set")
  const memberEmail = `${membership?.email ?? user?.email ?? ''}`.trim()
    || (isAuthDisabled ? t("Development mode") : t("Signed in"))
  const chipInitials = getProfileInitials(memberDisplayName)

  const chipClassName = variant === 'today-compact'
    ? `profile-chip profile-chip-today-compact user-menu-trigger${profileChipDisplay.isConfigured || memberDisplayName ? '' : ' profile-chip-unconfigured'}`
    : variant === 'command'
    ? `profile-chip profile-chip-command user-menu-trigger${profileChipDisplay.isConfigured || memberDisplayName ? '' : ' profile-chip-unconfigured'}`
    : `profile-chip user-menu-trigger${profileChipDisplay.isConfigured || memberDisplayName ? '' : ' profile-chip-unconfigured'}`

  const handleOpenWorkspaceProfile = () => {
    setIsOpen(false)
    onOpenWorkspaceProfile?.()
  }

  const handleSignOut = async () => {
    setIsSigningOut(true)
    try {
      await signOut()
      setIsOpen(false)
    } finally {
      setIsSigningOut(false)
    }
  }

  const resolvedRoleLabel = roleLabel || getWorkspaceRoleLabel(membership?.role ?? role)

  return (
    <div className="user-menu" ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        className={chipClassName}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label={t("Your menu")}
        title={[memberDisplayName, resolvedRoleLabel].filter(Boolean).join(" · ") || undefined}
        data-help="header.profile"
        onClick={() => setIsOpen((current) => !current)}
      >
        <div className="profile-avatar">
          <PersonAvatar
            authUserId={user?.id || membership?.authUserId}
            memberId={membership?.id}
            employeeId={membership?.employeeId}
            name={memberDisplayName}
            fallback={chipInitials}
          />
        </div>
        {variant === 'command' || variant === 'today-compact' ? (
          <div className="profile-chip-copy">
            <strong>{memberDisplayName}</strong>
            <p className="user-menu-chip-meta">
              <span className="user-menu-role-badge">{resolvedRoleLabel}</span>
            </p>
          </div>
        ) : (
          <div>
            <strong>{memberDisplayName}</strong>
            <p className="user-menu-chip-meta">
              <span className="user-menu-role-badge">{resolvedRoleLabel}</span>
            </p>
          </div>
        )}
      </button>

      {isOpen && typeof document !== 'undefined' ? createPortal(
        <div
          ref={panelRef}
          className="user-menu-panel user-menu-panel-portaled"
          role="menu"
          aria-label={t("User menu")}
          style={placement ? {
            top: `${placement.top}px`,
            left: `${placement.left}px`,
            width: `${placement.width}px`,
            maxHeight: `${placement.maxHeight}px`,
          } : undefined}
        >
          <div className="user-menu-panel-header">
            <p className="user-menu-name">{memberDisplayName}</p>
            <span className="user-menu-role-badge user-menu-role-badge-panel">{resolvedRoleLabel}</span>
          </div>
          <p className="user-menu-email">{memberEmail}</p>
          {canOpenWorkspaceProfile ? (
            <button
              type="button"
              className="user-menu-item"
              role="menuitem"
              onClick={handleOpenWorkspaceProfile}
            >
              {t("Open Settings")}
            </button>
          ) : null}
          {onOpenNotifications ? (
            <button
              type="button"
              className="user-menu-item"
              role="menuitem"
              onClick={() => {
                setIsOpen(false)
                onOpenNotifications()
              }}
            >
              {t("Notifications")}
            </button>
          ) : null}
          {accountActions.map((action) => (
            <button
              key={action.id}
              type="button"
              className="user-menu-item"
              role="menuitem"
              onClick={() => {
                setIsOpen(false)
                onAccountAction?.(action.id)
              }}
            >
              {action.label}
            </button>
          ))}
          {setupGuideAudience(role || membership?.role) !== 'none' ? (
            <button
              type="button"
              className="user-menu-item"
              role="menuitem"
              onClick={() => {
                setIsOpen(false)
                replaySetupGuide()
              }}
            >
              {setupGuideAudience(role || membership?.role) === 'staff' ? t("Replay the tour") : t("Replay setup guide")}
            </button>
          ) : null}
          <button
            type="button"
            className="user-menu-item"
            role="menuitem"
            onClick={() => {
              setIsOpen(false)
              const next = tutorialChoice === 'yes' ? 'no' : 'yes'
              const stored = setTutorialChoice(user?.id, tutorialWorkspaceId, next, window.localStorage)
              setTutorialChoiceState(stored.choice)
              window.dispatchEvent(new CustomEvent('one-tutorial-progress', { detail: stored }))
            }}
          >
            {tutorialChoice === 'yes' ? t("Turn the tutorial off") : t("Turn the tutorial on")}
          </button>
          <button
            type="button"
            className="user-menu-item"
            role="menuitem"
            onClick={() => {
              setIsOpen(false)
              const stored = replayTutorial(user?.id, tutorialWorkspaceId, window.localStorage)
              setTutorialChoiceState(stored.choice)
              window.dispatchEvent(new CustomEvent('one-tutorial-progress', { detail: stored }))
            }}
          >
            {t("Replay guides")}
          </button>
          {canShowStockTour(role || membership?.role) ? (
            <button
              type="button"
              className="user-menu-item"
              role="menuitem"
              onClick={() => {
                setIsOpen(false)
                replayStockTour()
              }}
            >
              {t("Replay the stock tour")}
            </button>
          ) : null}
          {!isAuthDisabled ? (
            <button
              type="button"
              className="user-menu-item user-menu-item-danger"
              role="menuitem"
              onClick={handleSignOut}
              disabled={isSigningOut}
            >
              {isSigningOut ? t("Signing out…") : 'Logout'}
            </button>
          ) : null}
        </div>,
        document.body,
      ) : null}
    </div>
  )
}
