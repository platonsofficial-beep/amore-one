import { useState } from 'react'
import { useEscapeToClose } from '../../lib/useEscapeToClose'
import {
  buildEmptyOperationsTaskForm,
  buildOperationsTaskSubmitPayload,
  getOperationsCategoryLabel,
  getOperationsPriorityLabel,
  OPERATIONS_CATEGORIES,
  OPERATIONS_PRIORITIES,
  operationsTaskToForm,
  validateOperationsTaskForm,
} from '../../lib/operationsUtils'
import { TimeSelect } from '../TimeSelect'
import { t } from '../../i18n/i18n'

import { OneSelect } from '../OneSelect'
export function OperationsTaskFormModal({
  isOpen,
  task = null,
  todayKey = '',
  employees = [],
  isSaving = false,
  onClose,
  onSubmit,
}) {
  const [form, setForm] = useState(() => (
    task ? operationsTaskToForm(task) : buildEmptyOperationsTaskForm(todayKey)
  ))
  const [error, setError] = useState('')

  useEscapeToClose(() => {
    if (!isSaving) onClose?.()
  }, { enabled: isOpen && !isSaving })

  if (!isOpen) return null

  const updateStep = (key, title) => {
    setForm((current) => ({
      ...current,
      steps: (current.steps ?? []).map((step) => (
        step.key === key ? { ...step, title } : step
      )),
    }))
  }

  const addStep = () => {
    const key = `step-${Date.now()}`
    setForm((current) => ({
      ...current,
      steps: [...(current.steps ?? []), { id: '', title: '', key }],
    }))
  }

  const removeStep = (key) => {
    setForm((current) => ({
      ...current,
      steps: (current.steps ?? []).filter((step) => step.key !== key),
    }))
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    const validationError = validateOperationsTaskForm(form)
    if (validationError) {
      setError(validationError)
      return
    }

    try {
      setError('')
      await onSubmit(buildOperationsTaskSubmitPayload(form))
      onClose()
    } catch (submitError) {
      setError(submitError?.message || t("Unable to save task right now."))
    }
  }

  return (
    <div className="employee-modal-backdrop task-modal-backdrop operations-form-backdrop">
      <div
        className="employee-modal task-form-modal is-responsive-sheet operations-form-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="operations-task-form-title"
      >
        <div className="drawer-header">
          <div>
            <p className="eyebrow">{t("Operations task")}</p>
            <h3 id="operations-task-form-title">{task ? t("Edit task") : t("Create task")}</h3>
          </div>
          <button type="button" className="icon-btn operations-form-close" onClick={onClose} aria-label={t("Close")}>
            ✕
          </button>
        </div>

        <form className="employee-form operations-form" onSubmit={handleSubmit}>
          <label className="form-field full-width">
            <span>{t("Title")}</span>
            <input
              value={form.title}
              onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
              placeholder={t("e.g. Check walk-in fridge temperatures")}
              required
              autoFocus
            />
          </label>

          <label className="form-field full-width">
            <span>{t("Description")}</span>
            <textarea
              rows={3}
              value={form.description}
              onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
              placeholder={t("Optional details for the team")}
            />
          </label>

          <div className="form-grid">
            <label className="form-field">
              <span>{t("Category")}</span>
              <OneSelect
                value={form.category}
                onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}
              >
                {OPERATIONS_CATEGORIES.map((category) => (
                  <option key={category} value={category}>{getOperationsCategoryLabel(category)}</option>
                ))}
              </OneSelect>
            </label>

            <label className="form-field">
              <span>{t("Priority")}</span>
              <OneSelect
                value={form.priority}
                onChange={(event) => setForm((current) => ({ ...current, priority: event.target.value }))}
              >
                {OPERATIONS_PRIORITIES.map((priority) => (
                  <option key={priority} value={priority}>{getOperationsPriorityLabel(priority)}</option>
                ))}
              </OneSelect>
            </label>

            <label className="form-field">
              <span>{t("Assign to")}</span>
              <OneSelect
                value={form.assignedTo}
                onChange={(event) => setForm((current) => ({ ...current, assignedTo: event.target.value }))}
              >
                <option value="">{t("Unassigned")}</option>
                {employees.map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {employee.full_name ?? employee.name ?? t("Employee")}
                  </option>
                ))}
              </OneSelect>
            </label>

            <label className="form-field">
              <span>{t("Due date")}</span>
              <input
                type="date"
                value={form.dueDate}
                onChange={(event) => setForm((current) => ({ ...current, dueDate: event.target.value }))}
              />
            </label>

            <label className="form-field">
              <span>{t("Due time")}</span>
              <TimeSelect
                value={form.dueTime}
                onChange={(time) => setForm((current) => ({ ...current, dueTime: time }))}
                placeholder={t("Optional")}
              />
            </label>
          </div>

          <div className="operations-task-steps">
            <div className="operations-task-steps-header">
              <span>{t("Steps")}</span>
              <button type="button" className="ghost-btn operations-form-action" onClick={addStep}>
                {t("Add step")}
              </button>
            </div>
            <p className="operations-field-help">
              {t("Optional. Steps stay part of this one task.")}
            </p>
            {(form.steps ?? []).map((step, index) => (
              <div className="operations-task-step-row" key={step.key || step.id || index}>
                <input
                  value={step.title}
                  onChange={(event) => updateStep(step.key, event.target.value)}
                  placeholder={`Step ${index + 1}`}
                  aria-label={`Step ${index + 1}`}
                />
                <button
                  type="button"
                  className="ghost-btn operations-form-action"
                  onClick={() => removeStep(step.key)}
                  aria-label={`Remove step ${index + 1}`}
                >
                  {t("Remove")}
                </button>
              </div>
            ))}
          </div>

          <label className="form-field full-width">
            <span>{t("Repeat")}</span>
            <OneSelect
              value={form.repeatRule ?? ''}
              onChange={(event) => setForm((current) => ({ ...current, repeatRule: event.target.value }))}
              aria-describedby="operations-repeat-help"
            >
              <option value="">{t("Does not repeat")}</option>
              <option value="daily">{t("Daily")}</option>
              <option value="weekly">{t("Weekly")}</option>
              <option value="monthly">{t("Monthly")}</option>
            </OneSelect>
            <span id="operations-repeat-help" className="operations-field-help">
              {t("When this task is completed, the next copy is created automatically.")}
            </span>
          </label>

          {error ? <div className="staff-status-banner">{error}</div> : null}

          <div className="modal-actions">
            <button type="button" className="ghost-btn operations-form-action" onClick={onClose}>
              {t("Cancel")}
            </button>
            <button type="submit" className="primary-btn operations-form-action" disabled={isSaving}>
              {isSaving ? t("Saving…") : task ? t("Save task") : t("Create task")}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
