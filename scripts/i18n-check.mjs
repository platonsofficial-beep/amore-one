import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const en = JSON.parse(readFileSync('src/i18n/locales/en.json', 'utf8'))
const el = JSON.parse(readFileSync('src/i18n/locales/el.json', 'utf8'))
const enKeys = Object.keys(en).sort()
const elKeys = Object.keys(el).sort()
const missingInEl = enKeys.filter((key) => !(key in el))
const missingInEn = elKeys.filter((key) => !(key in en))
if (missingInEl.length || missingInEn.length) {
  console.error('Locale catalogs are out of sync.')
  if (missingInEl.length) console.error('Missing in el:', missingInEl.join('\n'))
  if (missingInEn.length) console.error('Missing in en:', missingInEn.join('\n'))
  process.exit(1)
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      if (name === 'i18n' || name === 'node_modules') return []
      return walk(path)
    }
    return /\.(js|jsx)$/.test(name) ? [path] : []
  })
}

const files = walk('src')
const used = new Set()
const call = /(?<![\w.])t\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g
for (const file of files) {
  const source = readFileSync(file, 'utf8')
  for (const match of source.matchAll(call)) {
    used.add(match[2].replace(/\\'/g, "'").replace(/\\"/g, '"'))
  }
}
const missingUsed = [...used].filter((key) => !(key in el)).sort()
if (missingUsed.length) {
  console.error('Greek catalog is missing keys used in code:')
  console.error(missingUsed.join('\n'))
  process.exit(1)
}

