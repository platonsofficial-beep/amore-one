import '../privacy/privacy.css'
import { useEffect, useMemo, useState } from 'react'
import {
  buildSeatingAssignment,
  formatSeatingAssignmentSummary,
  getReservationAssignedUnitsForMatching,
  getReservationSeatingAssignment,
} from '../../lib/seatingAssignment'
import {
  GUEST_TYPE_OPTIONS,
  normalizeStoredCustomerType,
  parseCustomerTypeFromNotes,
} from '../../lib/reservationCustomerType'
import {
  RESERVATION_PURPOSE_OPTIONS,
  normalizeStoredReservationPurpose,
  parsePurposeFromNotes,
} from '../../lib/reservationPurpose'
import { getReservationEditableNotesText } from '../../lib/hostQueueNoteBadges'
import { resolveAreaIdForReservation } from '../../lib/reservationTableOptions'
import { resolveReservationSeatingId } from '../../lib/reservationSeatings'
import { normalizeReservationTimeValue, normalizeReservationDateKey } from '../../lib/timeFormatUtils'
import { validateReservationFormFields } from '../../lib/reservationFormValidation'
import {
  handleReservationFormEnterKey,
  preventReservationFormSubmit,
} from '../../lib/reservationFormNavigation'
import { ReservationPhoneField } from './ReservationPhoneField'
import { usePublishedFloorPlan } from '../../lib/PublishedFloorPlanContext'
import { ReservationTableSelector } from './ReservationTableSelector'
import { ReservationDateField } from './ReservationDateField'
import { ReservationTimeSelect } from './ReservationTimeSelect'
import { ReservationSeatingSelect } from './ReservationSeatingSelect'
import { buildSeatingsById } from '../../lib/reservationSeatings'

import { HOST_RESERVATION_STATUSES, getHostListStatusLabel } from '../../lib/reservationHostStatus'
import { GuestPhoneInsight } from './GuestHistory'
import { guestCallHref, needsVenueCallConfirm } from '../../lib/onlineBooking'
import { ReservationCallIcon } from './ReservationCallIcon'
import { t } from '../../i18n/i18n'

import { OneSelect } from '../OneSelect'
const RESERVATION_STATUSES = HOST_RESERVATION_STATUSES.map((entry) => entry.id)

export function createHostReservationEditForm(reservation, layout, seatings = []) {
  if (!reservation) return null

  const safeReservation = {
    ...reservation,
    guestName: reservation.guestName ?? reservation.name ?? '',
    notes: reservation.notes ?? '',
    tables: reservation.tables ?? [],
    status: reservation.status ?? 'Pending',
    guests: reservation.guests ?? 2,
    time: reservation.time ?? '',
    phone: reservation.phone ?? '',
    customerType: normalizeStoredCustomerType(
      reservation.customerType ?? parseCustomerTypeFromNotes(reservation.notes),
    ),
    reservationPurpose: normalizeStoredReservationPurpose(
      reservation.reservationPurpose ?? parsePurposeFromNotes(reservation.notes),
    ),
    area: reservation.area ?? '',
  }
  const assignment = getReservationSeatingAssignment(safeReservation)
  const assignedUnits = getReservationAssignedUnitsForMatching(safeReservation)

  return {
    guestName: safeReservation.guestName,
    phone: safeReservation.phone,
    date: normalizeReservationDateKey(safeReservation),
    time: normalizeReservationTimeValue(safeReservation.time),
    guests: `${safeReservation.guests ?? 2}`,
    customerType: safeReservation.customerType,
    reservationPurpose: safeReservation.reservationPurpose,
    status: safeReservation.status,
    notes: getReservationEditableNotesText(safeReservation.notes),
    area: safeReservation.area,
    assignedUnits,
    extraChairs: assignment.extraChairs ?? 0,
    standingGuests: assignment.standingGuests ?? 0,
    seatingAreaId: resolveAreaIdForReservation(layout, safeReservation, assignedUnits),
    seatingId: resolveReservationSeatingId(safeReservation, seatings),
  }
}

