-- ONE new stock next: counting, empty setup, manager department settings,
-- order-sent confirmation, discrepancy close by count.
-- Additive/idempotent. Apply after stock_rules_foundation.sql and
-- stock_movements_new.sql (with quick_take/quick_take_undo in origin list).
-- Switch back to old remains the downgrade; nothing is deleted.
begin;

do $guard$ declare v_missing text; begin
 select string_agg(req,', ') into v_missing from unnest(array[
  'public.workspaces','public.workspace_members','public.workspace_departments',
  'public.workspace_storages','public.workspace_storage_departments',
  'public.workspace_member_departments','public.stock_member_receiving_access',
  'public.stock_items','public.stock_item_location_balances',
  'public.stock_item_storage_pars','public.stock_movements','public.stock_orders',
  'public.stock_order_items','public.stock_discrepancies','public.suppliers']) req
 where to_regclass(req) is null;
 if v_missing is not null then raise exception 'stock_next missing %',v_missing; end if;
 if to_regprocedure('public.stock_new_begin_request(uuid,uuid,text,jsonb)') is null
  or to_regprocedure('public.stock_new_finish_request(uuid,jsonb)') is null
  or to_regprocedure('public.stock_new_balance(uuid,uuid,uuid)') is null
  or to_regprocedure('public.stock_new_set_balance(uuid,uuid,uuid,numeric)') is null
  or to_regprocedure('public.stock_new_log(uuid,uuid,uuid,text,numeric,text,uuid,uuid,numeric,numeric,text,uuid,jsonb)') is null
  or to_regprocedure('public.can_access_stock_storage(uuid,uuid,integer)') is null
  or to_regprocedure('public.is_workspace_owner(uuid)') is null then
  raise exception 'stock_next: new stock foundation missing'; end if;
end $guard$;

alter table public.stock_movements drop constraint if exists stock_movements_origin_workflow_chk;
alter table public.stock_movements add constraint stock_movements_origin_workflow_chk check(
 origin_workflow is null or origin_workflow in(
 'manual','order_receive','inventory_count_post','inventory_count_correction',
 'inventory_count_reversal','spreadsheet_import','transfer','migration','repair',
 'quick_take','quick_take_undo',
 'stock_new_transfer','stock_new_order','stock_new_receive','stock_new_breakage',
 'stock_new_count','stock_new_setup','stock_new_order_sent','take_from_supply',
 'bar_refill','daily_close','weekly_count','adjustment','opening_count','delivery','bar_close'));

-- Counting: blank quantity = not counted (skipped, never zero). Counted lines
-- set the balance, log who/when, and close open discrepancies for that exact
-- item+storage only.
create or replace function public.stock_new_count(
 p_request_id uuid,p_workspace_id uuid,p_storage_id uuid,p_lines jsonb,p_note text default '')
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 v_payload jsonb:=jsonb_build_object('storage',p_storage_id,'lines',p_lines,'note',coalesce(p_note,''));
 v_existing jsonb; v_line record; v_balance public.stock_item_location_balances%rowtype;
 v_counted integer:=0; v_skipped integer:=0; v_closed integer:=0; v_n integer;
