import { useEffect, useState } from 'react'
import { useEscapeToClose } from '../../lib/useEscapeToClose'
import { buildTaskForm } from '../../lib/taskFormUtils'
import { parseDepartmentBoardKey } from '../../lib/taskDepartments'
import { TimeSelect } from '../TimeSelect'
import TaskDepartmentFields from './TaskDepartmentFields'
import { t } from '../../i18n/i18n'

import { OneSelect } from '../OneSelect'
const PRIORITY_OPTIONS = [
  { value: 'normal', label: 'Task priority normal' },
  { value: 'important', label: 'Task priority important' },
  { value: 'urgent', label: 'Task priority urgent' },
]

const RECURRENCE_OPTIONS = [
  { value: 'none', label: 'None' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
]

export default function TaskFormModal({
  isOpen,
  editingTask = null,
  defaultDepartment = 'service',
  customDepartments = [],
  customDepartmentIcons = {},
  employees = [],
  onClose,
  onSubmit,
  isSaving = false,
  errorMessage = '',
}) {
  useEscapeToClose(() => {
    if (!isSaving) onClose?.()
  }, { enabled: isOpen && !isSaving })

  const buildInitialForm = () => {
    if (editingTask) return buildTaskForm(editingTask, 'service')

    const parsed = parseDepartmentBoardKey(defaultDepartment)
    if (parsed.department === 'custom') {
      return {
        ...buildTaskForm(null, 'service'),
        department: 'custom',
        departmentCustom: parsed.departmentCustom,
      }
    }

    return buildTaskForm(null, defaultDepartment)
  }

  const [form, setForm] = useState(buildInitialForm)

  useEffect(() => {
    if (!isOpen) return
    setForm(buildInitialForm())
  }, [isOpen, editingTask, defaultDepartment])

  if (!isOpen) return null

  const handleSubmit = async (event) => {
    event.preventDefault()
    await onSubmit?.({
      ...form,
      assignedEmployeeId: form.assignedEmployeeId || null,
      dueTime: form.dueTime?.trim() || null,
    })
  }


  return (
    <div className="employee-modal-backdrop task-modal-backdrop">
      <div
        className="employee-modal task-form-modal is-responsive-sheet"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-form-title"
      >
        <div className="drawer-header">
          <div>
            <p className="eyebrow">{t("Task")}</p>
            <h3 id="task-form-title">{editingTask ? t("Edit task") : t("New task")}</h3>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t("Close task form")}>
            ✕
          </button>
        </div>

        {errorMessage ? <div className="staff-status-banner">{errorMessage}</div> : null}

        <form className="employee-form task-form" onSubmit={handleSubmit}>
          <div className="form-grid task-form-grid">
            <label className="form-field task-form-field-full">
              <span>{t("Task title")}</span>
              <input
                type="text"
                value={form.title}
                onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
                placeholder={t("What needs to be done?")}
                required
              />
            </label>

            <TaskDepartmentFields
              department={form.department}
              departmentCustom={form.departmentCustom}
              customDepartments={customDepartments}
              customDepartmentIcons={customDepartmentIcons}
              onChange={({ department, departmentCustom }) => setForm((current) => ({
                ...current,
                department,
                departmentCustom,
              }))}
            />

            <label className="form-field">
              <span>{t("Owner")}</span>
              <OneSelect
                value={form.assignedEmployeeId}
                onChange={(event) => setForm((current) => ({ ...current, assignedEmployeeId: event.target.value }))}
              >
                <option value="">{t("Unassigned")}</option>
                {employees.map((employee) => (
                  <option key={employee.id} value={String(employee.id)}>
                    {employee.full_name || employee.name || `${t("Employee")} ${employee.id}`}
                  </option>
                ))}
              </OneSelect>
            </label>

            <label className="form-field">
              <span>{t("Priority")}</span>
              <OneSelect
                value={form.priority}
                onChange={(event) => setForm((current) => ({ ...current, priority: event.target.value }))}
              >
                {PRIORITY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{t(option.label)}</option>
                ))}
              </OneSelect>
            </label>

            <label className="form-field">
              <span>{t("Due date")}</span>
              <input
                type="date"
                value={form.dueDate}
                onChange={(event) => setForm((current) => ({ ...current, dueDate: event.target.value }))}
                required
              />
            </label>

            <label className="form-field">
              <span>{t("Due time (optional)")}</span>
              <TimeSelect
                value={form.dueTime}
                onChange={(time) => setForm((current) => ({ ...current, dueTime: time }))}
                placeholder={t("Optional")}
              />
            </label>

            <label className="form-field">
              <span>{t("Recurrence")}</span>
              <OneSelect
                value={form.recurrence}
                onChange={(event) => setForm((current) => ({ ...current, recurrence: event.target.value }))}
              >
                {RECURRENCE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{t(option.label)}</option>
                ))}
              </OneSelect>
            </label>

            <label className="form-field task-form-field-full">
              <span>{t("Notes")}</span>
              <textarea
                rows={4}
                value={form.notes}
                onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))}
                placeholder={t("Optional context for the team")}
              />
            </label>
          </div>

          <p className="task-form-recurrence-note">
            {t("When this task is completed, the next copy is created automatically.")}
          </p>

          <div className="modal-actions">
            <button type="button" className="ghost-btn" onClick={onClose} disabled={isSaving}>
              {t("Cancel")}
            </button>
            <button type="submit" className="primary-btn" disabled={isSaving}>
              {isSaving ? t("Saving…") : t("Save")}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
