-- ONE new stock movements. NOT APPLIED. Platon approval required separately.
-- Additive/idempotent. Old stock remains usable; switch back to old is downgrade.
begin;

do $guard$ declare v_missing text; begin
 select string_agg(req,', ') into v_missing from unnest(array[
  'public.workspaces','public.workspace_storages','public.stock_items',
  'public.stock_item_location_balances','public.stock_item_storage_pars',
  'public.stock_movements','public.stock_orders','public.stock_order_items',
  'public.stock_order_invoices','public.stock_order_invoice_files',
  'public.stock_order_invoice_lines','public.stock_discrepancies',
  'public.stock_expiry_batches']) req where to_regclass(req) is null;
 if v_missing is not null then raise exception 'stock_movements_new missing %',v_missing; end if;
 if to_regprocedure('public.can_access_stock_storage(uuid,uuid,integer)') is null
  or to_regprocedure('public.can_receive_stock(uuid,uuid)') is null
  or to_regprocedure('public.stock_ui_is_new(uuid)') is null then
  raise exception 'stock_movements_new: rules foundation missing'; end if;
end $guard$;

create table if not exists public.stock_movement_requests(
 request_id uuid primary key,
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 kind text not null,
 payload jsonb not null,
 result jsonb,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now());
alter table public.stock_movement_requests enable row level security;
revoke all on public.stock_movement_requests from public,anon,authenticated;

alter table public.stock_movements
 add column if not exists request_id uuid,
 add column if not exists quantity_before numeric(12,3),
 add column if not exists quantity_after numeric(12,3),
 add column if not exists details jsonb not null default '{}'::jsonb;
create index if not exists stock_movements_request_idx on public.stock_movements(request_id);

-- Allow new origin workflows without dropping existing values.
alter table public.stock_movements drop constraint if exists stock_movements_origin_workflow_chk;
alter table public.stock_movements add constraint stock_movements_origin_workflow_chk check(
 origin_workflow is null or origin_workflow in(
 'manual','order_receive','inventory_count_post','inventory_count_correction',
 'inventory_count_reversal','spreadsheet_import','transfer','migration','repair',
 'stock_new_transfer','stock_new_order','stock_new_receive','stock_new_breakage'));