begin
 v_existing:=public.stock_new_begin_request(p_request_id,p_workspace_id,'count',v_payload);
 if v_existing is not null then return v_existing||jsonb_build_object('replayed',true); end if;
 if not public.can_access_stock_storage(p_workspace_id,p_storage_id,1) then
  raise exception 'stock_new_forbidden' using errcode='42501'; end if;
 if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0
  or exists(select 1 from jsonb_to_recordset(p_lines) x(stock_item_id uuid,quantity numeric)
   where stock_item_id is null or (quantity is not null and (quantity<0 or quantity<>round(quantity,3)))) then
  raise exception 'stock_new_count_invalid'; end if;
 for v_line in select * from jsonb_to_recordset(p_lines) x(stock_item_id uuid,quantity numeric) loop
  if v_line.quantity is null then v_skipped:=v_skipped+1; continue; end if;
  perform 1 from public.stock_items where id=v_line.stock_item_id and workspace_id=p_workspace_id and active for update;
  if not found then raise exception 'stock_new_item_not_found'; end if;
  v_balance:=public.stock_new_balance(p_workspace_id,v_line.stock_item_id,p_storage_id);
  perform public.stock_new_set_balance(p_workspace_id,v_line.stock_item_id,p_storage_id,v_line.quantity);
  perform public.stock_new_log(p_request_id,p_workspace_id,v_line.stock_item_id,'stock_count',
   v_line.quantity-v_balance.quantity,coalesce(nullif(btrim(p_note),''),'Count'),
   null,p_storage_id,v_balance.quantity,v_line.quantity,'stock_new_count',p_request_id,
   jsonb_build_object('counted',v_line.quantity));
  update public.stock_discrepancies set status='resolved',resolved_by=auth.uid(),resolved_at=now(),
   resolution_note='Closed by count: '||v_line.quantity
   where workspace_id=p_workspace_id and stock_item_id=v_line.stock_item_id
    and workspace_storage_id=p_storage_id and status='open';
  get diagnostics v_n=row_count; v_closed:=v_closed+v_n;
  v_counted:=v_counted+1;
 end loop;
 if v_counted=0 then raise exception 'stock_new_count_empty'; end if;
 return public.stock_new_finish_request(p_request_id,jsonb_build_object(
  'request_id',p_request_id,'counted',v_counted,'skipped',v_skipped,'discrepancies_closed',v_closed));
end $$;

