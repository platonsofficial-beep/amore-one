import { useEffect, useMemo, useRef, useState } from 'react'
import { useEscapeToClose } from '../../../lib/useEscapeToClose'
import { ReservationDateField } from '../../reservations/ReservationDateField'
import { ReservationPhoneField } from '../../reservations/ReservationPhoneField'
import { HostQuickCreateTimePicker } from './HostQuickCreateTimePicker'
import { GUEST_TYPE_OPTIONS } from '../../../lib/reservationCustomerType'
import { RESERVATION_PURPOSE_OPTIONS } from '../../../lib/reservationPurpose'
import { HOST_RESERVATION_STATUSES, getHostStatusMeta } from '../../../lib/reservationHostStatus'
import {
  handleReservationFormEnterKey,
  preventReservationFormSubmit,
} from '../../../lib/reservationFormNavigation'
import { currentReservationQuarterTime, normalizeReservationDateKey, normalizeReservationTimeValue } from '../../../lib/timeFormatUtils'
import { validateReservationFormFields } from '../../../lib/reservationFormValidation'
import { usePublishedFloorPlan } from '../../../lib/PublishedFloorPlanContext'
import { getActiveSeatingsForDate, getSeatingWindowTimeOptions } from '../../../lib/reservationSeatings'
import { getLayoutUnitsForArea } from '../../../lib/reservationTableOptions'
import {
  applyHostQuickCreateFormPatch,
  buildHostQuickCreateAvailabilityKey,
  createHostQuickCreateFormState,
  EMPTY_HOST_QUICK_CREATE_FORM,
  formatHostQuickCreateSeatingOptionLabel,
  refreshHostQuickCreateAssignedUnits,
  syncHostQuickCreateLayoutContext,
  toggleHostQuickCreateTableSelection,
} from '../../../lib/hostQuickCreateForm'
import { HostQuickCreateTableField } from './HostQuickCreateTableField'
import { GuestPhoneInsight } from '../../reservations/GuestHistory'
import { readGuestPreview } from '../../../lib/guestHistoryPreview'
import { SeatingHoursFallback } from '../../reservations/NoServiceHoursNotice'
import { seatingHoursPanelKind } from '../../../lib/hostLoadRecovery'
import { buildQuickCreateEditHydration } from './hostQuickCreateEditHydration'
import { t } from '../../../i18n/i18n'

import { OneSelect } from '../../OneSelect'
const EDIT_RESERVATION_STATUSES = HOST_RESERVATION_STATUSES.map((entry) => entry.id)

