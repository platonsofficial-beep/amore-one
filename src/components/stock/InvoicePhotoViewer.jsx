import { useRef, useState } from 'react'
import { clampZoom, pinchZoom } from '../../lib/stockNewMovements'
import { t } from '../../i18n/i18n'
import './stockInvoice.css'

/**
 * Full-screen invoice photo with pinch zoom on the PHOTO only
 * (Platon 2027-01-02). The order drawer used to show a plain <img>,
 * so pinching zoomed the whole app and left it panned. Here the
 * stage owns the gesture: touch-action none keeps the browser out,
 * pinch scales around the fingers' midpoint, one finger pans once
 * zoomed, double-tap/double-click toggles, and the bar buttons do
 * the same for anyone who does not pinch. Closes only with Close,
 * never by tapping the backdrop (app-wide modal rule).
 */
export function InvoicePhotoViewer({ src, alt, onClose }) {
  const [scale, setScale] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const gesture = useRef(null)
  const lastTap = useRef(0)
  const stageRef = useRef(null)

  const clampOffset = (next, nextScale) => {
    const stage = stageRef.current
    if (!stage || nextScale <= 1) return { x: 0, y: 0 }
    const maxX = ((nextScale - 1) * stage.clientWidth) / 2
    const maxY = ((nextScale - 1) * stage.clientHeight) / 2
    return {
      x: Math.min(maxX, Math.max(-maxX, next.x)),
      y: Math.min(maxY, Math.max(-maxY, next.y)),
    }
  }

  const applyScale = (nextScale, anchor) => {
    const clamped = clampZoom(nextScale)
    if (anchor && scale > 0) {
      // Keep the photo point under the fingers where it is:
      // content point c = (anchor - offset) / scale, so the new
      // offset is anchor - c * clamped.
      const nextOffset = {
        x: anchor.x - ((anchor.x - offset.x) / scale) * clamped,
        y: anchor.y - ((anchor.y - offset.y) / scale) * clamped,
      }
      setOffset(clampOffset(nextOffset, clamped))
    } else if (clamped <= 1) {
      setOffset({ x: 0, y: 0 })
    } else {
      setOffset((current) => clampOffset(current, clamped))
    }
    setScale(clamped)
  }

  const reset = () => {
    setScale(1)
    setOffset({ x: 0, y: 0 })
  }

  const stagePoint = (touch) => {
    const rect = stageRef.current?.getBoundingClientRect()
    if (!rect) return { x: 0, y: 0 }
    return {
      x: touch.clientX - rect.left - rect.width / 2,
      y: touch.clientY - rect.top - rect.height / 2,
    }
  }

  const onTouchStart = (event) => {
    if (event.touches.length === 2) {
      const [a, b] = event.touches
      const mid = stagePoint({ clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 })
      gesture.current = {
        distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        scale,
        offset,
        mid,
      }
    } else if (event.touches.length === 1) {
      gesture.current = {
        x: event.touches[0].clientX - offset.x,
        y: event.touches[0].clientY - offset.y,
        startX: event.touches[0].clientX,
        startY: event.touches[0].clientY,
        moved: false,
      }
    }
  }

  const onTouchMove = (event) => {
    if (event.touches.length === 2 && gesture.current?.distance) {
      const [a, b] = event.touches
      const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
      const nextScale = pinchZoom(gesture.current.scale, gesture.current.distance, distance)
      const mid = gesture.current.mid
      const nextOffset = {
        x: mid.x - ((mid.x - gesture.current.offset.x) / gesture.current.scale) * nextScale,
        y: mid.y - ((mid.y - gesture.current.offset.y) / gesture.current.scale) * nextScale,
      }
      setScale(nextScale)
      setOffset(clampOffset(nextOffset, nextScale))
    } else if (event.touches.length === 1 && gesture.current?.x != null) {
      const touch = event.touches[0]
      if (Math.hypot(touch.clientX - gesture.current.startX, touch.clientY - gesture.current.startY) > 8) {
        gesture.current.moved = true
      }
      if (scale > 1) {
        setOffset(clampOffset({ x: touch.clientX - gesture.current.x, y: touch.clientY - gesture.current.y }, scale))
      }
    }
  }

  const onTouchEnd = (event) => {
    // Double-tap toggles zoom, like the Photos app. A tap that moved
    // (a pan) or ended a pinch never counts.
    if (event.touches.length === 0 && gesture.current?.x != null && !gesture.current.moved) {
      const now = Date.now()
      if (now - lastTap.current < 320) {
        lastTap.current = 0
        if (scale > 1) reset()
        else applyScale(2, stagePoint(event.changedTouches[0]))
      } else {
        lastTap.current = now
      }
    }
    if (event.touches.length === 0) gesture.current = null
  }

  return (
    <div className="stock-invoice-viewer" role="dialog" aria-modal="true" aria-label={alt || t('Invoice photo')}>
      <div className="stock-invoice-viewer-bar">
        <button type="button" className="ghost-btn" aria-label={t('Zoom out')} onClick={() => applyScale(scale - 0.25)} disabled={scale <= 1}>
          −
        </button>
        <span aria-live="polite">{Math.round(scale * 100)}%</span>
        <button type="button" className="ghost-btn" aria-label={t('Zoom in')} onClick={() => applyScale(scale + 0.25)} disabled={scale >= 4}>
          +
        </button>
        <button type="button" className="ghost-btn" aria-label={t('Zoom to 100%')} onClick={reset} disabled={scale <= 1}>
          100%
        </button>
        <button type="button" className="ghost-btn stock-invoice-viewer-close" aria-label={t('Close')} onClick={onClose}>
          ✕
        </button>
      </div>
      <div
        ref={stageRef}
        className="stock-invoice-viewer-stage"
        data-testid="invoice-photo-stage"
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onDoubleClick={() => (scale > 1 ? reset() : applyScale(2))}
      >
        <img
          src={src}
          alt={alt || t('Invoice photo')}
          draggable={false}
          style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` }}
        />
      </div>
    </div>
  )
}
