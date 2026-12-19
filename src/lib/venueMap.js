// Slippy-map maths for the venue pin picker. No map library: the picker
// renders OpenStreetMap tiles itself (darkened by CSS), so the bundle stays unchanged and
// the pin/coordinate fields keep working when tiles cannot load.

export const TILE_SIZE = 256
export const MAP_MIN_ZOOM = 14
export const MAP_MAX_ZOOM = 19
export const MAP_DEFAULT_ZOOM = 17
// Nicosia, only as a starting view before any pin exists.
export const MAP_FALLBACK_CENTER = { lat: 35.1856, lng: 33.3823 }

const MAX_LAT = 85.05112878

export function clampZoom(zoom) {
  const value = Math.round(Number(zoom) || MAP_DEFAULT_ZOOM)
  return Math.min(MAP_MAX_ZOOM, Math.max(MAP_MIN_ZOOM, value))
}

export function latLngToWorldPx(lat, lng, zoom) {
  const scale = TILE_SIZE * 2 ** clampZoom(zoom)
  const clampedLat = Math.min(MAX_LAT, Math.max(-MAX_LAT, Number(lat) || 0))
  const sin = Math.sin((clampedLat * Math.PI) / 180)
  return {
    x: ((Number(lng) || 0) + 180) / 360 * scale,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale,
  }
}

export function worldPxToLatLng(x, y, zoom) {
  const scale = TILE_SIZE * 2 ** clampZoom(zoom)
  const lng = (x / scale) * 360 - 180
  const n = Math.PI - (2 * Math.PI * y) / scale
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)))
  return {
    lat: Math.min(90, Math.max(-90, lat)),
    lng: Math.min(180, Math.max(-180, lng)),
  }
}

/** Ground metres covered by one screen pixel at this latitude/zoom. */
export function metresPerPixel(lat, zoom) {
  const clampedLat = Math.min(MAX_LAT, Math.max(-MAX_LAT, Number(lat) || 0))
  return (156543.03392 * Math.cos((clampedLat * Math.PI) / 180)) / 2 ** clampZoom(zoom)
}

export function radiusCirclePx(radiusM, lat, zoom) {
  const radius = Number(radiusM)
  if (!Number.isFinite(radius) || radius <= 0) return 0
  return radius / metresPerPixel(lat, zoom)
}

/** Tiles needed to cover a width×height viewport centred on `center`. */
export function visibleTiles(center, zoom, width, height) {
  const z = clampZoom(zoom)
  const centre = latLngToWorldPx(center.lat, center.lng, z)
  const left = centre.x - width / 2
  const top = centre.y - height / 2
  const maxTile = 2 ** z - 1
  const tiles = []
  for (let ty = Math.floor(top / TILE_SIZE); ty * TILE_SIZE < top + height; ty += 1) {
    for (let tx = Math.floor(left / TILE_SIZE); tx * TILE_SIZE < left + width; tx += 1) {
      if (tx < 0 || ty < 0 || tx > maxTile || ty > maxTile) continue
      tiles.push({
        key: `${z}/${tx}/${ty}`,
        x: tx,
        y: ty,
        z,
        left: tx * TILE_SIZE - left,
        top: ty * TILE_SIZE - top,
      })
    }
  }
  return tiles
}

export function tileUrl(tile) {
  // OpenStreetMap standard tiles (no API key); the picker darkens them
  // with a CSS filter to match the app. Attribution stays visible.
  return `https://tile.openstreetmap.org/${tile.z}/${tile.x}/${tile.y}.png`
}

/** Screen offset (px from viewport centre) of a point, for pin/circle. */
export function pointOffsetPx(center, point, zoom) {
  const centre = latLngToWorldPx(center.lat, center.lng, zoom)
  const target = latLngToWorldPx(point.lat, point.lng, zoom)
  return { x: target.x - centre.x, y: target.y - centre.y }
}
