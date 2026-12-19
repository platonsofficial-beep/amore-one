// Stroke icons in the app's design language (same style as
// StockActionIcon): 16px viewBox, currentColor, rounded caps.
// Replaces emoji glyphs on attendance / venue-location screens.
const PATHS = {
  play: <path d="M5.5 3.8v8.4L12.4 8z" />,
  clock: (
    <>
      <circle cx="8" cy="8" r="5.6" />
      <path d="M8 5.2V8l2 1.4" />
    </>
  ),
  mail: (
    <>
      <rect x="2.4" y="3.8" width="11.2" height="8.4" rx="1.6" />
      <path d="m3 5 5 3.6L13 5" />
    </>
  ),
  pencil: (
    <>
      <path d="M10.9 3.1a1.7 1.7 0 0 1 2.4 2.4L6 12.8l-3 .8.8-3z" />
      <path d="m9.6 4.4 2 2" />
    </>
  ),
  pin: (
    <>
      <path d="M8 13.8S3.9 9.9 3.9 6.6a4.1 4.1 0 0 1 8.2 0C12.1 9.9 8 13.8 8 13.8z" />
      <circle cx="8" cy="6.6" r="1.5" />
    </>
  ),
  warning: (
    <>
      <path d="M8 2.8 14 13H2z" />
      <path d="M8 6.6v3" />
      <circle cx="8" cy="11.2" r="0.7" fill="currentColor" stroke="none" />
    </>
  ),
  coffee: (
    <>
      <path d="M3.4 6h7.4v4a3 3 0 0 1-3 3H6.4a3 3 0 0 1-3-3z" />
      <path d="M10.8 7h.7a1.9 1.9 0 0 1 0 3.8h-.9" />
    </>
  ),
  check: <path d="m3.4 8.6 3 3L12.6 5" />,
  tag: (
    <>
      <path d="M3 3h5.2L13.4 8.2a1.8 1.8 0 0 1 0 2.6l-2.6 2.6a1.8 1.8 0 0 1-2.6 0L3 8.2z" />
      <circle cx="5.6" cy="5.6" r="1" />
    </>
  ),
  utensils: (
    <>
      <path d="M5 2.8v4M3.6 2.8v2.4a1.4 1.4 0 0 0 2.8 0V2.8M5 6.8v6.4" />
      <path d="M11.4 2.8c-1 .8-1.5 2.2-1.5 3.6 0 1.2.6 1.9 1.5 1.9v5" />
    </>
  ),
  x: <path d="m4.4 4.4 7.2 7.2M11.6 4.4l-7.2 7.2" />,
}

export function AttendanceIcon({ name }) {
  return (
    <svg
      className="attendance-icon"
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {PATHS[name] ?? PATHS.clock}
    </svg>
  )
}
