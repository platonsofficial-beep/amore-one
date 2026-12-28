import { useEffect, useState } from 'react'
import { computeLeaveBalance } from '../../lib/leave/leaveBalance'
import { fetchEmployeeLeaveHistory } from '../../services/leaveService'
import { LoadFailureBanner } from '../shell/LoadFailureBanner'
import { formatUserFacingLoadError, isLoadFailureMessage } from '../../lib/userFacingLoadError'
import { PersonAvatar } from '../identity/PersonAvatar'
import { EmployeeAccountConnectionSection } from './EmployeeAccountConnectionSection'
import { MemberAccessPanel } from './MemberAccessPanel'
import { useEscapeToClose } from '../../lib/useEscapeToClose'
import { ManagerLeaveInbox } from './ManagerLeaveInbox'
import {
  buildEmployeeTodayStatusCardPresentation,
  buildEmployeeTodayStatusDrawerIdentity,
  countEmployeesWorkingNow,
  formatEmployeeTodayShiftSummary,
  getEmployeeTodayStatusPillClass,
  isResolvedEmployeeOnLeaveToday,
} from '../../lib/employeeTodayStatusPresentation'
import { findDepartment } from '../../lib/venueCatalogTemplates'
import { canonicalVenueDepartment, venueDepartmentsMatch, VENUE_DEPARTMENT_PRESETS } from '../../lib/venueDepartments'
import { isEmployeeDisabled } from '../../services/staffService'
import {
  formatEmployeeSalaryDisplay,
  formatEmployeeWeeklyHoursDisplay,
  formatStoredPhoneForDisplay,
} from '../../lib/teamPeopleDisplay'
import { translateKnownLabel, translatePlaceLabel } from '../../lib/areaLabels'
import { t } from '../../i18n/i18n'

export const DEPARTMENT_FILTERS = ['All', ...VENUE_DEPARTMENT_PRESETS.filter((d) => d !== 'Other')]
export const DISABLED_PEOPLE_FILTER = 'Disabled'

// Disabled people only show under the "Disabled" chip; every other chip
// (including All) lists the active team.
export function employeeMatchesPeopleFilter(employee, activeFilter) {
  const disabled = isEmployeeDisabled(employee)
  if (activeFilter === DISABLED_PEOPLE_FILTER) return disabled
  if (disabled) return false
  return employeeMatchesPeopleDepartmentFilter(employee?.department, activeFilter)
}

/**
 * People department chip matching via catalog key/label/alias resolution.
 * Unknown / empty employee departments appear under All only.
 */
export function employeeMatchesPeopleDepartmentFilter(department, activeFilter) {
  if (activeFilter === 'All') return true
  if (venueDepartmentsMatch(department, activeFilter)) return true

  const filterDepartment = findDepartment(activeFilter)
  if (!filterDepartment) {
    return `${department ?? ''}`.trim() === `${activeFilter ?? ''}`.trim()
  }

  const employeeDepartment = findDepartment(department)
  if (!employeeDepartment) return false

  return employeeDepartment.key === filterDepartment.key
}

/**
 * People roster search — name, position, department, phone, and email.
 * Optional mobile* fields are included when present; null/empty values are ignored.
 */
export function employeeMatchesPeopleSearch(employee, searchTerm) {
  const rawQuery = `${searchTerm ?? ''}`
  if (!rawQuery.trim()) return true

  const query = rawQuery.toLowerCase()

  const positionNames = Array.isArray(employee?.positions)
    ? employee.positions.map((position) => position?.name).join(' ')
    : employee?.position

  const haystack = [
    employee?.name,
    positionNames,
    employee?.department,
    employee?.phone,
    employee?.mobilePhone,
    employee?.mobile_phone,
    employee?.mobile,
    employee?.email,
  ]
    .map((value) => `${value ?? ''}`.trim())
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  return haystack.includes(query)
}

function getInitials(name) {
  const parts = `${name || ''}`.trim().split(/\s+/).filter(Boolean)

  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase()
  }

  if (parts.length === 1 && parts[0].length >= 2) {
    return parts[0].slice(0, 2).toUpperCase()
  }

  return (parts[0]?.[0] ?? 'G').toUpperCase()
}

