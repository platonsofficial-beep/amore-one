-- Read-only verification for stock_rules_foundation.sql. Run after applying.
select table_name from information_schema.tables
where table_schema='public' and table_name in (
 'workspace_storage_departments','workspace_member_departments',
 'stock_member_receiving_access','stock_discrepancies','stock_expiry_batches')
order by table_name;
select column_name from information_schema.columns
where table_schema='public' and (
 (table_name='workspace_storages' and column_name='stock_position') or
 (table_name='stock_item_storage_pars' and column_name='target_kind') or
 (table_name='stock_items' and column_name='expiry_alert_days') or
 (table_name='stock_orders' and column_name='destination_storage_id') or
 (table_name='stock_order_invoice_lines' and column_name in
   ('stock_item_id','order_item_id','received_quantity','expiry_date')))
order by table_name, column_name;
select proname from pg_proc where pronamespace='public'::regnamespace and proname in (
 'stock_ui_is_new','is_workspace_owner','can_access_stock_department',
 'can_access_stock_storage','can_receive_stock','can_view_stock_prices')
order by proname;
select tablename, policyname, permissive from pg_policies
where schemaname='public' and policyname like 'stock_new%'
order by tablename, policyname;
select stock_ui_version, count(*) from public.workspaces group by 1;
