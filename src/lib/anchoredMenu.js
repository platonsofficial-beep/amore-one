import { useEffect, useRef } from 'react'

/**
 * Anchored menus are portalled to <body> with position:fixed coordinates
 * measured once from their trigger. On iOS the page can keep moving under
 * them (momentum scroll, keyboard visual-viewport pan) without a scroll
 * event the menu can follow, so the list ends up floating over unrelated
 * content — Platon's seating start-time list stayed at the bottom of the
 * screen while the form scrolled away (2026-12-30).
 *
 * One rule for every anchored menu in the app, matching the schedule cell
 * menu and the host status picker: scrolling anywhere outside the menu, or
 * the visual viewport moving (keyboard, rotation, pinch pan), closes it.
 * Scrolling inside the menu itself never closes it.
 *
 * No grace period by default: a scroll in the first moments after
 * opening is exactly the ghost case (page yanked away under a fixed
 * list), so it must close the menu too (Platon 2026-12-30).
 * Pickers that autofocus a search field pass a longer grace period and
 * closeOnViewportChange:false — the keyboard opening for their own search
 * box must not dismiss them; they reposition instead, and a later outside
 * scroll still closes them.
 */
export function useCloseAnchoredMenuOnScroll(isOpen, onClose, panelRef, {
  enabled = true,
  graceMs = 0,
  closeOnViewportChange = true,
} = {}) {
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!isOpen || !enabled || typeof window === 'undefined') return undefined
    const openedAt = Date.now()
    const inGrace = () => Date.now() - openedAt < graceMs

    const handleScroll = (event) => {
      if (inGrace()) return
      const target = event.target
      if (target instanceof Node && panelRef?.current?.contains(target)) return
      onCloseRef.current?.()
    }
    const handleViewportChange = () => {
      if (inGrace()) return
      onCloseRef.current?.()
    }

    window.addEventListener('scroll', handleScroll, true)
    const viewport = closeOnViewportChange ? window.visualViewport : null
    viewport?.addEventListener('resize', handleViewportChange)
    viewport?.addEventListener('scroll', handleViewportChange)
    return () => {
      window.removeEventListener('scroll', handleScroll, true)
      viewport?.removeEventListener('resize', handleViewportChange)
      viewport?.removeEventListener('scroll', handleViewportChange)
    }
  }, [isOpen, enabled, graceMs, closeOnViewportChange, panelRef])
}