function HostReservationQuickCreateFields({
  form,
  setForm,
  firstName,
  lastName,
  onFirstNameChange,
  onLastNameChange,
  nameError,
  onNameValidationError,
  todayKey,
  minDateKey = '',
  isSaving,
  onClose,
  onSubmit,
  seatings = [],
  reservations = [],
  layout = null,
  mode = 'create',
  primaryActionLabel = 'Save reservation',
  showPendingHint = true,
  workspaceProfile = null,
  role = '',
  workspaceId = '',
  onOpenSeatingHours,
  seatingsLoading = false,
  seatingsLoadFailed = false,
}) {
  const [showWalkInDetails, setShowWalkInDetails] = useState(() => readGuestPreview() === 'walkin')
  const [guestBlocked, setGuestBlocked] = useState(false)
  const walkInShort = mode === 'walk-in' && !showWalkInDetails
  const formRef = useRef(form)
  useEffect(() => {
    formRef.current = form
  }, [form])

  // Save sits at the bottom of a long form: bring the error into view.
  const errorRef = useRef(null)
  useEffect(() => {
    if (nameError) errorRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [nameError])

  const activeSeatings = useMemo(
    () => getActiveSeatingsForDate(seatings, form.date || todayKey),
    [form.date, seatings, todayKey],
  )
  const seatingHoursKind = seatingHoursPanelKind({
    activeCount: activeSeatings.length,
    isLoading: seatingsLoading,
    loadFailed: seatingsLoadFailed,
  })
  const zones = layout?.zones ?? []
  const areaChoices = zones.map((zone) => ({
    zone,
    tableCount: getLayoutUnitsForArea(layout, zone.id).length,
  }))
  const visibleAreas = areaChoices
  const selectedAreaHasNoTables = areaChoices.some((entry) => (
    entry.zone.id === form.seatingAreaId && entry.tableCount === 0
  ))

  const updateForm = (patch) => {
    setForm((current) => applyHostQuickCreateFormPatch(current, patch, {
      layout,
      seatings,
      reservations,
    }))
  }

  const handleSelectTable = (unit) => {
    setForm((current) => {
      const toggled = toggleHostQuickCreateTableSelection(current, unit, {
        layout,
        reservations,
        seatings,
      })
      const patch = {
        assignedUnits: toggled.assignedUnits,
      }
      if (toggled.assignedUnits.length === 0) {
        patch.extraChairs = 0
      }
      return applyHostQuickCreateFormPatch(current, patch, {
        layout,
        seatings,
        reservations,
      })
    })
  }

  const handleClearTable = () => {
    updateForm({ assignedUnits: [], extraChairs: 0, tableSelectionNotice: '' })
  }

  const handleToggleExtraChair = () => {
    setForm((current) => applyHostQuickCreateFormPatch(current, {
      extraChairs: (Number(current.extraChairs) || 0) > 0 ? 0 : 1,
    }, {
      layout,
      seatings,
      reservations,
    }))
  }

  const handleSave = async () => {
    if (guestBlocked) {
      onNameValidationError?.('Blacklisted guest. Ask a manager before booking.')
      return
    }
    const trimmedFirstName = `${firstName}`.trim()
    const trimmedLastName = `${lastName}`.trim()
    const isEditMode = mode === 'edit'
    const isWalkInMode = mode === 'walk-in'

    if (isWalkInMode) {
      if (!trimmedFirstName && !trimmedLastName) {
        onNameValidationError?.('Please provide at least a first name or last name')
        return
      }
    } else if (!trimmedFirstName || (!isEditMode && !trimmedLastName)) {
      onNameValidationError?.('Please provide the guest name.')
      return
    }

    const guestName = trimmedLastName
      ? `${trimmedFirstName} ${trimmedLastName}`.trim()
      : trimmedFirstName

    // Same checks the save handler runs, shown here inside the form instead
    // of on the page behind it (past date, party size 0, missing time).
    const validation = validateReservationFormFields(
      { ...formRef.current, guestName },
      { dateFallback: todayKey, minDateKey },
    )
    if (!validation.ok) {
      onNameValidationError?.(validation.error)
      return
    }

    onNameValidationError?.('')

    await onSubmit?.({
      ...formRef.current,
      guestName,
    })
  }

  return (
    <form
      className="mobile-host-reservation-form"
      onSubmit={preventReservationFormSubmit}
      onKeyDownCapture={handleReservationFormEnterKey}
    >
      <div className="mobile-host-reservation-form-fields">
      <div className="mobile-host-form-row">
        <label className="mobile-host-form-field">
          <span>{t("First name")}</span>
          <input
            type="text"
            value={firstName}
            onChange={(event) => {
              onNameValidationError?.('')
              onFirstNameChange?.(event.target.value)
            }}
            placeholder={t("First name")}
            required={mode === 'create'}
            autoComplete="given-name"
          />
        </label>

        <label className="mobile-host-form-field">
          {/* Package F: a walk-in often gives only a first name — surname is
              optional there (still required for a regular reservation). */}
          <span>{mode === 'walk-in' ? `${t("Last name")} (${t("Optional")})` : t("Last name")}</span>
          <input
            type="text"
            value={lastName}
            onChange={(event) => {
              onNameValidationError?.('')
              onLastNameChange?.(event.target.value)
            }}
            placeholder={t("Last name")}
            required={mode === 'create'}
            autoComplete="family-name"
          />
        </label>
      </div>

      {nameError ? (
        <div className="mobile-host-reservations-notice" role="alert" ref={errorRef}>{nameError}</div>
      ) : null}

      <label className="mobile-host-form-field" hidden={walkInShort}>
        <span>{t("Phone")}</span>
        <ReservationPhoneField
          value={form.phone}
          onChange={(phone) => updateForm({ phone })}
          placeholder={t("Optional")}
          workspaceProfile={workspaceProfile}
        />
      </label>

      <GuestPhoneInsight
        phone={form.phone}
        reservations={reservations}
        workspaceId={workspaceId}
        role={role}
        onBlockedChange={setGuestBlocked}
      />

      <label className="mobile-host-form-field" hidden={walkInShort}>
        <span>{t("Date")}</span>
        <ReservationDateField
          value={form.date}
          onChange={(date) => {
            onNameValidationError?.('')
            updateForm({ date })
          }}
          todayKey={todayKey}
          minDateKey={minDateKey}
          required
        />
      </label>

      <div className="mobile-host-form-row">
        <label className="mobile-host-form-field" hidden={walkInShort}>
          <span>{t("Time")}</span>
          <HostQuickCreateTimePicker
            value={form.time}
            onChange={(time) => updateForm({ time })}
            allowedSlots={form.seatingId
              ? getSeatingWindowTimeOptions(
                activeSeatings.find((entry) => entry.id === form.seatingId),
                { dateKey: form.date || todayKey },
              )
              : null}
          />
        </label>

        <label className="mobile-host-form-field">
          <span>{t("Party size")}</span>
          <input
            type="number"
            min="1"
            value={form.guests}
            onChange={(event) => {
              onNameValidationError?.('')
              updateForm({ guests: event.target.value })
            }}
            required
          />
        </label>
      </div>

      <div className="mobile-host-form-row">
        <label className="mobile-host-form-field" hidden={walkInShort && activeSeatings.length > 0}>
          <span>{t("Seating")}</span>
          {seatingHoursKind === 'list' ? (
            <OneSelect
              value={form.seatingId ?? ''}
              onChange={(event) => updateForm({
                seatingId: event.target.value || null,
              })}
              data-testid="host-quick-create-seating"
            >
              <option value="">{t("Choose a seating")}</option>
              {activeSeatings.map((seating) => (
                <option key={seating.id} value={seating.id}>
                  {formatHostQuickCreateSeatingOptionLabel(seating)}
                </option>
              ))}
            </OneSelect>
          ) : (
            <SeatingHoursFallback
              kind={seatingHoursKind}
              onOpenSeatingHours={onOpenSeatingHours}
              afterHours={mode === 'walk-in'}
            />
          )}
        </label>

        <label className="mobile-host-form-field">
          <span>{t("Area")}</span>
          <OneSelect
            value={form.seatingAreaId}
            onChange={(event) => updateForm({ seatingAreaId: event.target.value })}
            disabled={zones.length === 0}
            data-testid="host-quick-create-area"
          >
            <option value="">{t("Choose an area")}</option>
            {visibleAreas.map(({ zone, tableCount }) => (
              <option key={zone.id} value={zone.id} disabled={tableCount === 0}>
                {tableCount === 0 ? `${zone.label} — no tables yet` : zone.label}
              </option>
            ))}
          </OneSelect>
        </label>
      </div>
      {selectedAreaHasNoTables ? (
        <p className="mobile-host-form-hint" role="status">
          {t("This area has no tables. Choose an area that has tables before seating the party.")}
        </p>
      ) : null}

      <HostQuickCreateTableField
        form={form}
        layout={layout}
        reservations={reservations}
        seatings={seatings}
        onSelectTable={handleSelectTable}
        onClearTable={handleClearTable}
        onToggleExtraChair={handleToggleExtraChair}
      />

      <div className="mobile-host-form-row" hidden={walkInShort}>
        <label className="mobile-host-form-field">
          <span>{t("Reservation Type")}</span>
          <OneSelect
            value={form.reservationPurpose ?? 'dinner'}
            onChange={(event) => updateForm({ reservationPurpose: event.target.value })}
            data-testid="host-quick-create-purpose"
          >
            {RESERVATION_PURPOSE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{t(option.label)}</option>
            ))}
          </OneSelect>
        </label>

        <label className="mobile-host-form-field">
          <span>{t("Guest Type")}</span>
          <OneSelect
            value={form.customerType ?? 'Regular'}
            onChange={(event) => updateForm({ customerType: event.target.value })}
            data-testid="host-quick-create-customer-type"
          >
            {GUEST_TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{t(option.label)}</option>
            ))}
          </OneSelect>
        </label>

        {mode === 'edit' ? (
          <label className="mobile-host-form-field">
            <span>{t("Status")}</span>
            <OneSelect
              value={form.status ?? 'Pending'}
              onChange={(event) => updateForm({ status: event.target.value })}
              data-testid="host-quick-create-status"
            >
              {EDIT_RESERVATION_STATUSES.map((status) => (
                <option key={status} value={status}>{t(getHostStatusMeta(status).label)}</option>
              ))}
            </OneSelect>
          </label>
        ) : null}
      </div>

      <label className="mobile-host-form-field" hidden={walkInShort}>
        <span>{t("Notes")}</span>
        <textarea
          rows={3}
          value={form.notes}
          onChange={(event) => updateForm({ notes: event.target.value })}
          placeholder={t("Allergies, occasion, seating preference")}
        />
      </label>

      {showPendingHint ? (
        <p className="mobile-host-form-hint">
          {t("Saved as Pending until you confirm or seat them.")}
        </p>
      ) : null}

      {mode === 'walk-in' ? (
        <button
          type="button"
          className="host-walk-in-more"
          data-testid="host-walk-in-more"
          onClick={() => setShowWalkInDetails((current) => !current)}
        >
          {showWalkInDetails ? t('Less') : t('More')}
        </button>
      ) : null}

      </div>
      {/* Keep focus in the field on press: blurring it removed is-composer-focused,
          the host bottom bar came back and moved Save up mid-tap, so the first
          tap on Save landed on the bar (p12 matrix, host 956x440). */}
      <div
        className="mobile-host-reservation-form-actions"
        onMouseDown={(event) => {
          if (event.target instanceof Element && event.target.closest('button')) event.preventDefault()
        }}
      >
        <button
          type="button"
          className="mobile-secondary-btn"
          onClick={onClose}
          disabled={isSaving}
        >
          {t("Cancel")}
        </button>
        <button
          type="button"
          className="mobile-primary-btn"
          onClick={handleSave}
          disabled={isSaving || guestBlocked}
          data-testid="host-quick-create-primary-action"
        >
          {isSaving ? t("Saving…") : primaryActionLabel}
        </button>
      </div>
    </form>
  )
}