create or replace function public.stock_new_begin_request(
 p_request_id uuid,p_workspace_id uuid,p_kind text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_row public.stock_movement_requests%rowtype;
begin
 if auth.uid() is null then raise exception 'stock_new_unauthenticated' using errcode='42501'; end if;
 if p_request_id is null then raise exception 'stock_new_request_required'; end if;
 insert into public.stock_movement_requests(request_id,workspace_id,kind,payload,created_by)
 values(p_request_id,p_workspace_id,p_kind,p_payload,auth.uid())
 on conflict(request_id) do nothing;
 select * into v_row from public.stock_movement_requests where request_id=p_request_id for update;
 if v_row.workspace_id<>p_workspace_id or v_row.kind<>p_kind or v_row.payload<>p_payload then
  raise exception 'stock_new_request_conflict'; end if;
 return v_row.result;
end $$;

create or replace function public.stock_new_finish_request(p_request_id uuid,p_result jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
begin
 update public.stock_movement_requests set result=p_result where request_id=p_request_id;
 return p_result;
end $$;

create or replace function public.stock_new_balance(
 p_workspace_id uuid,p_item_id uuid,p_storage_id uuid)
returns public.stock_item_location_balances language plpgsql security definer set search_path=public as $$
declare v_storage public.workspace_storages%rowtype; v_balance public.stock_item_location_balances%rowtype;
begin
 select * into v_storage from public.workspace_storages
  where id=p_storage_id and workspace_id=p_workspace_id for update;
 if not found or not v_storage.active then raise exception 'stock_new_storage_unavailable'; end if;
 insert into public.stock_item_location_balances(
  workspace_id,stock_item_id,workspace_storage_id,location_key,quantity,quantity_version,updated_by)
 values(p_workspace_id,p_item_id,p_storage_id,
  coalesce(nullif(btrim(v_storage.location_key),''),v_storage.name),0,1,auth.uid())
 on conflict(workspace_id,stock_item_id,workspace_storage_id) do nothing;
 select * into v_balance from public.stock_item_location_balances
  where workspace_id=p_workspace_id and stock_item_id=p_item_id
   and workspace_storage_id=p_storage_id for update;
 return v_balance;
end $$;

create or replace function public.stock_new_set_balance(
 p_workspace_id uuid,p_item_id uuid,p_storage_id uuid,p_quantity numeric)
returns numeric language plpgsql security definer set search_path=public as $$
declare v_qty numeric(12,3):=greatest(0,round(p_quantity,3));
begin
 update public.stock_item_location_balances
  set quantity=v_qty,quantity_version=quantity_version+1,updated_by=auth.uid(),updated_at=now()
  where workspace_id=p_workspace_id and stock_item_id=p_item_id and workspace_storage_id=p_storage_id;
 update public.stock_items set current_quantity=coalesce((
   select sum(quantity) from public.stock_item_location_balances
   where workspace_id=p_workspace_id and stock_item_id=p_item_id),0),updated_at=now()
  where id=p_item_id and workspace_id=p_workspace_id;
 return v_qty;
end $$;

create or replace function public.stock_new_log(
 p_request_id uuid,p_workspace_id uuid,p_item_id uuid,p_type text,p_quantity numeric,
 p_note text,p_source uuid,p_destination uuid,p_before numeric,p_after numeric,
 p_origin text,p_ref uuid,p_details jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_id uuid; v_source_key text; v_dest_key text;
begin
 select coalesce(nullif(btrim(location_key),''),name) into v_source_key
  from public.workspace_storages where id=p_source;
 select coalesce(nullif(btrim(location_key),''),name) into v_dest_key
  from public.workspace_storages where id=p_destination;
 insert into public.stock_movements(
  workspace_id,item_id,type,quantity,note,created_by,
  source_workspace_storage_id,destination_workspace_storage_id,
  source_location_key,destination_location_key,transfer_group_id,
  origin_workflow,origin_ref_id,request_id,quantity_before,quantity_after,details)
 values(p_workspace_id,p_item_id,p_type,round(p_quantity,3),coalesce(p_note,''),auth.uid(),
  p_source,p_destination,v_source_key,v_dest_key,p_request_id,p_origin,p_ref,
  p_request_id,p_before,p_after,coalesce(p_details,'{}'::jsonb))
 returning id into v_id;
 return v_id;
end $$;

revoke all on function public.stock_new_begin_request(uuid,uuid,text,jsonb) from public,anon,authenticated;
revoke all on function public.stock_new_finish_request(uuid,jsonb) from public,anon,authenticated;
revoke all on function public.stock_new_balance(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.stock_new_set_balance(uuid,uuid,uuid,numeric) from public,anon,authenticated;
revoke all on function public.stock_new_log(uuid,uuid,uuid,text,numeric,text,uuid,uuid,numeric,numeric,text,uuid,jsonb) from public,anon,authenticated;

-- Transfer: fill (had=target-taken, after=target), partial, or simply add.
-- Source shortage passes, clamps recorded source to 0, opens red discrepancy.
create or replace function public.stock_new_transfer(
 p_request_id uuid,p_workspace_id uuid,p_stock_item_id uuid,
 p_source_storage_id uuid,p_destination_storage_id uuid,p_quantity numeric,
 p_mode text default 'fill',p_note text default '')
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 v_payload jsonb:=jsonb_build_object('item',p_stock_item_id,'source',p_source_storage_id,
  'destination',p_destination_storage_id,'quantity',p_quantity,'mode',p_mode,'note',coalesce(p_note,''));
 v_existing jsonb; v_source public.stock_item_location_balances%rowtype;
 v_dest public.stock_item_location_balances%rowtype; v_target numeric(12,3);
 v_had numeric(12,3); v_dest_after numeric(12,3); v_source_after numeric(12,3);
 v_discrepancy uuid; v_result jsonb;
begin
 v_existing:=public.stock_new_begin_request(p_request_id,p_workspace_id,'transfer',v_payload);
 if v_existing is not null then return v_existing||jsonb_build_object('replayed',true); end if;
 if p_quantity is null or p_quantity<=0 or p_quantity<>round(p_quantity,3)
  or p_mode not in('fill','partial','add') or p_source_storage_id=p_destination_storage_id then
  raise exception 'stock_new_transfer_invalid'; end if;
 if not public.can_access_stock_storage(p_workspace_id,p_source_storage_id,1)
  or not public.can_access_stock_storage(p_workspace_id,p_destination_storage_id,1) then
  raise exception 'stock_new_forbidden' using errcode='42501'; end if;
 perform 1 from public.stock_items where id=p_stock_item_id and workspace_id=p_workspace_id and active for update;
 if not found then raise exception 'stock_new_item_not_found'; end if;
 -- deterministic storage lock order inside balance helper calls
 if p_source_storage_id<p_destination_storage_id then
  v_source:=public.stock_new_balance(p_workspace_id,p_stock_item_id,p_source_storage_id);
  v_dest:=public.stock_new_balance(p_workspace_id,p_stock_item_id,p_destination_storage_id);
 else
  v_dest:=public.stock_new_balance(p_workspace_id,p_stock_item_id,p_destination_storage_id);
  v_source:=public.stock_new_balance(p_workspace_id,p_stock_item_id,p_source_storage_id);
 end if;
 select par_quantity into v_target from public.stock_item_storage_pars
  where workspace_id=p_workspace_id and stock_item_id=p_stock_item_id
   and workspace_storage_id=p_destination_storage_id;
 if p_mode='fill' then
  if v_target is null then raise exception 'stock_new_fill_target_missing'; end if;
  v_had:=v_target-p_quantity;
  if v_had<0 then raise exception 'stock_new_fill_over_target'; end if;
  v_dest_after:=v_target;
 else
  v_had:=v_dest.quantity; v_dest_after:=v_dest.quantity+p_quantity;
 end if;
 v_source_after:=greatest(0,v_source.quantity-p_quantity);
 perform public.stock_new_set_balance(p_workspace_id,p_stock_item_id,p_source_storage_id,v_source_after);
 perform public.stock_new_set_balance(p_workspace_id,p_stock_item_id,p_destination_storage_id,v_dest_after);
 if p_mode='fill' and v_dest.quantity<>v_had then
  perform public.stock_new_log(p_request_id,p_workspace_id,p_stock_item_id,'stock_count',
   v_had-v_dest.quantity,'Fill count: had '||v_had,null,p_destination_storage_id,
   v_dest.quantity,v_had,'stock_new_transfer',p_request_id,
   jsonb_build_object('mode','fill','target',v_target,'had',v_had));
 end if;
 perform public.stock_new_log(p_request_id,p_workspace_id,p_stock_item_id,'transfer_out',
  p_quantity,coalesce(p_note,''),p_source_storage_id,p_destination_storage_id,
  v_source.quantity,v_source_after,'stock_new_transfer',p_request_id,
  jsonb_build_object('mode',p_mode,'target',v_target,'had',v_had,'after',v_dest_after));
 perform public.stock_new_log(p_request_id,p_workspace_id,p_stock_item_id,'transfer_in',
  p_quantity,coalesce(p_note,''),p_source_storage_id,p_destination_storage_id,
  v_had,v_dest_after,'stock_new_transfer',p_request_id,
  jsonb_build_object('mode',p_mode,'target',v_target,'had',v_had,'after',v_dest_after));
 if v_source.quantity<p_quantity then
  insert into public.stock_discrepancies(
   workspace_id,stock_item_id,workspace_storage_id,kind,recorded_quantity,
   physical_quantity,difference_quantity,note,created_by)
  values(p_workspace_id,p_stock_item_id,p_source_storage_id,'transfer',
   v_source.quantity,p_quantity,p_quantity-v_source.quantity,
   'Something does not agree at the back, check it',auth.uid())
  returning id into v_discrepancy;
 end if;
 v_result:=jsonb_build_object('request_id',p_request_id,'mode',p_mode,'quantity',p_quantity,
  'target',v_target,'had',v_had,'destination_after',v_dest_after,
  'source_before',v_source.quantity,'source_after',v_source_after,
  'discrepancy_id',v_discrepancy,'partial',p_mode='partial' and v_target is not null and v_dest_after<v_target);
 return public.stock_new_finish_request(p_request_id,v_result);
end $$;

-- Order proposal in singles: missing=max(0, back target-recorded-incoming).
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
  left join public.stock_item_location_balances b on b.workspace_id=p.workspace_id
   and b.stock_item_id=p.stock_item_id and b.workspace_storage_id=p.workspace_storage_id
  left join lateral (
   select sum(greatest(0,oi.quantity-oi.received_quantity)) incoming
   from public.stock_orders o join public.stock_order_items oi on oi.order_id=o.id
   where o.workspace_id=p_workspace_id and o.destination_storage_id=p_storage_id
    and o.status='sent' and oi.stock_item_id=p.stock_item_id) inc on true
  join public.workspace_storages ws on ws.id=p.workspace_storage_id
  where p.workspace_id=p_workspace_id and p.workspace_storage_id=p_storage_id
   -- Back storage pars are order targets whatever legacy target_kind says;
   -- alert and proposal must agree (Kraft 0/1, Onions 3/10 in Main Storage).
   and (ws.stock_position='back' or ws.is_supply or coalesce(p.target_kind,'order')='order')
   and p.par_quantity>coalesce(b.quantity,0)
 ) x;
 return v_result;
end $$;

-- Create/send order with manually edited singles (e.g. proposal 14 -> 24).
create or replace function public.stock_new_create_order(
 p_request_id uuid,p_workspace_id uuid,p_destination_storage_id uuid,
 p_supplier text,p_lines jsonb,p_send boolean default true,p_notes text default '')
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_payload jsonb:=jsonb_build_object('destination',p_destination_storage_id,
  'supplier',p_supplier,'lines',p_lines,'send',p_send,'notes',coalesce(p_notes,''));
 v_existing jsonb; v_order uuid; v_line record; v_result jsonb;
begin
 v_existing:=public.stock_new_begin_request(p_request_id,p_workspace_id,'order',v_payload);
 if v_existing is not null then return v_existing||jsonb_build_object('replayed',true); end if;
 if not public.can_access_stock_storage(p_workspace_id,p_destination_storage_id,2) then
  raise exception 'stock_new_forbidden' using errcode='42501'; end if;
 if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0
  or exists(select 1 from jsonb_to_recordset(p_lines) x(stock_item_id uuid,quantity numeric,proposed_quantity numeric)
   where stock_item_id is null or quantity is null or quantity<=0 or quantity<>round(quantity,3)) then
  raise exception 'stock_new_order_invalid'; end if;
 insert into public.stock_orders(workspace_id,supplier,status,notes,destination_storage_id,created_by,sent_at,sent_by)
 values(p_workspace_id,coalesce(p_supplier,''),case when p_send then 'sent' else 'draft' end,
  coalesce(p_notes,''),p_destination_storage_id,auth.uid(),
  case when p_send then now() end,case when p_send then auth.uid() end)
 returning id into v_order;
 for v_line in select * from jsonb_to_recordset(p_lines)
   x(stock_item_id uuid,quantity numeric,proposed_quantity numeric) loop
  insert into public.stock_order_items(order_id,stock_item_id,item_name,quantity,received_quantity,unit)
  select v_order,si.id,si.name,v_line.quantity,0,si.unit from public.stock_items si
   where si.id=v_line.stock_item_id and si.workspace_id=p_workspace_id and si.active;
  if not found then raise exception 'stock_new_item_not_found'; end if;
  perform public.stock_new_log(p_request_id,p_workspace_id,v_line.stock_item_id,'adjustment',0,
   'Order proposal '||coalesce(v_line.proposed_quantity,v_line.quantity)||' -> ordered '||v_line.quantity,
   null,p_destination_storage_id,null,null,'stock_new_order',v_order,
   jsonb_build_object('proposed_quantity',v_line.proposed_quantity,'ordered_quantity',v_line.quantity,'singles',true));
 end loop;
 v_result:=jsonb_build_object('request_id',p_request_id,'order_id',v_order,
  'status',case when p_send then 'sent' else 'draft' end);
 return public.stock_new_finish_request(p_request_id,v_result);
end $$;

-- Receiving actual singles, optional invoice photo path + expiry per line.
-- Lines may exceed ordered (supplier brought extra/different handled as new
-- order item only when stock_item_id supplied and order_item_id null).
create or replace function public.stock_new_receive(
 p_request_id uuid,p_workspace_id uuid,p_order_id uuid,p_destination_storage_id uuid,
 p_lines jsonb,p_invoice_storage_path text default null,p_invoice_number text default '')
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_payload jsonb:=jsonb_build_object('order',p_order_id,'destination',p_destination_storage_id,
  'lines',p_lines,'invoice_path',p_invoice_storage_path,'invoice_number',coalesce(p_invoice_number,''));
 v_existing jsonb; v_order public.stock_orders%rowtype; v_line record;
 v_balance public.stock_item_location_balances%rowtype; v_after numeric;
 v_invoice uuid; v_invoice_line uuid; v_complete boolean; v_result jsonb; v_item uuid;
begin
 v_existing:=public.stock_new_begin_request(p_request_id,p_workspace_id,'receive',v_payload);
 if v_existing is not null then return v_existing||jsonb_build_object('replayed',true); end if;
 if not public.can_receive_stock(p_workspace_id,p_destination_storage_id) then
  raise exception 'stock_new_receive_forbidden' using errcode='42501'; end if;
 if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0
  or exists(select 1 from jsonb_to_recordset(p_lines)
   x(order_item_id uuid,stock_item_id uuid,quantity numeric,expiry_date date)
   where quantity is null or quantity<0 or quantity<>round(quantity,3)
    or (order_item_id is null and stock_item_id is null)) then
  raise exception 'stock_new_receive_invalid'; end if;
 select * into v_order from public.stock_orders
  where id=p_order_id and workspace_id=p_workspace_id for update;
 if not found or v_order.status not in('sent','draft') then raise exception 'stock_new_order_unavailable'; end if;
 if nullif(btrim(coalesce(p_invoice_storage_path,'')),'') is not null then
  insert into public.stock_order_invoices(workspace_id,order_id,supplier_name,invoice_number,created_by)
  values(p_workspace_id,p_order_id,v_order.supplier,coalesce(p_invoice_number,''),auth.uid())
  on conflict(order_id) do update set invoice_number=excluded.invoice_number,updated_at=now()
  returning id into v_invoice;
  insert into public.stock_order_invoice_files(invoice_id,workspace_id,storage_path)
  values(v_invoice,p_workspace_id,p_invoice_storage_path);
 end if;
 for v_line in select * from jsonb_to_recordset(p_lines)
   x(order_item_id uuid,stock_item_id uuid,quantity numeric,expiry_date date) loop
  if v_line.quantity=0 then continue; end if;
  v_item:=v_line.stock_item_id;
  if v_line.order_item_id is not null then
   select stock_item_id into v_item from public.stock_order_items
    where id=v_line.order_item_id and order_id=p_order_id for update;
   if v_item is null then raise exception 'stock_new_order_line_not_found'; end if;
   update public.stock_order_items set received_quantity=received_quantity+v_line.quantity,
    expiry_date=coalesce(v_line.expiry_date,expiry_date) where id=v_line.order_item_id;
  else
   insert into public.stock_order_items(order_id,stock_item_id,item_name,quantity,received_quantity,unit,expiry_date)
   select p_order_id,si.id,si.name,v_line.quantity,v_line.quantity,si.unit,v_line.expiry_date
   from public.stock_items si where si.id=v_item and si.workspace_id=p_workspace_id and si.active;
   if not found then raise exception 'stock_new_item_not_found'; end if;
  end if;
  perform 1 from public.stock_items where id=v_item and workspace_id=p_workspace_id for update;
  v_balance:=public.stock_new_balance(p_workspace_id,v_item,p_destination_storage_id);
  v_after:=public.stock_new_set_balance(p_workspace_id,v_item,p_destination_storage_id,
   v_balance.quantity+v_line.quantity);
  perform public.stock_new_log(p_request_id,p_workspace_id,v_item,'receive',v_line.quantity,
   'Supplier delivery',null,p_destination_storage_id,v_balance.quantity,v_after,
   'stock_new_receive',p_order_id,jsonb_build_object('expiry_date',v_line.expiry_date,
   'invoice_path',p_invoice_storage_path));
  if v_invoice is not null then
   insert into public.stock_order_invoice_lines(
    invoice_id,workspace_id,name,quantity,stock_item_id,order_item_id,received_quantity,expiry_date)
   select v_invoice,p_workspace_id,si.name,v_line.quantity,v_item,v_line.order_item_id,
    v_line.quantity,v_line.expiry_date from public.stock_items si where si.id=v_item
   returning id into v_invoice_line;
  end if;
  if v_line.expiry_date is not null then
   insert into public.stock_expiry_batches(
    workspace_id,stock_item_id,workspace_storage_id,quantity_received,quantity_remaining,
    expiry_date,order_id,order_item_id,invoice_line_id,received_by)
   values(p_workspace_id,v_item,p_destination_storage_id,v_line.quantity,v_line.quantity,
    v_line.expiry_date,p_order_id,v_line.order_item_id,v_invoice_line,auth.uid());
  end if;
 end loop;
 select not exists(select 1 from public.stock_order_items
  where order_id=p_order_id and received_quantity<quantity) into v_complete;
 update public.stock_orders set destination_storage_id=p_destination_storage_id,
  status=case when v_complete then 'received' else 'sent' end,
  received_at=case when v_complete then now() else received_at end,
  received_by=case when v_complete then auth.uid() else received_by end,
  partial_received_at=case when not v_complete then now() else partial_received_at end,
  partial_received_by=case when not v_complete then auth.uid() else partial_received_by end,
  updated_at=now() where id=p_order_id;
 v_result:=jsonb_build_object('request_id',p_request_id,'order_id',p_order_id,
  'complete',v_complete,'invoice_id',v_invoice);
 return public.stock_new_finish_request(p_request_id,v_result);
end $$;

create or replace function public.stock_new_breakage(
 p_request_id uuid,p_workspace_id uuid,p_stock_item_id uuid,p_storage_id uuid,
 p_quantity numeric,p_reason text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_payload jsonb:=jsonb_build_object('item',p_stock_item_id,'storage',p_storage_id,
  'quantity',p_quantity,'reason',p_reason);
 v_existing jsonb; v_balance public.stock_item_location_balances%rowtype;
 v_after numeric; v_discrepancy uuid; v_result jsonb;
begin
 v_existing:=public.stock_new_begin_request(p_request_id,p_workspace_id,'breakage',v_payload);
 if v_existing is not null then return v_existing||jsonb_build_object('replayed',true); end if;
 if p_quantity is null or p_quantity<=0 or nullif(btrim(coalesce(p_reason,'')),'') is null then
  raise exception 'stock_new_breakage_invalid'; end if;
 if not public.can_access_stock_storage(p_workspace_id,p_storage_id,1) then
  raise exception 'stock_new_forbidden' using errcode='42501'; end if;
 perform 1 from public.stock_items where id=p_stock_item_id and workspace_id=p_workspace_id for update;
 v_balance:=public.stock_new_balance(p_workspace_id,p_stock_item_id,p_storage_id);
 v_after:=public.stock_new_set_balance(p_workspace_id,p_stock_item_id,p_storage_id,
  greatest(0,v_balance.quantity-p_quantity));
 perform public.stock_new_log(p_request_id,p_workspace_id,p_stock_item_id,'usage',p_quantity,
  'Breakage: '||btrim(p_reason),p_storage_id,null,v_balance.quantity,v_after,
  'stock_new_breakage',p_request_id,jsonb_build_object('reason',btrim(p_reason)));
 if v_balance.quantity<p_quantity then
  insert into public.stock_discrepancies(workspace_id,stock_item_id,workspace_storage_id,
   kind,recorded_quantity,physical_quantity,difference_quantity,note,created_by)
  values(p_workspace_id,p_stock_item_id,p_storage_id,'breakage',v_balance.quantity,
   p_quantity,p_quantity-v_balance.quantity,'Breakage above recorded stock',auth.uid())
  returning id into v_discrepancy;
 end if;
 v_result:=jsonb_build_object('request_id',p_request_id,'before',v_balance.quantity,
  'after',v_after,'discrepancy_id',v_discrepancy);
 return public.stock_new_finish_request(p_request_id,v_result);
end $$;

create or replace function public.stock_new_history(
 p_workspace_id uuid,p_storage_id uuid default null,p_item_id uuid default null,
 p_actor uuid default null,p_day date default null,p_limit integer default 200)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare v_result jsonb;
begin
 if p_storage_id is not null and not public.can_access_stock_storage(p_workspace_id,p_storage_id,1) then
  raise exception 'stock_new_forbidden' using errcode='42501'; end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb) into v_result from (
  select m.id,m.item_id,si.name as item_name,m.type,m.quantity,m.note,m.created_by,
   coalesce(wm.display_name,'') as created_by_name,m.created_at,
   m.source_workspace_storage_id,src.name as source_name,
   m.destination_workspace_storage_id,dst.name as destination_name,
   m.quantity_before,m.quantity_after,m.details,m.request_id
  from public.stock_movements m
  join public.stock_items si on si.id=m.item_id
  left join public.workspace_members wm on wm.workspace_id=m.workspace_id and wm.auth_user_id=m.created_by
  left join public.workspace_storages src on src.id=m.source_workspace_storage_id
  left join public.workspace_storages dst on dst.id=m.destination_workspace_storage_id
  where m.workspace_id=p_workspace_id
   and (p_storage_id is null or m.source_workspace_storage_id=p_storage_id
        or m.destination_workspace_storage_id=p_storage_id)
   and (p_item_id is null or m.item_id=p_item_id)
   and (p_actor is null or m.created_by=p_actor)
   and (p_day is null or m.created_at::date=p_day)
   and (public.is_workspace_owner(p_workspace_id)
        or (m.source_workspace_storage_id is not null and public.can_access_stock_storage(p_workspace_id,m.source_workspace_storage_id,1))
        or (m.destination_workspace_storage_id is not null and public.can_access_stock_storage(p_workspace_id,m.destination_workspace_storage_id,1)))
  order by m.created_at desc limit least(greatest(coalesce(p_limit,200),1),500)
 ) x;
 return v_result;
end $$;

revoke all on function public.stock_new_transfer(uuid,uuid,uuid,uuid,uuid,numeric,text,text) from public,anon;
revoke all on function public.stock_new_order_proposal(uuid,uuid) from public,anon;
revoke all on function public.stock_new_create_order(uuid,uuid,uuid,text,jsonb,boolean,text) from public,anon;
revoke all on function public.stock_new_receive(uuid,uuid,uuid,uuid,jsonb,text,text) from public,anon;
revoke all on function public.stock_new_breakage(uuid,uuid,uuid,uuid,numeric,text) from public,anon;
revoke all on function public.stock_new_history(uuid,uuid,uuid,uuid,date,integer) from public,anon;
grant execute on function public.stock_new_transfer(uuid,uuid,uuid,uuid,uuid,numeric,text,text) to authenticated;
grant execute on function public.stock_new_order_proposal(uuid,uuid) to authenticated;
grant execute on function public.stock_new_create_order(uuid,uuid,uuid,text,jsonb,boolean,text) to authenticated;
grant execute on function public.stock_new_receive(uuid,uuid,uuid,uuid,jsonb,text,text) to authenticated;
grant execute on function public.stock_new_breakage(uuid,uuid,uuid,uuid,numeric,text) to authenticated;
grant execute on function public.stock_new_history(uuid,uuid,uuid,uuid,date,integer) to authenticated;
notify pgrst,'reload schema';
commit;
