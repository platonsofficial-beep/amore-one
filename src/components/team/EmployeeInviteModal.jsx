import { useEffect, useState } from 'react'
import { useEscapeToClose } from '../../lib/useEscapeToClose'
import { buildInviteUrl, createEmployeeInvite, sendWorkspaceInviteEmail } from '../../services/inviteService'
import { t } from '../../i18n/i18n'

import { OneSelect } from '../OneSelect'
const INVITE_ROLE_OPTIONS = [
  { value: 'staff', label: 'Staff' },
  { value: 'host', label: 'Host' },
  { value: 'manager', label: 'Manager' },
]

async function copyTextToClipboard(text) {
  const value = `${text ?? ''}`.trim()
  if (!value) return false

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value)
    return true
  }

  if (typeof document === 'undefined') return false

  const textarea = document.createElement('textarea')
  textarea.value = value
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'absolute'
  textarea.style.left = '-9999px'
  document.body.appendChild(textarea)
  textarea.select()

  let copied = false

  try {
    copied = document.execCommand('copy')
  } catch {
    copied = false
  }

  document.body.removeChild(textarea)
  return copied
}

export function EmployeeInviteModal({
  isOpen,
  employee,
  workspaceId,
  canAssignManagerRole = false,
  onClose,
  onInviteCreated,
}) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('staff')
  const [isSaving, setIsSaving] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [createdInvite, setCreatedInvite] = useState(null)
  const [emailSent, setEmailSent] = useState(false)
  const [emailError, setEmailError] = useState('')
  const [copyNotice, setCopyNotice] = useState('')

  useEffect(() => {
    if (!isOpen) return

    setEmail(`${employee?.email ?? ''}`.trim())
    setRole('staff')
    setIsSaving(false)
    setErrorMessage('')
    setCreatedInvite(null)
    setEmailSent(false)
    setEmailError('')
    setCopyNotice('')
  }, [isOpen, employee?.id, employee?.email])

  useEscapeToClose(() => {
    if (!isSaving) onClose?.()
  }, { enabled: Boolean(isOpen && employee) && !isSaving })

  if (!isOpen || !employee) return null

  const inviteLink = createdInvite?.token ? buildInviteUrl(createdInvite.token) : ''
  const roleOptions = canAssignManagerRole
    ? INVITE_ROLE_OPTIONS
    : INVITE_ROLE_OPTIONS.filter((option) => option.value !== 'manager')

  const handleClose = () => {
    if (isSaving) return
    onClose?.()
  }

  const handleCopyLink = async () => {
    if (!inviteLink) return

    try {
      const copied = await copyTextToClipboard(inviteLink)
      setCopyNotice(copied ? t("Link copied.") : t("Unable to copy link."))
    } catch {
      setCopyNotice(t('Unable to copy link.'))
    }
  }

  const handleSubmit = async (event) => {
    event.preventDefault()

    const normalizedEmail = `${email ?? ''}`.trim()
    if (!normalizedEmail) {
      setErrorMessage(t("Email is required."))
      return
    }

    setIsSaving(true)
    setErrorMessage('')
    setCopyNotice('')

    try {
      const invite = await createEmployeeInvite({
        workspaceId,
        employeeId: employee.id,
        email: normalizedEmail,
        role,
      })

      let sent = false
      try {
        await sendWorkspaceInviteEmail(invite.id)
        sent = true
      } catch (emailFailure) {
        const raw = `${emailFailure?.message ?? ''}`.trim()
        setEmailError(raw
          ? t(raw)
          : t("The invite was created, but the email could not be sent. Copy the link and share it."))
      }
      setEmailSent(sent)
      setCreatedInvite(invite)
      onInviteCreated?.(invite)
    } catch (error) {
      setErrorMessage(error?.message || t("Unable to create invite right now."))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="employee-modal-backdrop task-modal-backdrop">
      <div
        className="employee-modal task-form-modal is-responsive-sheet employee-invite-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="employee-invite-title"
      >
        <div className="drawer-header">
          <div>
            <p className="eyebrow">{t("Team invite")}</p>
            <h3 id="employee-invite-title">
              {createdInvite ? t("Invite created") : `Invite ${employee.name}`}
            </h3>
          </div>
          <button type="button" className="icon-btn" onClick={handleClose} aria-label={t("Close invite modal")}>
            ✕
          </button>
        </div>

        {errorMessage ? <p className="employee-invite-error" role="alert">{errorMessage}</p> : null}

        {createdInvite ? (
          <div className="employee-invite-success">
            <p className="employee-invite-success-copy">
              {emailSent
                ? t("Invite email sent to {{email}}.", { email: createdInvite.email || email })
                : t("The invite was created, but the email could not be sent. Copy the link and share it.")}
            </p>
            {emailError ? <p className="employee-invite-error" role="alert">{emailError}</p> : null}

            <label className="form-field full-width">
              <span>{t("Invite link")}</span>
              <input type="text" readOnly value={inviteLink} onFocus={(event) => event.target.select()} />
            </label>

            {copyNotice ? <p className="employee-invite-copy-notice">{copyNotice}</p> : null}

            <div className="modal-actions employee-invite-actions">
              <button type="button" className="ghost-btn" onClick={handleClose}>
                {t("Done")}
              </button>
              <button type="button" className="primary-btn" onClick={handleCopyLink}>
                {t("Copy invite link")}
              </button>
            </div>
          </div>
        ) : (
          <form className="employee-form employee-invite-form" onSubmit={handleSubmit}>
            <label className="form-field full-width">
              <span>{t("Email")}</span>
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@example.com"
                autoComplete="email"
                required
              />
            </label>

            <label className="form-field full-width">
              <span>{t("Role")}</span>
              <OneSelect value={role} onChange={(event) => setRole(event.target.value)} disabled={isSaving}>
                {roleOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </OneSelect>
              <small className="employee-invite-role-hint">
                {t("Staff can access assigned modules. Managers can invite staff but cannot open workspace settings.")}
              </small>
            </label>

            <div className="modal-actions employee-invite-actions">
              <button type="button" className="ghost-btn" onClick={handleClose} disabled={isSaving}>
                {t("Cancel")}
              </button>
              <button type="submit" className="primary-btn" disabled={isSaving}>
                {isSaving ? 'Creating…' : t("Create invite")}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