export function MobileReservationQuickCreateSheet({
  isOpen = false,
  todayKey = '',
  isSaving = false,
  variant = 'sheet',
  mode = 'create',
  reservation = null,
  prefill = null,
  seatings = [],
  reservations = [],
  onClose,
  onSubmit,
  workspaceProfile = null,
  role = '',
  workspaceId = '',
  onOpenSeatingHours,
  seatingsLoading = false,
  seatingsLoadFailed = false,
}) {
  const { layout } = usePublishedFloorPlan()
  const [form, setForm] = useState(EMPTY_HOST_QUICK_CREATE_FORM)
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [nameError, setNameError] = useState('')
  const [editGuestTitle, setEditGuestTitle] = useState('Edit reservation')
  const openSessionRef = useRef(null)
  const isEditMode = mode === 'edit'
  const isWalkInMode = mode === 'walk-in'
  // New bookings start today; an existing booking may keep its own past date.
  const normalizedTodayKey = normalizeReservationDateKey(todayKey)
  const originalDateKey = isEditMode ? normalizeReservationDateKey(reservation?.date) : ''
  const minDateKey = originalDateKey && originalDateKey < normalizedTodayKey
    ? originalDateKey
    : normalizedTodayKey

  const availabilityReservations = useMemo(() => {
    if (!isEditMode || !reservation?.id) return reservations
    return reservations.filter((entry) => String(entry.id) !== String(reservation.id))
  }, [isEditMode, reservation?.id, reservations])

  const availabilityKey = useMemo(
    () => buildHostQuickCreateAvailabilityKey(form, availabilityReservations, layout),
    [form.date, form.time, form.seatingId, form.seatingAreaId, form.guests, layout, availabilityReservations],
  )

  useEffect(() => {
    if (!isOpen) {
      openSessionRef.current = null
      return
    }

    const sessionKey = isEditMode ? `edit:${reservation?.id ?? ''}` : mode
    if (openSessionRef.current === sessionKey) return
    openSessionRef.current = sessionKey

    if (isEditMode && reservation) {
      const hydration = buildQuickCreateEditHydration(reservation, layout, seatings, todayKey)
      if (hydration) {
        setForm(hydration.quickForm)
        setFirstName(hydration.firstName)
        setLastName(hydration.lastName)
        setEditGuestTitle(hydration.guestTitle)
        setNameError('')
      }
      return
    }

    setForm(createHostQuickCreateFormState({
      ...prefill,
      date: normalizeReservationDateKey(prefill?.date ?? todayKey),
      guests: `${prefill?.guests ?? '2'}`,
      phone: `${prefill?.phone ?? ''}`,
      time: mode === 'walk-in'
        ? (normalizeReservationTimeValue(prefill?.time) || currentReservationQuarterTime())
        : `${prefill?.time ?? ''}`,
      notes: `${prefill?.notes ?? ''}`,
      seatingId: prefill?.seatingId ?? null,
      seatingAreaId: prefill?.seatingAreaId ?? '',
      area: `${prefill?.area ?? ''}`,
      assignedUnits: Array.isArray(prefill?.assignedUnits) ? prefill.assignedUnits : [],
      seatingManuallyOverridden: Boolean(prefill?.seatingManuallyOverridden),
    }, { todayKey, layout, seatings }))
    setFirstName('')
    setLastName('')
    setEditGuestTitle('Edit reservation')
    setNameError('')
  }, [isOpen, isEditMode, mode, reservation, prefill, todayKey, layout, seatings])

  useEffect(() => {
    if (!isOpen) return
    setForm((current) => syncHostQuickCreateLayoutContext(current, {
      layout,
      seatings,
    }))
  }, [isOpen, layout, seatings])

  useEffect(() => {
    if (!isOpen) return
    setForm((current) => refreshHostQuickCreateAssignedUnits(current, {
      layout,
      seatings,
      reservations: availabilityReservations,
    }))
  }, [isOpen, layout, seatings, availabilityKey, availabilityReservations])

  useEscapeToClose(() => {
    if (isSaving) return
    setForm(EMPTY_HOST_QUICK_CREATE_FORM)
    setFirstName('')
    setLastName('')
    setNameError('')
    onClose?.()
  }, { enabled: isOpen && !isSaving })

  if (!isOpen) return null

  const handleClose = () => {
    if (isSaving) return
    setForm(EMPTY_HOST_QUICK_CREATE_FORM)
    setFirstName('')
    setLastName('')
    setNameError('')
    onClose?.()
  }

  const handleSubmit = async (nextForm) => {
    const submitForm = isWalkInMode ? { ...nextForm, walkIn: true } : nextForm
    const saved = isEditMode
      ? await onSubmit?.(reservation, submitForm, todayKey)
      : await onSubmit?.(submitForm)
    if (saved !== false) {
      setForm(EMPTY_HOST_QUICK_CREATE_FORM)
      setFirstName('')
      setLastName('')
      setEditGuestTitle('Edit reservation')
      setNameError('')
    }
    return saved
  }

  const handleNameValidationError = (message) => {
    setNameError(`${message ?? ''}`.trim())
  }

  const eyebrowLabel = isEditMode
    ? t("Edit reservation")
    : isWalkInMode
      ? t("NEW WALK-IN")
      : t("New reservation")
  const titleLabel = isEditMode ? editGuestTitle : t("Quick create")

  const header = (
    <header className="mobile-host-reservation-panel-header">
      <div className="mobile-host-reservation-panel-header-copy">
        <p className="mobile-screen-eyebrow" data-testid="host-quick-create-eyebrow">{eyebrowLabel}</p>
        <h2 className="mobile-host-reservation-panel-title">{titleLabel}</h2>
      </div>
      <button
        type="button"
        className="mobile-sheet-close-btn"
        onClick={handleClose}
        aria-label={t("Close")}
      >
        ✕
      </button>
    </header>
  )

  const fields = (
    <HostReservationQuickCreateFields
      form={form}
      setForm={setForm}
      firstName={firstName}
      lastName={lastName}
      onFirstNameChange={setFirstName}
      onLastNameChange={setLastName}
      nameError={nameError}
      onNameValidationError={handleNameValidationError}
      todayKey={todayKey}
      minDateKey={minDateKey}
      isSaving={isSaving}
      onClose={handleClose}
      onSubmit={handleSubmit}
      seatings={seatings}
      reservations={availabilityReservations}
      layout={layout}
      mode={mode}
      primaryActionLabel={isEditMode ? t("Save changes") : isWalkInMode ? t("Seat Now") : t("Save reservation")}
      showPendingHint={!isEditMode && !isWalkInMode}
      workspaceProfile={workspaceProfile}
      role={role}
      workspaceId={workspaceId}
      onOpenSeatingHours={onOpenSeatingHours}
      seatingsLoading={seatingsLoading}
      seatingsLoadFailed={seatingsLoadFailed}
    />
  )

  const panelAriaLabel = isEditMode
    ? t("Edit reservation")
    : isWalkInMode
      ? t("Create walk-in")
      : t("Create reservation")
  const dialogTitleId = isEditMode
    ? 'mobile-host-reservation-edit-title'
    : isWalkInMode
      ? 'mobile-host-reservation-walk-in-title'
      : 'mobile-host-reservation-create-title'

  if (variant === 'inline') {
    return (
      <div
        className={`mobile-host-reservation-inline-panel host-station-form-surface${isEditMode ? ' is-edit' : ''}`}
        role="region"
        aria-label={panelAriaLabel}
        data-testid={isEditMode
          ? 'host-quick-create-edit-panel'
          : isWalkInMode
            ? 'host-quick-create-walk-in-panel'
            : 'host-quick-create-create-panel'}
      >
        {header}
        <div className="mobile-host-reservation-inline-body">
          {fields}
        </div>
      </div>
    )
  }

  if (variant === 'panel') {
    return (
      <div className="mobile-host-panel-backdrop">
        <div
          className="mobile-host-panel-dialog mobile-host-reservation-panel host-station-form-surface"
          onClick={(event) => event.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby={dialogTitleId}
        >
          <div id={dialogTitleId} className="sr-only">{panelAriaLabel}</div>
          {header}
          <div className="mobile-host-reservation-panel-body">
            {fields}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="mobile-sheet-backdrop">
      <div
        className="mobile-sheet mobile-host-reservation-sheet"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={dialogTitleId}
      >
        <div className="mobile-sheet-handle" aria-hidden="true" />
        <header className="mobile-sheet-header">
          <div className="mobile-sheet-header-copy">
            <p className="mobile-screen-eyebrow" data-testid="host-quick-create-eyebrow">{eyebrowLabel}</p>
            <h2 id={dialogTitleId} className="mobile-sheet-title">
              {titleLabel}
            </h2>
          </div>
          <button
            type="button"
            className="mobile-sheet-close-btn"
            onClick={handleClose}
            aria-label={t("Close")}
          >
            ✕
          </button>
        </header>
        <div className="mobile-sheet-body">
          {fields}
        </div>
      </div>
    </div>
  )
}
