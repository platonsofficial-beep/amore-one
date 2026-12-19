import { useEffect, useMemo, useRef, useState } from 'react'
import {
  MAP_DEFAULT_ZOOM,
  MAP_FALLBACK_CENTER,
  MAP_MAX_ZOOM,
  MAP_MIN_ZOOM,
  clampZoom,
  latLngToWorldPx,
  pointOffsetPx,
  radiusCirclePx,
  tileUrl,
  visibleTiles,
  worldPxToLatLng,
} from '../../lib/venueMap'
import { t } from '../../i18n/i18n'

function validPoint(lat, lng) {
  const latNumber = Number(lat)
  const lngNumber = Number(lng)
  if (lat === '' || lng === '' || lat == null || lng == null) return null
  if (!Number.isFinite(latNumber) || !Number.isFinite(lngNumber)) return null
  if (latNumber < -90 || latNumber > 90 || lngNumber < -180 || lngNumber > 180) return null
  return { lat: latNumber, lng: lngNumber }
}

/**
 * Dark venue pin picker: tap to place the pin, drag to move the map,
 * +/- to zoom. Tiles are decoration — if they cannot load (offline),
 * the pin, circle and coordinate fields still work.
 */
export function VenueLocationMap({ lat = '', lng = '', radiusM = 50, disabled = false, onChange }) {
  const pin = validPoint(lat, lng)
  const [center, setCenter] = useState(() => pin ?? MAP_FALLBACK_CENTER)
  const [zoom, setZoom] = useState(MAP_DEFAULT_ZOOM)
  const [size, setSize] = useState({ width: 640, height: 300 })
  const [tilesFailed, setTilesFailed] = useState(false)
  const frameRef = useRef(null)
  const dragRef = useRef(null)
  const emittedRef = useRef(null)

  // Follow outside changes (GPS button, typed coordinates) without
  // fighting the owner's own taps/drags.
  useEffect(() => {
    if (!pin) return
    const emitted = emittedRef.current
    if (emitted && Math.abs(emitted.lat - pin.lat) < 1e-7 && Math.abs(emitted.lng - pin.lng) < 1e-7) return
    setCenter(pin)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin?.lat, pin?.lng])

  useEffect(() => {
    const frame = frameRef.current
    if (!frame || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (rect?.width > 0) setSize({ width: rect.width, height: rect.height || 300 })
    })
    observer.observe(frame)
    return () => observer.disconnect()
  }, [])

  const tiles = useMemo(
    () => visibleTiles(center, zoom, size.width, size.height),
    [center, zoom, size],
  )
  const pinOffset = pin ? pointOffsetPx(center, pin, zoom) : null
  const circleRadius = pin ? radiusCirclePx(radiusM, pin.lat, zoom) : 0

  function placePinAt(clientX, clientY) {
    const rect = frameRef.current?.getBoundingClientRect()
    if (!rect || disabled) return
    const centre = latLngToWorldPx(center.lat, center.lng, zoom)
    const point = worldPxToLatLng(
      centre.x + (clientX - rect.left - rect.width / 2),
      centre.y + (clientY - rect.top - rect.height / 2),
      zoom,
    )
    const next = {
      lat: Math.round(point.lat * 1e6) / 1e6,
      lng: Math.round(point.lng * 1e6) / 1e6,
    }
    emittedRef.current = next
    onChange?.(next.lat, next.lng)
  }

  function onPointerDown(event) {
    if (disabled) return
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      center,
      moved: false,
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  function onPointerMove(event) {
    const drag = dragRef.current
    if (!drag || disabled) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true
    if (!drag.moved) return
    const centre = latLngToWorldPx(drag.center.lat, drag.center.lng, zoom)
    setCenter(worldPxToLatLng(centre.x - dx, centre.y - dy, zoom))
  }

  function onPointerUp(event) {
    const drag = dragRef.current
    dragRef.current = null
    if (!drag || disabled) return
    if (!drag.moved) placePinAt(event.clientX, event.clientY)
  }

  return (
    <div className="venue-map-wrap">
      <p className="venue-map-hint">
        {pin
          ? t('Tap the map to move the pin. The circle is the area where staff can clock in.')
          : t('Tap the map to place the pin on your venue.')}
      </p>
      <div
        ref={frameRef}
        className="venue-map"
        role="application"
        aria-label={t('Venue location map')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { dragRef.current = null }}
      >
        {tiles.map((tile) => (
          <img
            key={tile.key}
            className="venue-map-tile"
            src={tileUrl(tile)}
            alt=""
            draggable={false}
            style={{ left: tile.left, top: tile.top }}
            onLoad={() => setTilesFailed(false)}
            onError={(event) => { event.currentTarget.style.opacity = '0'; setTilesFailed(true) }}
          />
        ))}
        {pin && circleRadius > 0 ? (
          <span
            className="venue-map-circle"
            aria-hidden="true"
            style={{
              width: circleRadius * 2,
              height: circleRadius * 2,
              left: `calc(50% + ${pinOffset.x}px)`,
              top: `calc(50% + ${pinOffset.y}px)`,
            }}
          />
        ) : null}
        {pin ? (
          <span
            className="venue-map-pin"
            aria-hidden="true"
            style={{
              left: `calc(50% + ${pinOffset.x}px)`,
              top: `calc(50% + ${pinOffset.y}px)`,
            }}
          >
            <svg viewBox="0 0 24 24" focusable="false">
              <path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z" />
            </svg>
          </span>
        ) : null}
        {tilesFailed ? (
          <span className="venue-map-offline" role="status">
            {t('The map could not load. You can still tap to place the pin, or type the coordinates below.')}
          </span>
        ) : null}
        <span className="venue-map-zoom">
          <button
            type="button"
            aria-label={t('Zoom in')}
            disabled={disabled || zoom >= MAP_MAX_ZOOM}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => setZoom((value) => clampZoom(value + 1))}
          >
            {'+'}
          </button>
          <button
            type="button"
            aria-label={t('Zoom out')}
            disabled={disabled || zoom <= MAP_MIN_ZOOM}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => setZoom((value) => clampZoom(value - 1))}
          >
            {'−'}
          </button>
        </span>
        <span className="venue-map-attribution">
          © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" onPointerDown={(event) => event.stopPropagation()}>{'OpenStreetMap contributors'}</a>
        </span>
      </div>
    </div>
  )
}
