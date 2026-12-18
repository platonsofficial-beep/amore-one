import { t } from '../../i18n/i18n'
import { collectUnassignedShifts } from '../../lib/scheduleUnassigned'
import { formatTimeRange24 } from '../../lib/timeFormatUtils'
import { formatScheduleDayHeader } from '../../lib/weekUtils'

/**
 * Shifts with no employee yet (deleted employee, or a template load /
 * auto-fill without employees). They block publishing, so they get a
 * clear section of their own above the grid with the two remedies:
 * assign someone, or delete the shift. Rendered for schedulers only;
 * the same shifts also appear in their grid cells as "Unassigned".
 */
export function UnassignedShiftsSection({
  shifts = [],
  onAssignShift,
  onDeleteShift,
  disabled = false,
}) {
  const unassigned = collectUnassignedShifts(shifts)
  if (unassigned.length === 0) return null

  return (
    <section
      className="schedule-unassigned-section panel staff-panel"
      aria-label={t('Unassigned shifts')}
    >
      <header className="schedule-unassigned-header">
        <h3 className="schedule-unassigned-title">
          {t('Unassigned shifts')}
          <span className="schedule-unassigned-count">{unassigned.length}</span>
        </h3>
        <p className="schedule-unassigned-note">
          {t('These shifts have no employee yet. Assign someone or delete them — the week cannot be published while they exist.')}
        </p>
      </header>
      <ul className="schedule-unassigned-list">
        {unassigned.map((shift) => {
          const dayHeader = formatScheduleDayHeader(`${shift.date ?? shift.shift_date ?? ''}`.slice(0, 10))
          const detail = [shift.role, shift.area].map((value) => `${value ?? ''}`.trim()).filter(Boolean).join(' · ')
          return (
            <li key={`unassigned-${shift.id}`} className="schedule-unassigned-row">
              <div className="schedule-unassigned-copy">
                <strong className="schedule-unassigned-when">
                  {dayHeader.weekdayLabel} {dayHeader.calendarLabel}
                  <span className="schedule-unassigned-time">
                    {formatTimeRange24(shift.startTime, shift.endTime, '–')}
                  </span>
                </strong>
                {detail ? <span className="schedule-unassigned-detail">{detail}</span> : null}
              </div>
              <div className="schedule-unassigned-actions">
                <button
                  type="button"
                  className="ghost-btn small schedule-unassigned-assign-btn"
                  onClick={() => onAssignShift?.(shift)}
                  disabled={disabled}
                >
                  {t('Assign employee')}
                </button>
                <button
                  type="button"
                  className="ghost-btn small danger-text schedule-unassigned-delete-btn"
                  onClick={() => onDeleteShift?.(shift)}
                  disabled={disabled}
                >
                  {t('Delete Shift')}
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