function getEmployeePositionsLabel(employee) {
  const names = Array.isArray(employee.positions)
    ? employee.positions.map((position) => position.name).filter(Boolean)
    : []

  if (names.length > 0) return names.map((name) => translateKnownLabel(name)).join(' · ')
  if (employee.position) return translateKnownLabel(employee.position)
  return t("No position assigned")
}

function handleEmployeeCardKeyDown(event, employee, onSelectEmployee) {
  if (event.key !== 'Enter' && event.key !== ' ') return

  event.preventDefault()
  onSelectEmployee(employee)
}

export function buildPeopleDepartmentFilters(employeeList = []) {
  const matched = new Set()
  const extras = []
  const extraSeen = new Set()
  const knownFilters = DEPARTMENT_FILTERS.filter((filter) => filter !== 'All')

  const list = employeeList ?? []
  const hasDisabled = list.some((employee) => isEmployeeDisabled(employee))

  ;list.filter((employee) => !isEmployeeDisabled(employee)).forEach((employee) => {
    const raw = `${employee?.department ?? ''}`.trim()
    if (!raw) return

    const known = knownFilters.find((filter) => employeeMatchesPeopleDepartmentFilter(raw, filter))
    if (known) {
      matched.add(known)
      return
    }

    const name = canonicalVenueDepartment(raw)
    const key = name.toLowerCase()
    if (extraSeen.has(key)) return
    extraSeen.add(key)
    extras.push(name)
  })

  return [
    'All',
    ...knownFilters.filter((filter) => matched.has(filter)),
    ...extras.sort((left, right) => left.localeCompare(right)),
    ...(hasDisabled ? [DISABLED_PEOPLE_FILTER] : []),
  ]
}

export function countActivePeople(employeeList = []) {
  return (employeeList ?? []).filter((employee) => !isEmployeeDisabled(employee)).length
}

export function countPeopleDepartmentsWithStaff(employeeList = []) {
  const activeOnly = (employeeList ?? []).filter((employee) => !isEmployeeDisabled(employee))
  return Math.max(0, buildPeopleDepartmentFilters(activeOnly).length - 1)
}

function formatTeamPeopleMetrics(employeeCount, workingCount, departmentCount) {
  return [
    t('{{count}} Employee', { count: employeeCount }),
    t('{{count}} working now', { count: workingCount }),
    t('{{count}} department', { count: departmentCount }),
  ].join(' • ')
}

function formatDrawerFieldValue(value) {
  const raw = `${value ?? ''}`.trim()
  if (!raw) return '—'

  const normalized = raw.toLowerCase()
  if (
    normalized === 'not provided'
    || normalized === 'no notes yet'
    || normalized === 'n/a'
    || normalized === 'tbd'
  ) {
    return '—'
  }

  return raw
}

function getPrimaryPositionRaw(employee) {
  const primary = `${employee?.primaryPosition ?? ''}`.trim()
  if (primary) return primary

  const positions = Array.isArray(employee?.positions)
    ? employee.positions.map((position) => `${position?.name ?? ''}`.trim()).filter(Boolean)
    : []

  if (positions.length > 0) return positions[0]

  const legacyPosition = `${employee?.position ?? ''}`.trim()
  if (!legacyPosition) return ''

  return legacyPosition.split(',')[0].trim()
}

function getPrimaryPositionLabel(employee) {
  return translateKnownLabel(getPrimaryPositionRaw(employee))
}

function getAdditionalPositionsLabel(employee) {
  const additional = Array.isArray(employee?.additionalPositions)
    ? employee.additionalPositions.map((name) => `${name ?? ''}`.trim()).filter(Boolean)
    : []

  if (additional.length > 0) {
    return additional.map((name) => translateKnownLabel(name)).join(' · ')
  }

  const positions = Array.isArray(employee?.positions)
    ? employee.positions.map((position) => `${position?.name ?? ''}`.trim()).filter(Boolean)
    : []

  const primary = getPrimaryPositionRaw(employee).toLowerCase()
  const rest = positions.filter((name) => name.toLowerCase() !== primary)

  if (rest.length > 0) return rest.map((name) => translateKnownLabel(name)).join(' · ')

  const legacyPosition = `${employee?.position ?? ''}`.trim()
  if (!legacyPosition.includes(',')) return ''

  return legacyPosition
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name && name.toLowerCase() !== primary)
    .map((name) => translateKnownLabel(name))
    .join(' · ')
}