-- Owner-only setup/settings guard.
create or replace function public.stock_new_require_owner(p_workspace_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null then raise exception 'stock_new_unauthenticated' using errcode='42501'; end if;
 if not public.is_workspace_owner(p_workspace_id) then
  raise exception 'stock_new_owner_only' using errcode='42501'; end if;
end $$;
revoke all on function public.stock_new_require_owner(uuid) from public,anon,authenticated;

create or replace function public.stock_new_create_department(
 p_workspace_id uuid,p_name text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_id uuid; v_name text:=btrim(coalesce(p_name,''));
begin
 perform public.stock_new_require_owner(p_workspace_id);
 if v_name='' or length(v_name)>80 then raise exception 'stock_new_department_invalid'; end if;
 insert into public.workspace_departments(workspace_id,name,active,sort_order)
 values(p_workspace_id,v_name,true,coalesce((select max(sort_order)+1 from public.workspace_departments where workspace_id=p_workspace_id),0))
 on conflict do nothing returning id into v_id;
 if v_id is null then
  select id into v_id from public.workspace_departments
   where workspace_id=p_workspace_id and lower(btrim(name))=lower(v_name) limit 1;
  update public.workspace_departments set active=true where id=v_id;
 end if;
 return jsonb_build_object('id',v_id,'name',v_name);
end $$;

create or replace function public.stock_new_create_storage(
 p_workspace_id uuid,p_name text,p_position text,p_department_ids jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_id uuid; v_name text:=btrim(coalesce(p_name,'')); v_dept uuid;
begin
 perform public.stock_new_require_owner(p_workspace_id);
 if v_name='' or length(v_name)>80 or p_position not in('service','back') then
  raise exception 'stock_new_storage_invalid'; end if;
 insert into public.workspace_storages(workspace_id,name,location_key,department_id,active,sort_order,is_supply,stock_position)
 values(p_workspace_id,v_name,v_name,
  (select d.id from jsonb_array_elements_text(coalesce(p_department_ids,'[]'::jsonb)) x(id)
     join public.workspace_departments d on d.id=x.id::uuid and d.workspace_id=p_workspace_id limit 1),
  true,coalesce((select max(sort_order)+1 from public.workspace_storages where workspace_id=p_workspace_id),0),
  p_position='back',p_position)
 returning id into v_id;
 for v_dept in select (jsonb_array_elements_text(coalesce(p_department_ids,'[]'::jsonb)))::uuid loop
  insert into public.workspace_storage_departments(workspace_id,workspace_storage_id,department_id,created_by)
  select p_workspace_id,v_id,v_dept,auth.uid()
  where exists(select 1 from public.workspace_departments d where d.id=v_dept and d.workspace_id=p_workspace_id)
  on conflict do nothing;
 end loop;
 return jsonb_build_object('id',v_id,'name',v_name,'position',p_position);
end $$;

create or replace function public.stock_new_create_supplier(
 p_workspace_id uuid,p_company_name text,p_email text default '',p_phone text default '',
 p_contact_person text default '')
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_id uuid; v_name text:=btrim(coalesce(p_company_name,''));
begin
 perform public.stock_new_require_owner(p_workspace_id);
 if v_name='' then raise exception 'stock_new_supplier_invalid'; end if;
 select id into v_id from public.suppliers
  where workspace_id=p_workspace_id and lower(btrim(company_name))=lower(v_name) limit 1;
 if v_id is null then
  insert into public.suppliers(workspace_id,company_name,email,phone,contact_person,active)
  values(p_workspace_id,v_name,btrim(coalesce(p_email,'')),btrim(coalesce(p_phone,'')),
   btrim(coalesce(p_contact_person,'')),true) returning id into v_id;
 end if;
 return jsonb_build_object('id',v_id,'company_name',v_name);
end $$;

-- Product inside a storage. Supplier may be created inline in the same call.
create or replace function public.stock_new_create_product(
 p_request_id uuid,p_workspace_id uuid,p_storage_id uuid,p_name text,p_unit text default '',
 p_supplier_id uuid default null,p_new_supplier jsonb default null,
 p_target numeric default null,p_opening_quantity numeric default null,
 p_cost_price numeric default null,p_expiry_alert_days integer default null,
 p_packaging_note text default '')
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 v_payload jsonb:=jsonb_build_object('storage',p_storage_id,'name',p_name,'unit',p_unit,
  'supplier_id',p_supplier_id,'new_supplier',p_new_supplier,'target',p_target,
  'opening',p_opening_quantity,'cost',p_cost_price,'expiry_alert_days',p_expiry_alert_days,
  'packaging_note',p_packaging_note);
 v_existing jsonb; v_name text:=btrim(coalesce(p_name,'')); v_supplier_id uuid:=p_supplier_id;
 v_supplier_name text:=''; v_item uuid; v_storage public.workspace_storages%rowtype;
begin
 perform public.stock_new_require_owner(p_workspace_id);
 v_existing:=public.stock_new_begin_request(p_request_id,p_workspace_id,'setup_product',v_payload);
 if v_existing is not null then return v_existing||jsonb_build_object('replayed',true); end if;
 if v_name='' or (p_target is not null and p_target<0)
  or (p_opening_quantity is not null and p_opening_quantity<0) then
  raise exception 'stock_new_product_invalid'; end if;
 select * into v_storage from public.workspace_storages
  where id=p_storage_id and workspace_id=p_workspace_id and active;
 if not found then raise exception 'stock_new_storage_unavailable'; end if;
 if v_supplier_id is null and p_new_supplier is not null
    and btrim(coalesce(p_new_supplier->>'company_name',''))<>'' then
  v_supplier_id:=(public.stock_new_create_supplier(p_workspace_id,
   p_new_supplier->>'company_name',coalesce(p_new_supplier->>'email',''),
   coalesce(p_new_supplier->>'phone',''),coalesce(p_new_supplier->>'contact_person',''))->>'id')::uuid;
 end if;
 if v_supplier_id is not null then
  select company_name into v_supplier_name from public.suppliers
   where id=v_supplier_id and workspace_id=p_workspace_id;
  if v_supplier_name is null then raise exception 'stock_new_supplier_not_found'; end if;
 end if;
 insert into public.stock_items(workspace_id,name,category,item_type,supplier,supplier_id,unit,
  packaging_note,current_quantity,minimum_quantity,target_quantity,cost_price,storage_location,
  active,expiry_alert_days)
 values(p_workspace_id,v_name,'Other','Other',coalesce(v_supplier_name,''),v_supplier_id,
  btrim(coalesce(p_unit,'')),nullif(btrim(coalesce(p_packaging_note,'')),''),
  coalesce(p_opening_quantity,0),0,p_target,coalesce(p_cost_price,0),v_storage.name,true,
  p_expiry_alert_days)
 returning id into v_item;
 if p_target is not null then
  insert into public.stock_item_storage_pars(workspace_id,stock_item_id,workspace_storage_id,par_quantity,target_kind,updated_by)
  values(p_workspace_id,v_item,p_storage_id,p_target,
   case when v_storage.stock_position='back' or v_storage.is_supply then 'order' else 'fill' end,auth.uid())
  on conflict(workspace_id,stock_item_id,workspace_storage_id)
  do update set par_quantity=excluded.par_quantity,target_kind=excluded.target_kind,updated_by=auth.uid(),updated_at=now();
 end if;
 if p_opening_quantity is not null then
  perform public.stock_new_balance(p_workspace_id,v_item,p_storage_id);
  perform public.stock_new_set_balance(p_workspace_id,v_item,p_storage_id,p_opening_quantity);
  perform public.stock_new_log(p_request_id,p_workspace_id,v_item,'adjustment',p_opening_quantity,
   'Opening quantity',null,p_storage_id,0,p_opening_quantity,'stock_new_setup',p_request_id,'{}'::jsonb);
 end if;
 return public.stock_new_finish_request(p_request_id,jsonb_build_object(
  'request_id',p_request_id,'item_id',v_item,'supplier_id',v_supplier_id));
end $$;

-- Manager department access + receiving right + shared storage departments.
create or replace function public.stock_new_set_member_department(
 p_workspace_id uuid,p_member_id uuid,p_department_id uuid,p_access_level integer)
returns jsonb language plpgsql security definer set search_path=public as $$
begin
 perform public.stock_new_require_owner(p_workspace_id);
 if not exists(select 1 from public.workspace_members where id=p_member_id and workspace_id=p_workspace_id)
  or not exists(select 1 from public.workspace_departments where id=p_department_id and workspace_id=p_workspace_id) then
  raise exception 'stock_new_member_department_not_found'; end if;
 if coalesce(p_access_level,0)<=0 then
  delete from public.workspace_member_departments
   where workspace_member_id=p_member_id and department_id=p_department_id;
 else
  insert into public.workspace_member_departments(workspace_id,workspace_member_id,department_id,access_level,granted_by)
  values(p_workspace_id,p_member_id,p_department_id,least(2,p_access_level),auth.uid())
  on conflict(workspace_member_id,department_id)
  do update set access_level=excluded.access_level,granted_by=auth.uid(),updated_at=now();
 end if;
 return jsonb_build_object('member_id',p_member_id,'department_id',p_department_id,'access_level',greatest(0,least(2,coalesce(p_access_level,0))));
end $$;

create or replace function public.stock_new_set_receiving_access(
 p_workspace_id uuid,p_member_id uuid,p_active boolean)
returns jsonb language plpgsql security definer set search_path=public as $$
begin
 perform public.stock_new_require_owner(p_workspace_id);
 if not exists(select 1 from public.workspace_members where id=p_member_id and workspace_id=p_workspace_id) then
  raise exception 'stock_new_member_not_found'; end if;
 insert into public.stock_member_receiving_access(workspace_id,workspace_member_id,active,granted_by)
 values(p_workspace_id,p_member_id,coalesce(p_active,false),auth.uid())
 on conflict(workspace_member_id) do update set active=excluded.active,granted_by=auth.uid(),updated_at=now();
 return jsonb_build_object('member_id',p_member_id,'active',coalesce(p_active,false));
end $$;

create or replace function public.stock_new_set_storage_departments(
 p_workspace_id uuid,p_storage_id uuid,p_department_ids jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_dept uuid;
begin
 perform public.stock_new_require_owner(p_workspace_id);
 if not exists(select 1 from public.workspace_storages where id=p_storage_id and workspace_id=p_workspace_id) then
  raise exception 'stock_new_storage_unavailable'; end if;
 delete from public.workspace_storage_departments where workspace_storage_id=p_storage_id;
 for v_dept in select (jsonb_array_elements_text(coalesce(p_department_ids,'[]'::jsonb)))::uuid loop
  insert into public.workspace_storage_departments(workspace_id,workspace_storage_id,department_id,created_by)
  select p_workspace_id,p_storage_id,v_dept,auth.uid()
  where exists(select 1 from public.workspace_departments d where d.id=v_dept and d.workspace_id=p_workspace_id)
  on conflict do nothing;
 end loop;
 update public.workspace_storages set department_id=(
  select (jsonb_array_elements_text(coalesce(p_department_ids,'[]'::jsonb)))::uuid limit 1)
 where id=p_storage_id;
 return jsonb_build_object('storage_id',p_storage_id);
end $$;

-- Confirm an order was actually sent (Email/WhatsApp/Viber/print/other).
create or replace function public.stock_new_mark_order_sent(
 p_request_id uuid,p_workspace_id uuid,p_order_id uuid,p_channel text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 v_payload jsonb:=jsonb_build_object('order',p_order_id,'channel',p_channel);
 v_existing jsonb; v_order public.stock_orders%rowtype; v_line record;
begin
 v_existing:=public.stock_new_begin_request(p_request_id,p_workspace_id,'order_sent',v_payload);
 if v_existing is not null then return v_existing||jsonb_build_object('replayed',true); end if;
 if p_channel not in('email','whatsapp','viber','print','other') then
  raise exception 'stock_new_channel_invalid'; end if;
 select * into v_order from public.stock_orders
  where id=p_order_id and workspace_id=p_workspace_id for update;
 if not found then raise exception 'stock_new_order_unavailable'; end if;
 if v_order.destination_storage_id is null
  or not public.can_access_stock_storage(p_workspace_id,v_order.destination_storage_id,2) then
  raise exception 'stock_new_forbidden' using errcode='42501'; end if;
 if v_order.status='draft' then
  update public.stock_orders set status='sent',sent_at=now(),sent_by=auth.uid(),updated_at=now()
   where id=p_order_id;
  for v_line in select stock_item_id,quantity from public.stock_order_items where order_id=p_order_id loop
   if v_line.stock_item_id is not null then
    perform public.stock_new_log(p_request_id,p_workspace_id,v_line.stock_item_id,'adjustment',0,
     'Order sent by '||p_channel,null,v_order.destination_storage_id,null,null,
     'stock_new_order_sent',p_order_id,jsonb_build_object('channel',p_channel,'quantity',v_line.quantity));
   end if;
  end loop;
 elsif v_order.status<>'sent' then
  raise exception 'stock_new_order_unavailable';
 end if;
 return public.stock_new_finish_request(p_request_id,jsonb_build_object(
  'request_id',p_request_id,'order_id',p_order_id,'status','sent','channel',p_channel));
end $$;

-- Corrected proposal: same low logic as the alert. Incoming is shown, not
-- hidden; missing = target - recorded - incoming. Back pars count as order
-- targets regardless of legacy target_kind.
create or replace function public.stock_new_order_proposal(
 p_workspace_id uuid,p_storage_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare v_result jsonb;
begin
 if not public.can_access_stock_storage(p_workspace_id,p_storage_id,1) then
  raise exception 'stock_new_forbidden' using errcode='42501'; end if;
 select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.name),'[]'::jsonb) into v_result from (
  select si.id as stock_item_id,si.name,si.unit,si.supplier,
   coalesce(b.quantity,0) as recorded,p.par_quantity as target,
   coalesce(inc.incoming,0) as incoming,
   greatest(0,p.par_quantity-coalesce(b.quantity,0)-coalesce(inc.incoming,0)) as missing,
   greatest(0,p.par_quantity-coalesce(b.quantity,0)-coalesce(inc.incoming,0)) as proposed_quantity
  from public.stock_item_storage_pars p
  join public.stock_items si on si.id=p.stock_item_id and si.workspace_id=p.workspace_id and si.active
  join public.workspace_storages ws on ws.id=p.workspace_storage_id
  left join public.stock_item_location_balances b on b.workspace_id=p.workspace_id
   and b.stock_item_id=p.stock_item_id and b.workspace_storage_id=p.workspace_storage_id
  left join lateral (
   select sum(greatest(0,oi.quantity-oi.received_quantity)) incoming
   from public.stock_orders o join public.stock_order_items oi on oi.order_id=o.id
   where o.workspace_id=p_workspace_id and o.destination_storage_id=p_storage_id
    and o.status='sent' and oi.stock_item_id=p.stock_item_id) inc on true
  where p.workspace_id=p_workspace_id and p.workspace_storage_id=p_storage_id
   and (ws.stock_position='back' or ws.is_supply or coalesce(p.target_kind,'order')='order')
   and p.par_quantity>coalesce(b.quantity,0)
 ) x;
 return v_result;
end $$;
revoke all on function public.stock_new_order_proposal(uuid,uuid) from public,anon;
grant execute on function public.stock_new_order_proposal(uuid,uuid) to authenticated;

revoke all on function public.stock_new_count(uuid,uuid,uuid,jsonb,text) from public,anon;
revoke all on function public.stock_new_create_department(uuid,text) from public,anon;
revoke all on function public.stock_new_create_storage(uuid,text,text,jsonb) from public,anon;
revoke all on function public.stock_new_create_supplier(uuid,text,text,text,text) from public,anon;
revoke all on function public.stock_new_create_product(uuid,uuid,uuid,text,text,uuid,jsonb,numeric,numeric,numeric,integer,text) from public,anon;
revoke all on function public.stock_new_set_member_department(uuid,uuid,uuid,integer) from public,anon;
revoke all on function public.stock_new_set_receiving_access(uuid,uuid,boolean) from public,anon;
revoke all on function public.stock_new_set_storage_departments(uuid,uuid,jsonb) from public,anon;
revoke all on function public.stock_new_mark_order_sent(uuid,uuid,uuid,text) from public,anon;
grant execute on function public.stock_new_count(uuid,uuid,uuid,jsonb,text) to authenticated;
grant execute on function public.stock_new_create_department(uuid,text) to authenticated;
grant execute on function public.stock_new_create_storage(uuid,text,text,jsonb) to authenticated;
grant execute on function public.stock_new_create_supplier(uuid,text,text,text,text) to authenticated;
grant execute on function public.stock_new_create_product(uuid,uuid,uuid,text,text,uuid,jsonb,numeric,numeric,numeric,integer,text) to authenticated;
grant execute on function public.stock_new_set_member_department(uuid,uuid,uuid,integer) to authenticated;
grant execute on function public.stock_new_set_receiving_access(uuid,uuid,boolean) to authenticated;
grant execute on function public.stock_new_set_storage_departments(uuid,uuid,jsonb) to authenticated;
grant execute on function public.stock_new_mark_order_sent(uuid,uuid,uuid,text) to authenticated;
notify pgrst,'reload schema';
create or replace function public.stock_new_begin_request(p_request_id uuid,p_workspace_id uuid,p_kind text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_existing public.stock_movement_requests%rowtype;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode='42501'; end if;
  insert into public.stock_movement_requests(request_id,workspace_id,kind,payload,created_by)
  values(p_request_id,p_workspace_id,p_kind,p_payload,auth.uid())
  on conflict(request_id) do nothing;
  select * into v_existing from public.stock_movement_requests where request_id=p_request_id for update;
  if v_existing.workspace_id<>p_workspace_id or v_existing.kind<>p_kind or v_existing.payload<>p_payload then
    raise exception 'request id reused with different details' using errcode='22023';
  end if;
  if v_existing.result is not null and v_existing.created_by is distinct from auth.uid()
     and not public.is_workspace_owner(p_workspace_id) then
    raise exception 'request belongs to another user' using errcode='42501';
  end if;
  return v_existing.result;
end $$;
revoke all on function public.stock_new_begin_request(uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.stock_new_begin_request(uuid,uuid,text,jsonb) to authenticated;
commit;
