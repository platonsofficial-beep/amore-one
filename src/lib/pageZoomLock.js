/**
 * Page zoom lock for the signed-in app (Platon 2027-01-02).
 *
 * Pinching an invoice photo zoomed the WHOLE app on his iPhone: the
 * invoice viewer was a plain <img>, so iOS took the pinch as a page
 * zoom and the drawer, buttons and all, blew up and stayed panned.
 * The app is an app, not a document — pinch belongs to the photo
 * (InvoicePhotoViewer), the floor plan and other surfaces that handle
 * it themselves, never to the page around them.
 *
 * Three layers, because no single one holds on iOS:
 *  1. viewport maximum-scale/user-scalable — respected by the
 *     installed PWA; Safari in a tab ignores it for accessibility.
 *  2. gesturestart/gesturechange preventDefault — Safari's own
 *     proprietary pinch events; stopping them stops the page zoom
 *     in a tab too. Touch/pointer events still fire, so surfaces
 *     with their own pinch (invoice photo, floor plan) keep working.
 *  3. touch-action pan-x pan-y on html/body — no pinch-zoom in the
 *     intersection, so other engines do not zoom the page either,
 *     while normal one-finger scrolling is untouched.
 *
 * Applied only to the app itself (see main.jsx): the public booking
 * page and the legal pages stay zoomable for guests.
 */
let lockedWindow = null

function preventGesture(event) {
  event.preventDefault()
}

export function lockPageZoom(win = typeof window === 'undefined' ? undefined : window) {
  if (!win?.document || lockedWindow === win) return false
  lockedWindow = win
  const doc = win.document

  const meta = doc.querySelector('meta[name="viewport"]')
  if (meta) {
    const parts = meta
      .getAttribute('content')
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .filter((part) => !/^(maximum-scale|user-scalable)\s*=/i.test(part))
    parts.push('maximum-scale=1.0', 'user-scalable=no')
    meta.setAttribute('content', parts.join(', '))
  }

  doc.documentElement.style.touchAction = 'pan-x pan-y'
  if (doc.body) doc.body.style.touchAction = 'pan-x pan-y'

  // Non-passive on purpose: a passive listener cannot preventDefault,
  // and the zoom would already be under way.
  win.addEventListener('gesturestart', preventGesture, { passive: false })
  win.addEventListener('gesturechange', preventGesture, { passive: false })
  return true
}