function getEmploymentStatusClassName(status) {
  return `status-pill ${`${status ?? ''}`.trim().toLowerCase().replace(/\s+/g, '-')}`
}

function readEmployeeTodayStatus(employee, employeeTodayStatusById = {}) {
  const employeeId = `${employee?.id ?? ''}`.trim()
  if (!employeeId) return null
  return employeeTodayStatusById[employeeId] ?? null
}

function EmployeeProfileDrawerField({ label, children }) {
  return (
    <div className="employee-profile-drawer-field">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function EmployeeLeaveBalanceField({ workspaceId = '', employee }) {
  const [balanceState, setBalanceState] = useState({ status: 'loading', balance: null })
  const employeeId = `${employee?.id ?? ''}`.trim()
  const entitlementDays = employee?.annualLeaveDays

  useEffect(() => {
    let cancelled = false
    if (!`${workspaceId ?? ''}`.trim() || !employeeId) {
      setBalanceState({ status: 'error', balance: null })
      return () => { cancelled = true }
    }
    setBalanceState({ status: 'loading', balance: null })
    fetchEmployeeLeaveHistory(workspaceId, employeeId)
      .then((records) => {
        if (cancelled) return
        setBalanceState({
          status: 'ready',
          balance: computeLeaveBalance({
            entitlementDays,
            leaveRequests: records,
            year: new Date().getFullYear(),
          }),
        })
      })
      .catch(() => {
        if (!cancelled) setBalanceState({ status: 'error', balance: null })
      })
    return () => { cancelled = true }
  }, [workspaceId, employeeId, entitlementDays])

  if (balanceState.status === 'loading') return <span>{t("Loading leave balance…")}</span>
  if (balanceState.status === 'error' || !balanceState.balance) {
    return <span>{t("Leave balance unavailable")}</span>
  }

  const { entitlementDays: entitled, usedDays, remainingDays, pendingDays } = balanceState.balance
  const formatDays = (value) => (value === null || value === undefined ? '—' : `${value}`)
  return (
    <span className="employee-leave-balance">
      <span>{`${t("Days entitled")}: ${formatDays(entitled)}`}</span>
      <span>{`${t("Days used")}: ${usedDays}`}</span>
      <span>{`${t("Days remaining")}: ${formatDays(remainingDays)}`}</span>
      {pendingDays > 0 ? (
        <span className="employee-leave-balance-pending">
          {`${t("Pending approval")}: ${pendingDays}`}
        </span>
      ) : null}
    </span>
  )
}

function EmployeeProfileDrawerSection({ title, children }) {
  return (
    <section className="employee-profile-drawer-section">
      <h4 className="employee-profile-drawer-section-title">{title}</h4>
      <dl className="employee-profile-drawer-fields">
        {children}
      </dl>
    </section>
  )
}

export function TeamPeopleView({
  employees,
  rosterEmployees = [],
  totalEmployeeCount = 0,
  employeeTodayStatusById = {},
  isTodayStatusLoading = false,
  selectedEmployee,
  onSelectEmployee,
  activeFilter,
  onFilterChange,
  onOpenAddEmployee,
  onOpenEditEmployee,
  onRequestDeleteEmployee,
  onToggleEmployeeEnabled,
  togglingEmployeeId = '',
  isLoading,
  noticeMessage,
  isSaving,
  workspaceId = '',
  canManageInvites = false,
  canAssignManagerInviteRole = false,
  canViewSalary = false,
  actorRole = '',
  actorMemberId = '',
  actorUserId = '',
  autoOpenInvite = false,
  onAutoOpenInviteConsumed,
  searchTerm = '',
  onSearchTermChange,
  searchPlaceholder = 'Search employee',
  showLeaveInbox = false,
  onRetryLoad,
}) {
  const [confirmDisableId, setConfirmDisableId] = useState(null)
  const hasActiveFilter = activeFilter !== 'All'
  const directoryLoadFailed = isLoadFailureMessage(noticeMessage)
  const isRosterEmpty = !isLoading && !directoryLoadFailed && totalEmployeeCount === 0
  const isFilteredEmpty = !isLoading && totalEmployeeCount > 0 && employees.length === 0
  const metricsSource = rosterEmployees.length > 0 ? rosterEmployees : employees
  // 0036: the headline count is active people only (disabled stay listed under "Disabled").
  const employeeCount = rosterEmployees.length > 0 ? countActivePeople(rosterEmployees) : totalEmployeeCount
  const workingCount = countEmployeesWorkingNow(metricsSource, employeeTodayStatusById)
  const departmentFilters = buildPeopleDepartmentFilters(metricsSource)
  const departmentCount = countPeopleDepartmentsWithStaff(metricsSource)
  const metricsLine = formatTeamPeopleMetrics(employeeCount, workingCount, departmentCount)
  const showSearch = typeof onSearchTermChange === 'function'
  useEscapeToClose(() => onSelectEmployee?.(null), { enabled: Boolean(selectedEmployee) })
  const selectedEmployeeTodayStatus = selectedEmployee
    ? readEmployeeTodayStatus(selectedEmployee, employeeTodayStatusById)
    : null
  const isSelectedEmployeeOnLeave = isResolvedEmployeeOnLeaveToday(selectedEmployeeTodayStatus)
  const selectedDrawerIdentity = buildEmployeeTodayStatusDrawerIdentity(
    selectedEmployeeTodayStatus,
    { isLoading: isTodayStatusLoading },
  )
  const selectedTodayShiftSummary = isTodayStatusLoading && !isSelectedEmployeeOnLeave
    ? t("Loading today status…")
    : formatEmployeeTodayShiftSummary(selectedEmployeeTodayStatus)

  return (
    <section className="team-people-page" aria-label={t("Team people")}>
      <div className="team-people-header">
        <div className="team-people-header-copy">
          <p className="eyebrow">{t("People")}</p>
          <h3>{t("Your team")}</h3>
          <p className="team-people-metrics">
            {directoryLoadFailed
              ? t("Team size unavailable")
              : (isLoading && employeeCount === 0 ? '' : metricsLine)}
          </p>
        </div>
        <div className="team-people-header-actions">
          <button type="button" className="primary-btn team-people-add-btn" data-help="setup.invite" onClick={onOpenAddEmployee} disabled={isSaving}>
            {isSaving ? t("Saving…") : t("+ Add Employee")}
          </button>
        </div>
      </div>

      {showLeaveInbox ? (
        <ManagerLeaveInbox workspaceId={workspaceId} employees={rosterEmployees} />
      ) : null}

      <div className="team-people-controls">
        {showSearch ? (
          <label className="team-people-search search-bar" aria-label={t("Search employees")}>
            <span className="team-people-search-icon" aria-hidden="true">⌕</span>
            <input
              type="search"
              className="team-people-search-input"
              placeholder={searchPlaceholder}
              value={searchTerm}
              onChange={(event) => onSearchTermChange(event.target.value)}
            />
          </label>
        ) : null}

        <div className="staff-toolbar team-people-toolbar">
          <div className="filter-group team-people-filter-group">
            {departmentFilters.map((filter) => (
              <button
                key={filter}
                type="button"
                className={`filter-chip team-people-filter-chip ${activeFilter === filter ? 'active' : ''}`}
                onClick={() => onFilterChange(filter)}
              >
                {filter === DISABLED_PEOPLE_FILTER ? t("Disabled") : translatePlaceLabel(filter)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {directoryLoadFailed ? (
        <LoadFailureBanner message={formatUserFacingLoadError(t("the team"))} subject={t("the team")} onRetry={onRetryLoad} />
      ) : noticeMessage ? <div className="staff-status-banner">{noticeMessage}</div> : null}
      {isLoading ? <div className="staff-status-banner">{t("Loading staff roster…")}</div> : null}

      {isRosterEmpty ? (
        <div className="team-people-empty team-people-empty-roster">
          <p>{t("No employees yet.")}</p>
          <p className="team-people-empty-hint">{t("Add your first team member, then assign a department and position.")}</p>
          <button
            type="button"
            className="primary-btn team-people-add-btn team-people-empty-add-btn"
            onClick={onOpenAddEmployee}
            disabled={isSaving || !onOpenAddEmployee}
          >
            {isSaving ? t("Saving…") : t("+ Add Employee")}
          </button>
        </div>
      ) : isFilteredEmpty ? (
        <p className="team-people-empty">
          {hasActiveFilter
            ? t("No team members in this department. Try another filter or add someone new.")
            : t("No team members match your search.")}
        </p>
      ) : (
        <div className="team-people-grid">
          {employees.map((employee) => {
            const todayStatus = readEmployeeTodayStatus(employee, employeeTodayStatusById)
            const cardPresentation = buildEmployeeTodayStatusCardPresentation(
              todayStatus,
              { isLoading: isTodayStatusLoading },
            )

            return (
              <article
                key={employee.id}
                className="team-people-card"
                role="button"
                tabIndex={0}
                aria-label={`View ${employee.name}, ${cardPresentation.pillLabel}`}
                onClick={() => onSelectEmployee(employee)}
                onKeyDown={(event) => handleEmployeeCardKeyDown(event, employee, onSelectEmployee)}
              >
                <div className="team-people-card-top">
                  <div className="employee-photo">
                    <PersonAvatar employeeId={employee.id} name={employee.name} fallback={getInitials(employee.name)} />
                  </div>
                  <div className="team-people-card-identity">
                    <h4 className="team-people-card-name">
                      {employee.name}
                      {isEmployeeDisabled(employee) ? (
                        <span className="status-pill disabled team-people-disabled-badge">{t("Disabled")}</span>
                      ) : null}
                    </h4>
                    <p className="team-people-card-role">{getEmployeePositionsLabel(employee)}</p>
                    <p className="team-people-card-department">{translatePlaceLabel(employee.department)}</p>
                  </div>
                </div>

                <dl className="team-people-card-meta">
                  <div className="team-people-card-meta-row team-people-card-meta-row--today">
                    <dt>{t("Today")}</dt>
                    <dd className="team-people-card-today">
                      <span className={getEmployeeTodayStatusPillClass(cardPresentation.toneKey)}>
                        {cardPresentation.pillLabel}
                      </span>
                      {cardPresentation.secondaryLabel ? (
                        <span className="team-people-card-today-secondary">{cardPresentation.secondaryLabel}</span>
                      ) : null}
                    </dd>
                  </div>
                </dl>

                <span className="team-people-card-action" aria-hidden="true">
                  {t("Open")}
                </span>
              </article>
            )
          })}
        </div>
      )}

      {selectedEmployee ? (
        <div className="employee-profile-drawer-layer">
        <div className="drawer-backdrop" />
        <aside className="employee-drawer employee-profile-drawer" aria-label={`${selectedEmployee.name} profile`}>
          <div className="employee-profile-drawer-top">
            <p className="eyebrow">{t("Employee profile")}</p>
            <button
              type="button"
              className="icon-btn employee-profile-drawer-close"
              onClick={() => onSelectEmployee(null)}
              aria-label={t("Close employee profile")}
            >
              ✕
            </button>
          </div>

          <header className="employee-profile-drawer-identity">
            <div className="employee-photo large">
              <PersonAvatar employeeId={selectedEmployee.id} name={selectedEmployee.name} fallback={getInitials(selectedEmployee.name)} />
            </div>
            <div className="employee-profile-drawer-identity-copy">
              <h3 className="employee-profile-drawer-name">{selectedEmployee.name}</h3>
              <p className="employee-profile-drawer-role">{formatDrawerFieldValue(getPrimaryPositionLabel(selectedEmployee))}</p>
              <p className="employee-profile-drawer-department">{formatDrawerFieldValue(translatePlaceLabel(selectedEmployee.department))}</p>
              <div className="employee-profile-drawer-identity-meta">
                <span className={getEmployeeTodayStatusPillClass(selectedDrawerIdentity.toneKey)}>
                  {selectedDrawerIdentity.statusLabel}
                </span>
                <span className="employee-profile-drawer-today">
                  {selectedDrawerIdentity.todaySubtitle}
                </span>
              </div>
            </div>
          </header>

          <div className="employee-profile-drawer-body">
            <EmployeeProfileDrawerSection title={t("Profile")}>
              <EmployeeProfileDrawerField label={t("Primary position")}>
                {formatDrawerFieldValue(getPrimaryPositionLabel(selectedEmployee))}
              </EmployeeProfileDrawerField>
              <EmployeeProfileDrawerField label={t("Additional positions")}>
                {formatDrawerFieldValue(getAdditionalPositionsLabel(selectedEmployee))}
              </EmployeeProfileDrawerField>
              <EmployeeProfileDrawerField label={t("Department")}>
                {formatDrawerFieldValue(translatePlaceLabel(selectedEmployee.department))}
              </EmployeeProfileDrawerField>
              <EmployeeProfileDrawerField label={t("Employment Status")}>
                <span className={getEmploymentStatusClassName(selectedEmployee.status)}>
                  {formatDrawerFieldValue(translateKnownLabel(selectedEmployee.status))}
                </span>
              </EmployeeProfileDrawerField>
              <EmployeeProfileDrawerField label={t("Today Status")}>
                {isTodayStatusLoading && !isSelectedEmployeeOnLeave
                  ? t("Loading today status…")
                  : formatDrawerFieldValue(selectedEmployeeTodayStatus?.label)}
              </EmployeeProfileDrawerField>
              <EmployeeProfileDrawerField label={t("Today Shift")}>
                {selectedTodayShiftSummary}
              </EmployeeProfileDrawerField>
            </EmployeeProfileDrawerSection>

            <EmployeeProfileDrawerSection title={t("Employment")}>
              <EmployeeProfileDrawerField label={t("Start date")}>
                {formatDrawerFieldValue(selectedEmployee.hireDate)}
              </EmployeeProfileDrawerField>
              {canViewSalary ? (
                <EmployeeProfileDrawerField label={t("Salary")}>
                  {formatEmployeeSalaryDisplay(selectedEmployee.salary)}
                </EmployeeProfileDrawerField>
              ) : null}
              {canViewSalary ? (
                <EmployeeProfileDrawerField label={t("Annual leave days")}>
                  {formatDrawerFieldValue(
                    selectedEmployee.annualLeaveDays === null
                    || selectedEmployee.annualLeaveDays === undefined
                    || selectedEmployee.annualLeaveDays === ''
                      ? ''
                      : `${selectedEmployee.annualLeaveDays}`,
                  )}
                </EmployeeProfileDrawerField>
              ) : null}
              {canViewSalary ? (
                <EmployeeProfileDrawerField label={t("Leave balance")}>
                  <EmployeeLeaveBalanceField workspaceId={workspaceId} employee={selectedEmployee} />
                </EmployeeProfileDrawerField>
              ) : null}
              <EmployeeProfileDrawerField label={t("Days per month")}>
                {formatDrawerFieldValue(
                  selectedEmployee.daysPerMonth === null
                  || selectedEmployee.daysPerMonth === undefined
                  || selectedEmployee.daysPerMonth === ''
                    ? ''
                    : `${selectedEmployee.daysPerMonth}`,
                )}
              </EmployeeProfileDrawerField>
              <EmployeeProfileDrawerField label={t("Weekly hours")}>
                {formatEmployeeWeeklyHoursDisplay(selectedEmployee.weeklyHours)}
              </EmployeeProfileDrawerField>
              <EmployeeProfileDrawerField label={t("Preferred Shift")}>
                {formatDrawerFieldValue(translateKnownLabel(selectedEmployee.shift))}
              </EmployeeProfileDrawerField>
            </EmployeeProfileDrawerSection>

            <EmployeeProfileDrawerSection title={t("Contact")}>
              <EmployeeProfileDrawerField label={t("Phone")}>
                {formatDrawerFieldValue(formatStoredPhoneForDisplay(selectedEmployee.phone))}
              </EmployeeProfileDrawerField>
              <EmployeeProfileDrawerField label={t("Email")}>
                {formatDrawerFieldValue(selectedEmployee.email)}
              </EmployeeProfileDrawerField>
              <EmployeeProfileDrawerField label={t("Emergency contact")}>
                {formatDrawerFieldValue(selectedEmployee.emergencyContact)}
              </EmployeeProfileDrawerField>
            </EmployeeProfileDrawerSection>

            <section className="employee-profile-drawer-section employee-profile-drawer-notes-section">
              <h4 className="employee-profile-drawer-section-title">{t("Notes")}</h4>
              <p className="employee-profile-drawer-notes">
                {formatDrawerFieldValue(selectedEmployee.notes)}
              </p>
            </section>

            <MemberAccessPanel
              actorRole={actorRole}
              workspaceId={workspaceId}
              employeeId={selectedEmployee?.id}
              actorMemberId={actorMemberId}
              actorUserId={actorUserId}
            />

            <section className="employee-profile-drawer-section employee-profile-drawer-account-section">
              <EmployeeAccountConnectionSection
                employee={selectedEmployee}
                workspaceId={workspaceId}
                canManageInvites={canManageInvites}
                canAssignManagerRole={canAssignManagerInviteRole}
                autoOpenInvite={autoOpenInvite}
                onAutoOpenInviteConsumed={onAutoOpenInviteConsumed}
              />
            </section>
          </div>

          <div className="employee-profile-drawer-actions">
            <button
              type="button"
              className="primary-btn employee-profile-drawer-edit-btn"
              onClick={() => onOpenEditEmployee(selectedEmployee)}
            >
              {t("Edit")}
            </button>
            {typeof onToggleEmployeeEnabled === 'function' ? (
              <button
                type="button"
                className="ghost-btn employee-profile-drawer-disable-btn"
                disabled={togglingEmployeeId === selectedEmployee.id}
                onClick={() => {
                  // Enable is instant; Disable asks once (0030).
                  if (isEmployeeDisabled(selectedEmployee)) {
                    onToggleEmployeeEnabled(selectedEmployee, true)
                    return
                  }
                  setConfirmDisableId(selectedEmployee.id)
                }}
              >
                {togglingEmployeeId === selectedEmployee.id
                  ? t("Saving…")
                  : isEmployeeDisabled(selectedEmployee) ? t("Enable") : t("Disable")}
              </button>
            ) : null}
            <button
              type="button"
              className="ghost-btn employee-profile-drawer-delete-btn"
              onClick={() => onRequestDeleteEmployee(selectedEmployee)}
            >
              {t("Delete")}
            </button>
          </div>
          {confirmDisableId && confirmDisableId === selectedEmployee.id ? (
            <div className="employee-disable-confirm" role="alertdialog" aria-label={t("Confirm disable")} data-testid="employee-disable-confirm">
              <p>
                {t("Disable {{name}}? They can't sign in and their upcoming shifts are hidden. You can enable them again any time.", {
                  name: selectedEmployee.full_name ?? selectedEmployee.name ?? t("this person"),
                })}
              </p>
              <div className="employee-disable-confirm-actions">
                <button type="button" className="ghost-btn" onClick={() => setConfirmDisableId(null)}>
                  {t("Cancel")}
                </button>
                <button
                  type="button"
                  className="primary-btn employee-disable-confirm-btn"
                  onClick={() => {
                    setConfirmDisableId(null)
                    onToggleEmployeeEnabled(selectedEmployee, false)
                  }}
                >
                  {t("Disable")}
                </button>
              </div>
            </div>
          ) : null}
        </aside>
        </div>
      ) : null}
    </section>
  )
}
