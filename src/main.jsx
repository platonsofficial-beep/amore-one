import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './App.css'
// Mobile shell styles live in the entry bundle, not a lazy chunk:
// if that chunk's CSS is delayed or served stale by the service
// worker after a deploy, mobile cards fall back to default white buttons
// with near-white text (white-on-white Today cards, 2026-12-19).
import './mobileShell.css'
import { DeploySetupError } from './components/DeploySetupError.jsx'
import { getSupabaseSetupError } from './lib/supabaseEnv.js'
import { bindIslandSide } from './lib/islandInsets.js'
import { applySignupHandoff } from './lib/signupHandoff.js'
import { parsePublicBookingPath } from './lib/publicBooking.js'
import { lockPageZoom } from './lib/pageZoomLock.js'

bindIslandSide()
applySignupHandoff()

const LEGAL_PATHS = ['/privacy', '/terms', '/dpa', '/cookies', '/delete-account']
const legalPath = LEGAL_PATHS.find((path) => window.location.pathname.replace(/\/+$/, '') === path)
const bookingPath = parsePublicBookingPath(window.location.pathname)
// Pinch belongs to the photo/floor plan, never to the whole app
// (Platon 2027-01-02). Public booking and legal pages stay zoomable.
if (!legalPath && !bookingPath) lockPageZoom()
const isAuthDisabled = import.meta.env.VITE_AUTH_DISABLED === 'true'
const previewParams = import.meta.env.DEV ? new URLSearchParams(window.location.search) : null
const hoursShot = previewParams?.get('preview') === 'hours'
  ? (previewParams.get('shot') || 'list')
  : ''
const staffHoursShot = previewParams?.get('preview') === 'staff-hours'
  ? (previewParams.get('shot') || 'settings')
  : ''
const teamTabShot = previewParams?.get('preview') === 'team-tab'
  ? (previewParams.get('shot') || 'today')
  : ''
const bookingSeatingShot = previewParams?.get('preview') === 'booking-seating'
  ? (previewParams.get('shot') || 'landscape')
  : ''
const supabaseSetupError = hoursShot || staffHoursShot || teamTabShot || bookingSeatingShot || bookingPath ? null : getSupabaseSetupError()

if (hoursShot) {
  const { HoursReviewPreview } = await import('./hoursReviewPreview.jsx')
  createRoot(document.getElementById('root')).render(
    <HoursReviewPreview shot={hoursShot} />,
  )
} else if (staffHoursShot) {
  const { StaffHoursSettingsPreview } = await import('./staffHoursSettingsPreview.jsx')
  createRoot(document.getElementById('root')).render(
    <StaffHoursSettingsPreview shot={staffHoursShot} />,
  )
} else if (teamTabShot) {
  const { TeamTabPreview } = await import('./teamTabPreview.jsx')
  createRoot(document.getElementById('root')).render(
    <TeamTabPreview shot={teamTabShot} />,
  )
} else if (bookingSeatingShot) {
  const { BookingSeatingPreview } = await import('./bookingSeatingPreview.jsx')
  createRoot(document.getElementById('root')).render(
    <BookingSeatingPreview shot={bookingSeatingShot} />,
  )
} else if (bookingPath) {
  import('./publicBooking/publicBookingEntry.jsx')
    .then(({ mountPublicBooking }) => mountPublicBooking(bookingPath))
    .catch(() => {
      const root = document.getElementById('root')
      if (root) root.textContent = 'Online reservations are not available right now.'
    })
} else if (legalPath) {
  import('./legalEntry.jsx').then(({ mountLegalPage }) => mountLegalPage(legalPath))
} else if (supabaseSetupError && !isAuthDisabled) {
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <DeploySetupError message={supabaseSetupError} />
    </StrictMode>,
  )
} else {
  import('./appEntry.jsx')
}
