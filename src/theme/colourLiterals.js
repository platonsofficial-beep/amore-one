// Counts raw colour literals (hex, rgb/rgba, hsl/hsla) in CSS so the palette cannot drift.
export const COLOUR_LITERAL_RE = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/g

export function countColourLiterals(css) {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
  // A literal used only as the fallback of a brand token
  // (var(--one-surface-card, #18283d)) is not palette drift: it is the
  // token's own value, kept so a stale-CSS mix after a deploy cannot
  // leave the surface transparent (white-on-white, 2026-12-19).
  const withoutTokenFallbacks = withoutComments.replace(
    /var\(\s*--one-[a-z0-9-]+\s*,\s*(?:#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?)\([^)]*\))\s*\)/g,
    'var(--token)',
  )
  return (withoutTokenFallbacks.match(COLOUR_LITERAL_RE) || []).length
}
