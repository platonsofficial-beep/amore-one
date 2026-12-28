import { useEffect, useState } from 'react'
import {
  MEMBER_ACCESS_AREAS,
  canShowMemberAccess,
  isMemberAccessEditable,
  levelsForMember,
  memberAccessHint,
  presetLabelForRole,
  presetLevelsForRole,
} from '../../lib/memberAccess'
import { getEmployeeLinkedMembership } from '../../services/inviteService'
import {
  fetchEmployeePendingPermissionRows,
  fetchMemberPermissionRows,
  saveEmployeePendingPermissionLevels,
  saveMemberPermissionLevels,
} from '../../services/memberPermissionService'
import { t } from '../../i18n/i18n'

const LEVEL_OPTIONS = [
  { id: 'none', label: 'None' },
  { id: 'view', label: 'View' },
  { id: 'manage', label: 'Manage' },
]

function accessChoiceLabel(label) {
  if (label === 'Off') return t("Access off")
  if (label === 'On') return t("Access on")
  return t(label)
}

function levelOptionsFor(area) {
  if (area.module !== 'stock') return LEVEL_OPTIONS
  return LEVEL_OPTIONS.map((option) => (
    option.id === 'view' ? { ...option, label: t("Take & count") } : option
  ))
}

function levelsEqual(left, right) {
  return MEMBER_ACCESS_AREAS.every((area) => left?.[area.module] === right?.[area.module])
}

