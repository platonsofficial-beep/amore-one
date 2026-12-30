import { useEscapeToClose } from '../../lib/useEscapeToClose'
import { t } from '../../i18n/i18n'
import { translateKnownLabel } from '../../lib/areaLabels'

import { OneSelect } from '../OneSelect'
function resolveEmployeeLabel(employee) {
  const name = `${employee?.name ?? employee?.fullName ?? ''}`.trim() || t("Unnamed employee")
  const position = `${employee?.primaryPosition ?? employee?.position ?? ''}`.trim()
  return position ? `${name} · ${translateKnownLabel(position)}` : name
}

export function WorkspaceLinkEmployeeModal({
  isOpen,
  employees = [],
  selectedEmployeeId = '',
  isSaving = false,
  errorMessage = '',
  onSelectEmployeeId,
  onClose,
  onSave,
}) {
  useEscapeToClose(() => {
    if (!isSaving) onClose?.()
  }, { enabled: Boolean(isOpen) && !isSaving })

  if (!isOpen) return null

  const sortedEmployees = [...employees].sort((left, right) => {
    const leftName = `${left?.name ?? left?.fullName ?? ''}`.trim().toLowerCase()
    const rightName = `${right?.name ?? right?.fullName ?? ''}`.trim().toLowerCase()
    return leftName.localeCompare(rightName)
  })

  return (
    <div className="employee-modal-backdrop">
      <div className="employee-modal blend-compact-modal workspace-link-employee-modal is-responsive-sheet" onClick={(event) => event.stopPropagation()}>
        <div className="drawer-header">
          <div>
            <p className="eyebrow">{t("Team member")}</p>
            <h3>{t("Link employee")}</h3>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t("Close")}>✕</button>
        </div>

        <div className="workspace-link-employee-body">
          <p className="workspace-link-employee-copy">
            {t("Connect your signed-in account to an existing staff record.")}
          </p>

          <label className="form-field full-width">
            <span>{t("Employee")}</span>
            <OneSelect
              value={selectedEmployeeId}
              onChange={(event) => onSelectEmployeeId?.(event.target.value)}
              disabled={isSaving || sortedEmployees.length === 0}
            >
              <option value="">
                {sortedEmployees.length === 0 ? t("No employees available") : t("Select employee")}
              </option>
              {sortedEmployees.map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {resolveEmployeeLabel(employee)}
                </option>
              ))}
            </OneSelect>
          </label>

          {errorMessage ? (
            <p className="workspace-link-employee-error" role="alert">{errorMessage}</p>
          ) : null}
        </div>

        <div className="drawer-footer workspace-link-employee-footer">
          <button type="button" className="ghost-btn" onClick={onClose} disabled={isSaving}>
            {t("Cancel")}
          </button>
          <button
            type="button"
            className="primary-btn"
            onClick={onSave}
            disabled={isSaving || !selectedEmployeeId || sortedEmployees.length === 0}
          >
            {isSaving ? t("Saving…") : t("Save link")}
          </button>
        </div>
      </div>
    </div>
  )
}
