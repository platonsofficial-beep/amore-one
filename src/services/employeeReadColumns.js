// Sensitive fields are fetched separately through the authorization-checked RPC.
// Keep this explicit: wildcard selects also expose future private columns.
export const EMPLOYEE_PUBLIC_COLUMNS = [
  'id', 'workspace_id', 'full_name', 'position', 'primary_position',
  'additional_positions', 'phone', 'email', 'hire_date', 'weekly_hours', 'days_per_month',
  'shift', 'status', 'active', 'department', 'identity_color', 'created_at', 'updated_at',
].join(', ')

// days_per_month was added after the column-level SELECT grants in
// member_employee_access_hardening.sql, so a database that has the column
// but not yet `grant select (days_per_month)` rejects every roster read
// with 42501 permission denied. Retry once without it so Team/Schedule
// still load until the grant in employee_days_per_month.sql is applied.
export const EMPLOYEE_LEGACY_PUBLIC_COLUMNS = EMPLOYEE_PUBLIC_COLUMNS
  .split(', ')
  .filter((column) => column !== 'days_per_month')
  .join(', ')

export function isDaysPerMonthUnavailableError(error) {
  if (!error) return false
  const message = `${error.message ?? ''} ${error.details ?? ''}`.toLowerCase()
  if (message.includes('days_per_month')) return true
  // Postgres column-privilege denial names only the table, not the column.
  return `${error.code ?? ''}` === '42501' || message.includes('permission denied')
}
