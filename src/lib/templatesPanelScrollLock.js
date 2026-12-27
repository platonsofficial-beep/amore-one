// While the shift-templates panel is open, touch/wheel scrolling must
// stay inside the panel. On iPhone the gesture chained to the schedule
// behind it, so the background moved and the panel did not (2026-12-27).
export const TEMPLATES_PANEL_OPEN_CLASS = 'one-templates-panel-open'

export function installTemplatesPanelScrollLock(panel, doc = document) {
  if (!panel || !doc?.body) return () => {}
  doc.body.classList.add(TEMPLATES_PANEL_OPEN_CLASS)
  const block = (event) => {
    const target = event.target
    if (target instanceof Node && panel.contains(target)) return
    event.preventDefault()
  }
  doc.addEventListener('touchmove', block, { passive: false })
  doc.addEventListener('wheel', block, { passive: false })
  return () => {
    doc.body.classList.remove(TEMPLATES_PANEL_OPEN_CLASS)
    doc.removeEventListener('touchmove', block)
    doc.removeEventListener('wheel', block)
  }
}