export function MemberAccessPanel({
  actorRole = '',
  workspaceId = '',
  employeeId = '',
  actorMemberId = '',
  actorUserId = '',
  loadLinkedMembership = getEmployeeLinkedMembership,
  loadPermissionRows = fetchMemberPermissionRows,
  savePermissionRows = saveMemberPermissionLevels,
  loadPendingPermissionRows = fetchEmployeePendingPermissionRows,
  savePendingPermissionRows = saveEmployeePendingPermissionLevels,
}) {
  const [linkedMembership, setLinkedMembership] = useState(null)
  const [draft, setDraft] = useState(null)
  const [saved, setSaved] = useState(null)
  const [status, setStatus] = useState('idle')
  const [errorMessage, setErrorMessage] = useState('')
  const [notice, setNotice] = useState('')

  const normalizedWorkspaceId = `${workspaceId ?? ''}`.trim()
  const normalizedEmployeeId = `${employeeId ?? ''}`.trim()
  const visible = canShowMemberAccess(actorRole)

  useEffect(() => {
    if (!visible || !normalizedWorkspaceId || !normalizedEmployeeId) {
      setLinkedMembership(null)
      setDraft(null)
      setSaved(null)
      setStatus('idle')
      setErrorMessage('')
      setNotice('')
      return undefined
    }

    let cancelled = false
    setStatus('loading')
    setErrorMessage('')
    setNotice('')

    async function load() {
      try {
        const membership = await loadLinkedMembership(normalizedWorkspaceId, normalizedEmployeeId)
        if (cancelled) return
        setLinkedMembership(membership)

        if (!membership?.id) {
          // No account yet: access can still be chosen now. It is stored
          // against the employee and applied when they join.
          let pendingRows = null
          try {
            pendingRows = await loadPendingPermissionRows(normalizedWorkspaceId, normalizedEmployeeId)
          } catch (loadError) {
            console.error('[MemberAccessPanel] pending permission load error:', loadError)
            pendingRows = null
          }
          if (cancelled) return
          const pendingLevels = levelsForMember('staff', pendingRows)
          setDraft(pendingLevels)
          setSaved(pendingLevels)
          setStatus('pending')
          return
        }

        if (!isMemberAccessEditable({
          actorRole,
          targetRole: membership.role,
          targetMemberId: membership.id,
          actorMemberId,
        })) {
          setDraft(null)
          setSaved(null)
          setStatus('locked')
          return
        }

        let rows = null
        try {
          rows = await loadPermissionRows(normalizedWorkspaceId, membership.id)
        } catch (loadError) {
          console.error('[MemberAccessPanel] permission load error:', loadError)
          rows = null
        }
        if (cancelled) return

        const levels = levelsForMember(membership.role, rows)
        setDraft(levels)
        setSaved(levels)
        setStatus(rows == null ? 'preset' : 'ready')
      } catch (error) {
        if (cancelled) return
        setStatus('error')
        setErrorMessage(error?.message || t("Unable to load access right now."))
      }
    }

    load()
    return () => {
      cancelled = true
    }
  }, [
    visible,
    actorRole,
    normalizedWorkspaceId,
    normalizedEmployeeId,
    actorMemberId,
    loadLinkedMembership,
    loadPermissionRows,
    loadPendingPermissionRows,
  ])

  if (!visible) return null

  const editable = Boolean(draft) && (status === 'ready' || status === 'preset' || status === 'pending' || status === 'saving')
  const dirty = editable && draft && saved && !levelsEqual(draft, saved)
  const presetName = presetLabelForRole(linkedMembership?.role)

  const setLevel = (module, level) => {
    setNotice('')
    setErrorMessage('')
    setDraft((current) => ({ ...current, [module]: level }))
  }

  const isPending = !linkedMembership?.id

  const persistLevels = async (levels, successNotice) => {
    const pending = isPending
    setStatus('saving')
    setErrorMessage('')
    setNotice('')
    try {
      if (pending) {
        await savePendingPermissionRows({
          workspaceId: normalizedWorkspaceId,
          employeeId: normalizedEmployeeId,
          levels,
          updatedBy: `${actorUserId ?? ''}`.trim() || null,
        })
      } else {
        await savePermissionRows({
          workspaceId: normalizedWorkspaceId,
          memberId: linkedMembership.id,
          levels,
          updatedBy: `${actorUserId ?? ''}`.trim() || null,
        })
      }
      setDraft(levels)
      setSaved(levels)
      setStatus(pending ? 'pending' : 'ready')
      setNotice(successNotice)
    } catch (error) {
      setStatus(pending ? 'pending' : 'ready')
      setErrorMessage(error?.message || t("Unable to save access right now."))
    }
  }

  const handleSave = () => {
    if (!draft || status === 'saving') return
    persistLevels(draft, isPending
      ? t('Access saved. It will apply when they join ONE.')
      : t('Access saved'))
  }

  const handleReset = () => {
    if (status === 'saving') return
    const preset = presetLevelsForRole(linkedMembership?.role || 'staff')
    persistLevels(preset, t('Access reset to the role default.'))
  }

  return (
    <section className="employee-profile-drawer-section member-access" aria-label={t("Access")} data-help="setup.permissions">
      <h4 className="employee-profile-drawer-section-title">{t("Access")}</h4>
      {linkedMembership?.role ? <p className="member-access-preset">{t("Preset: {{name}}", { name: presetName })}</p> : null}

      {status === 'loading' || status === 'saving' ? (
        <p className="member-access-status">{status === 'saving' ? t("Saving access…") : t("Loading access…")}</p>
      ) : null}
      {status === 'pending' || (status === 'saving' && isPending) ? (
        <p className="member-access-status">{t("No ONE account yet. Set their access now and it will apply when they join.")}</p>
      ) : null}
      {status === 'locked' ? (
        <p className="member-access-locked">{t("Full access (owner)")}</p>
      ) : null}
      {errorMessage ? (
        <div className="staff-status-banner auth-banner-error" role="alert">{errorMessage}</div>
      ) : null}
      {notice ? (
        <div className="staff-status-banner auth-banner-success" role="status" aria-live="polite">{notice}</div>
      ) : null}

      {editable && draft ? (
        <>
          <ul className="member-access-list">
            {MEMBER_ACCESS_AREAS.map((area) => (
              <li key={area.module} className="member-access-row">
                <div className="member-access-copy">
                  <p className="member-access-label">
                    <span className="member-access-icon" aria-hidden="true">{area.icon}</span>
                    {t(area.label)}
                  </p>
                  <p className="member-access-hint" aria-live="polite">{memberAccessHint(area, draft[area.module])}</p>
                  {area.note ? <p className="member-access-note">{area.note}</p> : null}
                </div>
                {area.control === 'toggle' ? (
                  <div className="member-access-choices" role="group" aria-label={area.label}>
                    {[
                      { id: 'none', label: 'Off' },
                      { id: 'manage', label: 'On' },
                    ].map((option) => {
                      const selected = option.id === 'manage'
                        ? draft[area.module] !== 'none'
                        : draft[area.module] === 'none'
                      return (
                        <button
                          key={option.id}
                          type="button"
                          className={`member-access-choice${selected ? ' is-selected' : ''}`}
                          aria-pressed={selected}
                          onClick={() => setLevel(area.module, option.id)}
                        >
                          {accessChoiceLabel(option.label)}
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <div className="member-access-choices" role="group" aria-label={area.label}>
                    {levelOptionsFor(area).map((option) => {
                      const selected = draft[area.module] === option.id
                      return (
                        <button
                          key={option.id}
                          type="button"
                          className={`member-access-choice${selected ? ' is-selected' : ''}`}
                          aria-pressed={selected}
                          onClick={() => setLevel(area.module, option.id)}
                        >
                          {accessChoiceLabel(option.label)}
                        </button>
                      )
                    })}
                  </div>
                )}
              </li>
            ))}
          </ul>
          <div className="member-access-actions">
            <button
              type="button"
              className="ghost-btn member-access-action"
              onClick={handleReset}
              disabled={status === 'saving'}
            >
              {t("Reset to role default")}
            </button>
            <button
              type="button"
              className="primary-btn member-access-action"
              onClick={handleSave}
              disabled={status === 'saving' || !dirty}
            >
              {t("Save")}
            </button>
          </div>
        </>
      ) : null}
    </section>
  )
}
