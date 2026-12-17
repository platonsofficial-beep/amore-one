-- Close internal guard functions to API callers.
--
-- These three functions are only ever invoked by database triggers
-- (guard_guest_blacklist, enforce_workspace_subscription_write) or from
-- inside another guard (assert_employee_plan_cap). Trigger execution
-- does not need an EXECUTE grant, so revoking it changes nothing for
-- the app and removes the functions from the public/anon API surface
-- flagged by the Supabase security advisor.
--
-- Safe to rerun. Apply in the Supabase SQL editor on the live project.

revoke all on function public.guard_guest_blacklist() from public, anon, authenticated;
revoke all on function public.assert_employee_plan_cap(uuid, uuid) from public, anon, authenticated;
revoke all on function public.enforce_workspace_subscription_write() from public, anon, authenticated;