const textNode = />\s*([A-Za-z][^<{]{2,80})\s*</g
let hardcoded = 0
for (const file of files) {
  if (file.includes('.test.')) continue
  const source = readFileSync(file, 'utf8')
  hardcoded += [...source.matchAll(textNode)].length
}

const baselinePath = 'src/i18n/hardcodedBaseline.json'
const update = process.argv.includes('--update-baseline')
if (update) {
  writeFileSync(baselinePath, `${JSON.stringify({ jsxTextNodes: hardcoded }, null, 2)}\n`)
}
const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'))
if (hardcoded > baseline.jsxTextNodes) {
  console.error(`New hard-coded UI text (${hardcoded} > ${baseline.jsxTextNodes}). Use t('English') and add el.json.`)
  process.exit(1)
}

// Direct English notice literals: setStockItemsNotice('Stock item updated.'),
// setError("..."), setToast(`...`), showToast/notify/showNotice('...'),
// setActionError(id, '...'), and window.confirm('...') bypass t(), so the
// Greek UI shows English. Wrap the sentence in t('...') and add it to
// el.json (en.json keeps the English sentence as its own value).
//
// Allowlist, by design:
// - The typed confirmation phrase DELETE PURCHASE ORDERS (and literals that
//   contain it): the owner decision on localizing that phrase is still
//   pending, so it stays exactly as typed until then.
// - Typed-name/label interpolations whose static text carries no English
//   words, e.g. setNotice(`${createdLabel}.`) or `DELETE ${name}`: the
//   words come from t() or from a name the user typed, not from a literal.
// - Single lowercase words (setError('full')): internal error codes that
//   are matched, not displayed.
// - LEGACY_NOTICE_LITERALS below: pre-existing literals outside the
//   stock/supplier/order scope, listed exactly (file::setter::literal) so
//   no new one can slip in unnoticed. Remove an entry when its literal is
//   localized; do not add entries for new code.
const LEGACY_NOTICE_LITERALS = new Set([
  "src/App.jsx::setAssignmentError::Template name is required.",
  "src/App.jsx::setAssignmentError::Select a different week to copy from.",
  "src/App.jsx::setPublishError::Week start date is missing for publish.",
  "src/App.jsx::setAssignmentError::Select a target day first.",
  "src/App.jsx::setAssignmentError::Source and target day must be different.",
  "src/App.jsx::setAssignmentError::Select a target week first.",
  "src/App.jsx::setAssignmentError::Select a different week as the copy target.",
  "src/App.jsx::setAssignmentError::Current week has no assignments to copy.",
  "src/App.jsx::setAssignmentError::This week is already empty.",
  "src/App.jsx::setAssignmentError::Copy to next day is unavailable.",
  "src/App.jsx::setAssignmentError::Copy to rest of week is unavailable.",
  "src/App.jsx::setAssignmentError::No assignments to duplicate.",
  "src/App.jsx::setAssignmentError::There is no next day to duplicate into.",
  "src/App.jsx::setAssignmentError::No assignments found in this shift cell.",
  "src/App.jsx::setAssignmentError::Select a weekly template first.",
  "src/App.jsx::setAssignmentError::Selected template was not found.",
  "src/App.jsx::setAssignmentError::Required staffing must be between 0 and 99.",
  "src/App.jsx::setAssignmentError::Shift template could not be found.",
  "src/App.jsx::setAssignmentError::Area is required before saving to template.",
  "src/App.jsx::setAssignmentError::Cannot save assignment.",
  "src/App.jsx::setAssignmentError::Please add a valid start and end time.",
  "src/App.jsx::setAssignmentError::Role is required.",
  "src/App.jsx::setAssignmentError::Employee could not be found.",
  "src/App.jsx::setAssignmentError::This employee is not available for assignment.",
  "src/App.jsx::setAssignmentError::Could not determine a position for this employee. Use + to assign manually.",
  "src/App.jsx::setAssignmentError::This employee is already assigned here.",
  "src/App.jsx::setAssignmentError::This shift template needs an area before drag assignment.",
  "src/App.jsx::setFloorLockToast::Map locked",
  "src/App.jsx::setFloorLockToast::Floor locked",
  "src/App.jsx::setSaveError::Workspace is not ready yet.",
  "src/App.jsx::window.confirm::Discard unsaved availability changes?",
  "src/App.jsx::window.confirm::Discard unsaved employee changes?",
  "src/components/floor/EmbeddedFloorPlanEditor.jsx::setReturnPrepareMessage::Preparing published layout…",
  "src/components/floor/EmbeddedFloorPlanEditor.jsx::window.confirm::Discard unsaved layout changes and exit?",
  "src/components/mobile/MobileAvailabilityView.jsx::setSuccessMessage::Availability updated successfully.",
  "src/components/profile/ProfilePhotoBlock.jsx::setError::Sign in to update your photo.",
  "src/components/reservations/HostReservationEditPanel.jsx::window.confirm::Delete reservation for ${guestLabel}? This will remove the booking and clear any table assignments.",
  "src/components/team/EmployeeAccountConnectionSection.jsx::setActionError::Unable to copy invite link.",
  "src/components/team/LeaveHistoryPanel.jsx::setSuccessMessage::Leave request withdrawn.",
  "src/components/team/ManagerLeaveDetailsDrawer.jsx::setRejectionReasonError::A rejection reason is required.",
  "src/components/team/ManagerLeaveInbox.jsx::setErrorMessage::Workspace is required to load pending leave.",
  "src/components/team/ManagerLeaveInbox.jsx::setSuccessMessage::Leave request approved.",
  "src/components/team/ManagerLeaveInbox.jsx::setSuccessMessage::Leave request rejected.",
  "src/components/workspace/WorkspaceSystemSection.jsx::setCopyMessage::Copied",
  "src/components/workspace/WorkspaceSystemSection.jsx::setCopyMessage::Copy failed",
  "src/floor-plan-builder/components/BuilderInspector.jsx::window.confirm::Delete ${count} selected tables?",
  "src/floor-plan-builder/components/BuilderInspector.jsx::window.confirm::Delete table ${tableNumber || ''}?",
])

const noticeLiteralPatterns = [
  /\b(set[A-Za-z]*(?:Notice|Error|Message|Toast|Success)|showToast|notify|showNotice)\s*\(\s*(['"`])((?:\\.|(?!\2).)*)\2/gs,
  /\b(set[A-Za-z]*(?:Notice|Error|Message|Toast|Success))\s*\(\s*[A-Za-z_$][\w$]*\s*,\s*(['"`])((?:\\.|(?!\2).)*)\2/gs,
  /\b(window\.confirm)\s*\(\s*(['"`])((?:\\.|(?!\2).)*)\2/gs,
]
const noticeViolations = []
for (const file of files) {
  if (file.includes('.test.')) continue
  const source = readFileSync(file, 'utf8')
  for (const pattern of noticeLiteralPatterns) {
    for (const match of source.matchAll(pattern)) {
      const [, setter, , literal] = match
      const staticText = literal.replace(/\$\{[^}]*\}/g, '')
      if (!/[A-Za-z]{2,}/.test(staticText)) continue
      if (/^[a-z]+$/.test(literal)) continue
      if (literal.includes('DELETE PURCHASE ORDERS')) continue
      if (/^DELETE(\s*\$\{[^}]*\})?$/.test(literal.trim())) continue
      if (LEGACY_NOTICE_LITERALS.has(`${file}::${setter}::${literal}`)) continue
      const line = source.slice(0, match.index).split('\n').length
      noticeViolations.push(`${file}:${line} ${setter}(${JSON.stringify(literal)})`)
    }
  }
}
if (noticeViolations.length) {
  console.error('Direct English notice literals bypass t(). Wrap them in t(...) and add el.json:')
  console.error(noticeViolations.join('\n'))
  process.exit(1)
}

const covered = used.size
const total = covered + hardcoded
const percent = total ? Math.round((covered / total) * 100) : 100
console.log(`i18n ok: ${enKeys.length} shared keys, ${covered} t() calls, ${hardcoded} remaining JSX text nodes, about ${percent}% of scanned UI text is keyed.`)