export function HostReservationEditPanel({
  reservation,
  form,
  onChange,
  onSave,
  onDelete,
  onCancel,
  onStatusChange,
  onStartFloorPick,
  isFloorPickActive = false,
  isSaving = false,
  onValidationError,
  variant = 'inline',
  reservations = [],
  todayKey,
  layout,
  seatings = [],
  workspaceProfile = null,
  role = '',
  workspaceId = '',
}) {
  const [notesExpanded, setNotesExpanded] = useState(false)
  const [guestBlocked, setGuestBlocked] = useState(false)
  const isDrawer = variant === 'drawer'
  const { layout: contextLayout } = usePublishedFloorPlan()
  const activeLayout = layout ?? contextLayout
  const zones = activeLayout?.zones ?? []
  const seatingsById = useMemo(() => buildSeatingsById(seatings), [seatings])
  const selectedSeating = form?.seatingId ? seatingsById.get(form.seatingId) ?? null : null

  useEffect(() => {
    setNotesExpanded(Boolean(`${reservation?.notes ?? ''}`.trim()))
  }, [reservation?.id, reservation?.notes])

  if (!reservation) {
    return (
      <aside className={`host-reservation-edit-panel${isDrawer ? ' is-drawer' : ''}`} aria-label={t("Edit reservation")}>
        <div className="host-reservation-edit-header">
          <div>
            <p className="host-reservation-edit-eyebrow">{t("Edit reservation")}</p>
            <h4>{t("Reservation data unavailable")}</h4>
          </div>
          <div className="host-reservation-edit-header-actions">
            <button type="button" className="icon-btn" onClick={onCancel} aria-label={t("Close edit panel")}>
              ✕
            </button>
          </div>
        </div>
      </aside>
    )
  }

  if (!form) {
    return (
      <aside className={`host-reservation-edit-panel${isDrawer ? ' is-drawer' : ''}`} aria-label={t("Edit reservation")}>
        <div className="host-reservation-edit-header">
          <div>
            <p className="host-reservation-edit-eyebrow">{t("Edit reservation")}</p>
            <h4>{t("Reservation data unavailable")}</h4>
          </div>
          <div className="host-reservation-edit-header-actions">
            <button type="button" className="icon-btn" onClick={onCancel} aria-label={t("Close edit panel")}>
              ✕
            </button>
          </div>
        </div>
        <div className="host-reservation-edit-scroll">
          <p className="host-reservation-edit-unavailable">{t("Reservation data unavailable")}</p>
        </div>
      </aside>
    )
  }

  const guestLabel = reservation.guestName ?? reservation.name ?? 'Guest'

  const draftAssignment = buildSeatingAssignment({
    assignedUnits: form.assignedUnits,
    extraChairs: form.extraChairs,
    standingGuests: form.standingGuests,
    partySize: form.guests,
  })
  const hasNotes = Boolean(`${form.notes ?? ''}`.trim())

  const updateField = (patch) => {
    onChange((current) => ({ ...current, ...patch }))
  }

  const handleClearSeating = () => {
    updateField({
      assignedUnits: [],
      extraChairs: 0,
      standingGuests: 0,
    })
  }

  const handleDelete = async () => {
    const confirmed = window.confirm(
      t("Delete reservation for {{name}}? This will remove the booking and clear any table assignments.", { name: guestLabel }),
    )
    if (!confirmed || isSaving) return
    await onDelete(reservation.id)
  }

  const formId = `host-reservation-edit-form-${reservation.id}`

  const handleSave = async () => {
    if (guestBlocked) {
      onValidationError?.('Blacklisted guest. Ask a manager before booking.')
      return
    }
    const validation = validateReservationFormFields(form, { dateFallback: todayKey })
    if (!validation.ok) {
      onValidationError?.(validation.error)
      return
    }

    try {
      await onSave?.()
    } catch (error) {
      onValidationError?.(error?.message || t("Unable to save reservation right now."))
    }
  }

  return (
    <aside className={`host-reservation-edit-panel${isDrawer ? ' is-drawer' : ''}`} aria-label={t("Edit reservation")}>
      <div className="host-reservation-edit-header">
        <div>
          <p className="host-reservation-edit-eyebrow">{t("Edit reservation")}</p>
          <h4>{guestLabel}</h4>
        </div>
        <div className="host-reservation-edit-header-actions">
          <button
            type="button"
            className={`host-reservation-edit-save-icon${isSaving ? ' is-saving' : ''}`}
            aria-label={isSaving ? t("Saving reservation") : t("Save changes")}
            title={isSaving ? t("Saving…") : t("Save changes")}
            disabled={isSaving}
            onClick={handleSave}
          >
            {isSaving ? '…' : '✓'}
          </button>
          {isDrawer ? (
            <button
              type="button"
              className="host-reservation-edit-delete-inline"
              onClick={handleDelete}
              disabled={isSaving}
            >
              {t("Delete")}
            </button>
          ) : null}
          <button type="button" className="icon-btn" onClick={onCancel} aria-label={t("Close edit panel")} disabled={isSaving}>
            ✕
          </button>
        </div>
      </div>

      {needsVenueCallConfirm(reservation) ? (
        <div className="online-confirm-actions" role="group" aria-label={t("To confirm")}>
          <button
            type="button"
            className="primary-btn"
            disabled={isSaving}
            onClick={() => onStatusChange?.(reservation, 'Confirmed')}
          >
            {t("Confirm")}
          </button>
          {guestCallHref(reservation) ? (
            <a className="ghost-btn reservation-call-link" href={guestCallHref(reservation)}>
              <ReservationCallIcon />
              {t("Call")}
            </a>
          ) : null}
        </div>
      ) : null}

      <div className="host-reservation-edit-scroll">
        <form
          id={formId}
          className="host-reservation-edit-form"
          onSubmit={preventReservationFormSubmit}
          onKeyDownCapture={handleReservationFormEnterKey}
        >
          <label className="host-reservation-edit-field">
            <span>{t("Guest name")}</span>
            <input
              value={form.guestName}
              onChange={(event) => updateField({ guestName: event.target.value })}
              required
            />
          </label>

          <label className="host-reservation-edit-field">
            <span>{t("Phone")}</span>
            <ReservationPhoneField
              value={form.phone}
              onChange={(phone) => updateField({ phone })}
              workspaceProfile={workspaceProfile}
            />
          </label>

          <GuestPhoneInsight
            phone={form.phone}
            reservations={reservations}
            workspaceId={workspaceId || reservation.workspaceId}
            role={role}
            onBlockedChange={setGuestBlocked}
          />

          <label className="host-reservation-edit-field">
            <span>{t("Guests")}</span>
            <input
              type="number"
              min="1"
              value={form.guests}
              onChange={(event) => updateField({ guests: event.target.value })}
              required
            />
          </label>

          <div className="host-reservation-edit-grid">
            <label className="host-reservation-edit-field">
              <span>{t("Date")}</span>
              <ReservationDateField
                value={form.date}
                onChange={(date) => updateField({ date })}
                todayKey={todayKey}
                required
              />
            </label>

            <ReservationSeatingSelect
              className="host-reservation-edit-field reservation-seating-select"
              seatings={seatings}
              dateKey={form.date || todayKey}
              seatingId={form.seatingId}
              timeValue={form.time}
              onSeatingChange={(nextSeatingId) => updateField({ seatingId: nextSeatingId })}
            />

            <label className="host-reservation-edit-field">
              <span>{t("Time")}</span>
              <ReservationTimeSelect
                value={form.time}
                onChange={(time) => updateField({ time })}
                seating={selectedSeating}
                dateKey={form.date || todayKey}
                required
              />
            </label>
          </div>

          <label className="host-reservation-edit-field">
            <span>{t("Reservation Type")}</span>
            <OneSelect
              value={form.reservationPurpose ?? 'dinner'}
              onChange={(event) => updateField({ reservationPurpose: event.target.value })}
              data-testid="host-reservation-edit-purpose"
            >
              {RESERVATION_PURPOSE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{t(option.label)}</option>
              ))}
            </OneSelect>
          </label>

          <label className="host-reservation-edit-field">
            <span>{t("Guest Type")}</span>
            <OneSelect
              value={form.customerType}
              onChange={(event) => updateField({ customerType: event.target.value })}
            >
              {GUEST_TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{t(option.label)}</option>
              ))}
            </OneSelect>
          </label>

          <label className="host-reservation-edit-field">
            <span>{t("Status")}</span>
            <OneSelect
              value={form.status}
              onChange={(event) => updateField({ status: event.target.value })}
            >
              {RESERVATION_STATUSES.map((status) => (
                <option key={status} value={status}>{getHostListStatusLabel(status)}</option>
              ))}
            </OneSelect>
          </label>

          <div className="host-reservation-edit-seating">
            <div className="host-reservation-edit-seating-header">
              <span className="host-reservation-edit-seating-title">{t("Tables / sections")}</span>
              <div className="host-reservation-edit-seating-actions">
                <button
                  type="button"
                  className={`host-reservation-edit-floor-pick${isFloorPickActive ? ' is-active' : ''}`}
                  onClick={onStartFloorPick}
                  aria-pressed={isFloorPickActive}
                >
                  <span className="host-reservation-edit-floor-pick-icon" aria-hidden="true">▦</span>
                  {isFloorPickActive ? 'Picking…' : t("Pick from floor")}
                </button>
                <button type="button" className="host-reservation-edit-link" onClick={handleClearSeating}>
                  {t("Clear")}
                </button>
              </div>
            </div>

            <ReservationTableSelector
              layout={activeLayout}
              reservations={reservations}
              todayKey={form.date || todayKey}
              reservationTime={form.time}
              reservationId={reservation.id}
              seatingId={form.seatingId}
              seatings={seatings}
              selectedAreaId={form.seatingAreaId}
              assignedUnits={form.assignedUnits}
              guests={form.guests}
              extraChairs={form.extraChairs}
              standingGuests={form.standingGuests}
              onAreaChange={(seatingAreaId) => {
                const zone = zones.find((entry) => entry.id === seatingAreaId)
                updateField({
                  seatingAreaId,
                  area: zone?.label ?? form.area,
                })
              }}
              onAssignedUnitsChange={(assignedUnits) => updateField({ assignedUnits })}
              onExtraChairsChange={(extraChairs) => updateField({ extraChairs })}
              onStandingGuestsChange={(standingGuests) => updateField({ standingGuests })}
            />
          </div>

          <div className={`host-reservation-edit-notes${notesExpanded ? ' is-expanded' : ''}`}>
            {notesExpanded ? (
              <>
                <button
                  type="button"
                  className="host-reservation-edit-notes-toggle"
                  onClick={() => setNotesExpanded(false)}
                  aria-expanded={notesExpanded}
                >
                  {t("Hide notes")}
                </button>
                <label className="host-reservation-edit-field host-reservation-edit-notes-field">
                  <span>{t("Notes")}</span>
                  <textarea
                    rows="2"
                    value={form.notes}
                    onChange={(event) => updateField({ notes: event.target.value })}
                  />
                  <small className="sensitive-field-hint">{t("Don't write health details. Allergies only if needed for the booking — this is sensitive data.")}</small>
                </label>
              </>
            ) : (
              <button
                type="button"
                className="host-reservation-edit-notes-toggle"
                onClick={() => setNotesExpanded(true)}
                aria-expanded={notesExpanded}
              >
                {hasNotes ? t("Show notes") : '+ Add notes'}
              </button>
            )}
          </div>

          {form.assignedUnits.length > 0 ? (
            <p className="host-reservation-edit-assignment-preview">
              {formatSeatingAssignmentSummary(draftAssignment, form.guests)}
            </p>
          ) : null}
        </form>
      </div>

      {!isDrawer ? (
        <div className="host-reservation-edit-danger-zone">
          <button
            type="button"
            className="host-reservation-edit-delete"
            onClick={handleDelete}
            disabled={isSaving}
          >
            {t("Delete reservation")}
          </button>
        </div>
      ) : null}
    </aside>
  )
}
