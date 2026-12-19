import { describe, expect, it } from 'vitest'
import {
  MAP_DEFAULT_ZOOM,
  clampZoom,
  latLngToWorldPx,
  metresPerPixel,
  pointOffsetPx,
  radiusCirclePx,
  tileUrl,
  visibleTiles,
  worldPxToLatLng,
} from './venueMap'

describe('venue map maths', () => {
  it('round-trips latitude/longitude through world pixels', () => {
    const px = latLngToWorldPx(35.1856, 33.3823, MAP_DEFAULT_ZOOM)
    const back = worldPxToLatLng(px.x, px.y, MAP_DEFAULT_ZOOM)
    expect(back.lat).toBeCloseTo(35.1856, 5)
    expect(back.lng).toBeCloseTo(33.3823, 5)
  })

  it('clamps zoom to the supported range', () => {
    expect(clampZoom(3)).toBe(14)
    expect(clampZoom(25)).toBe(19)
    expect(clampZoom(17)).toBe(17)
  })

  it('sizes the radius circle in metres at Nicosia latitude', () => {
    // ~0.98 m/px at zoom 17, so a 50 m radius is about 51 px.
    expect(metresPerPixel(35.1856, 17)).toBeCloseTo(0.98, 1)
    expect(radiusCirclePx(50, 35.1856, 17)).toBeGreaterThan(45)
    expect(radiusCirclePx(50, 35.1856, 17)).toBeLessThan(58)
    expect(radiusCirclePx(100, 35.1856, 17)).toBeCloseTo(radiusCirclePx(50, 35.1856, 17) * 2, 5)
    expect(radiusCirclePx(0, 35.1856, 17)).toBe(0)
  })

  it('covers the viewport with tiles and builds tile urls', () => {
    const tiles = visibleTiles({ lat: 35.1856, lng: 33.3823 }, 17, 360, 300)
    expect(tiles.length).toBeGreaterThanOrEqual(4)
    expect(tileUrl(tiles[0])).toMatch(/^https:\/\/tile\.openstreetmap\.org\/17\/\d+\/\d+\.png$/)
  })

  it('offsets the pin from the centre', () => {
    expect(pointOffsetPx({ lat: 35.1856, lng: 33.3823 }, { lat: 35.1856, lng: 33.3823 }, 17))
      .toEqual({ x: 0, y: 0 })
    const east = pointOffsetPx({ lat: 35.1856, lng: 33.3823 }, { lat: 35.1856, lng: 33.3833 }, 17)
    expect(east.x).toBeGreaterThan(0)
  })
})
