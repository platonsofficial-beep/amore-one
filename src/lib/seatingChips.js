/**
 * Package F: duplicate seating records (same name + start time, e.g. two
 * «Dinner 1 19:00») showed as identical filter chips. Display one chip per
 * name+time; the underlying records are untouched and selecting the chip
 * still matches bookings tied to any of the duplicates.
 */
export function seatingChipKey(seating) {
  const name = `${seating?.name ?? ''}`.trim().toLowerCase()
  const startTime = `${seating?.startTime ?? seating?.start_time ?? ''}`.trim()
  return `${name}|${startTime}`
}

export function dedupeSeatingChips(seatings = []) {
  const seen = new Set()
  return (seatings ?? []).filter((seating) => {
    const key = seatingChipKey(seating)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
