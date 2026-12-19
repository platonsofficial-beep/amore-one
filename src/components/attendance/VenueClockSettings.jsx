import { useEffect, useState } from 'react'
import {
  DEFAULT_LATE_GRACE_MINUTES,
  DEFAULT_RADIUS_M,
  RADIUS_CHOICES_M,
  attendanceErrorMessage,
  validateVenueSettings,
} from '../../lib/attendance'
import { readCurrentPositionWithNotice } from '../../lib/attendanceLocation'
import { loadAttendanceSettings, setAttendanceSettings } from '../../services/attendanceService'
import { VenueLocationMap } from './VenueLocationMap'
import { AttendanceIcon } from './AttendanceIcon'
import { t } from '../../i18n/i18n'

export function VenueClockSettings({
  workspaceId = '',
  timeZone = 'Europe/Nicosia',
  // Keeps the business-profile pin identical to this one (one venue point).
  onLocationSaved,
  // Preview/mock only: seed the form without reading the database.
  initialSettings = null,
}) {
  const [lat, setLat] = useState('')
  const [lng, setLng] = useState('')
  const [radiusM, setRadiusM] = useState(String(DEFAULT_RADIUS_M))
  const [lateGraceMinutes, setLateGraceMinutes] = useState(String(DEFAULT_LATE_GRACE_MINUTES))
  const [requireLocation, setRequireLocation] = useState(true)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    if (initialSettings) {
      setLat(initialSettings.venue_lat == null ? '' : String(initialSettings.venue_lat))
      setLng(initialSettings.venue_lng == null ? '' : String(initialSettings.venue_lng))
      setRadiusM(String(initialSettings.radius_m ?? DEFAULT_RADIUS_M))
      setLateGraceMinutes(String(initialSettings.late_grace_minutes ?? DEFAULT_LATE_GRACE_MINUTES))
      setRequireLocation(initialSettings.require_location !== false)
      return undefined
    }
    if (!`${workspaceId ?? ''}`.trim()) return undefined
    loadAttendanceSettings(workspaceId)
      .then((settings) => {
        if (cancelled || !settings) return
        setLat(settings.venue_lat == null ? '' : String(settings.venue_lat))
        setLng(settings.venue_lng == null ? '' : String(settings.venue_lng))
        setRadiusM(String(settings.radius_m ?? DEFAULT_RADIUS_M))
        setLateGraceMinutes(String(settings.late_grace_minutes ?? DEFAULT_LATE_GRACE_MINUTES))
        setRequireLocation(settings.require_location !== false)
      })
      .catch((loadError) => {
        if (!cancelled) setError(attendanceErrorMessage(loadError))
      })
    return () => {
      cancelled = true
    }
  }, [workspaceId, initialSettings])

  async function useMyLocation() {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const position = await readCurrentPositionWithNotice()
      if (position.lat == null || position.lng == null) {
        setError(t('We could not read this device’s location.'))
        return
      }
      setLat(String(position.lat))
      setLng(String(position.lng))
      setMessage(t('Location filled in. Save to keep it as the venue.'))
    } catch (locationError) {
      setError(locationError?.code === 'no_location'
        ? t('Location is off. Turn it on in your device settings, or type the latitude and longitude.')
        : t("We could not read this device’s location. Type the latitude and longitude."))
    } finally {
      setBusy(false)
    }
  }

  async function save(event) {
    event.preventDefault()
    const validation = validateVenueSettings({
      lat,
      lng,
      radiusM: Number(radiusM),
      lateGraceMinutes: Number(lateGraceMinutes),
    })
    if (!validation.ok) {
      setError(validation.message)
      setMessage('')
      return
    }
    setBusy(true)
    setError('')
    try {
      await setAttendanceSettings({
        workspaceId,
        lat: validation.lat,
        lng: validation.lng,
        radiusM: validation.radiusM,
        lateGraceMinutes: validation.lateGraceMinutes,
        requireLocation,
        timezone: timeZone || null,
      })
      setMessage(validation.lat == null
        ? t("Saved. Venue location is still not set.")
        : t("Venue location saved."))
      // One venue point everywhere: mirror the pin into the business
      // profile, and say so plainly if that second save fails.
      try {
        await onLocationSaved?.(validation.lat, validation.lng)
      } catch {
        setError(t('The clock location was saved, but the business profile pin could not be updated. Save the profile again to sync them.'))
      }
    } catch (saveError) {
      setError(attendanceErrorMessage(saveError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="attendance-venue" onSubmit={save} aria-label={t("Venue location")}>
      <h4 className="workspace-venue-card-title">
        <AttendanceIcon name="pin" />
        {t("Venue location")}
      </h4>
      <p className="workspace-section-subtitle">
        {t("Used only when someone clocks in or out. The phone’s exact location is not saved.")}
      </p>
      <div className="attendance-venue-actions">
        <button type="button" className="attendance-action attendance-action-in" onClick={useMyLocation} disabled={busy}>
          <AttendanceIcon name="pin" />{t('Use my current location')}
        </button>
      </div>
      <VenueLocationMap
        lat={lat}
        lng={lng}
        radiusM={Number(radiusM) || DEFAULT_RADIUS_M}
        disabled={busy}
        onChange={(nextLat, nextLng) => {
          setLat(String(nextLat))
          setLng(String(nextLng))
          setMessage(t('Pin moved. Save to keep it as the venue.'))
        }}
      />
      <div className="attendance-venue-grid">
        <label className="attendance-field">
          {t("Latitude")}
          <input inputMode="decimal" value={lat} onChange={(event) => setLat(event.target.value)} placeholder="35.1856" />
        </label>
        <label className="attendance-field">
          {t("Longitude")}
          <input inputMode="decimal" value={lng} onChange={(event) => setLng(event.target.value)} placeholder="33.3823" />
        </label>
      </div>
      <fieldset className="attendance-radius">
        <legend>{t("Radius")}</legend>
        <div className="attendance-person-row">
          {RADIUS_CHOICES_M.map((choice) => (
            <button
              key={choice}
              type="button"
              className={`attendance-choice${Number(radiusM) === choice ? ' is-selected' : ''}`}
              onClick={() => setRadiusM(String(choice))}
            >
              {t('{{count}} m', { count: choice })}
            </button>
          ))}
        </div>
        <label className="attendance-field">
          {t("Metres (25–1000)")}
          <input
            inputMode="numeric"
            value={radiusM}
            onChange={(event) => setRadiusM(event.target.value.replace(/[^\d]/g, ''))}
          />
        </label>
      </fieldset>
      <label className="attendance-field">
        {t("Late grace (minutes)")}
        <input
          inputMode="numeric"
          value={lateGraceMinutes}
          onChange={(event) => setLateGraceMinutes(event.target.value.replace(/[^\d]/g, ''))}
        />
      </label>
      <label className="attendance-toggle">
        <input
          type="checkbox"
          checked={requireLocation}
          onChange={function toggleRequireLocation(event) { setRequireLocation(event.target.checked) }}
        />
        <span className="attendance-toggle-copy">
          {t("Require location for clock in")}
          <small>
            {requireLocation
              ? t('On: staff must be inside the circle to clock in and out. Outside it, they send a note for approval.')
              : t('Off: no location is asked at all. Staff clock in and out from anywhere.')}
          </small>
        </span>
      </label>
      {message ? <p className="attendance-clock-message" role="status">{message}</p> : null}
      {error ? <p className="attendance-clock-banner is-alert" role="alert">{error}</p> : null}
      <button type="submit" className="attendance-action attendance-action-in" disabled={busy}>
        {t("Save venue location")}
      </button>
    </form>
  )
}
