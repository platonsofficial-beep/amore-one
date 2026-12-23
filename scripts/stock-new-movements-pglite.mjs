import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'

const db = new PGlite()
const owner = '11111111-1111-4111-8111-111111111111'
const ws = '22222222-2222-4222-8222-222222222222'
const dept = '33333333-3333-4333-8333-333333333333'
const bar = '44444444-4444-4444-8444-444444444444'
const back = '55555555-5555-4555-8555-555555555555'
const item = '66666666-6666-4666-8666-666666666666'
const member = '77777777-7777-4777-8777-777777777777'
const req = (n) => `88888888-8888-4888-8888-${String(n).padStart(12, '0')}`

await db.exec(`
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select '${owner}'::uuid $$;
create role anon; create role authenticated;
create table public.workspaces(id uuid primary key, stock_ui_version text not null default 'old');
create table public.workspace_members(id uuid primary key, workspace_id uuid references public.workspaces(id),
 auth_user_id uuid, role text, display_name text, disabled_at timestamptz, account_deleted_at timestamptz);
create table public.workspace_departments(id uuid primary key, workspace_id uuid, name text, active boolean default true);
create table public.workspace_storages(id uuid primary key, workspace_id uuid, name text, location_key text,
 department_id uuid, active boolean default true, is_supply boolean default false);
create table public.stock_items(id uuid primary key, workspace_id uuid, name text, unit text default '',
 supplier text default '', current_quantity numeric(12,3) default 0, active boolean default true, updated_at timestamptz default now());
create table public.stock_item_location_balances(id uuid primary key default gen_random_uuid(),
 workspace_id uuid, stock_item_id uuid, workspace_storage_id uuid, location_key text,
 quantity numeric(12,3) default 0 check(quantity>=0), quantity_version bigint default 1,
 updated_by uuid, created_at timestamptz default now(), updated_at timestamptz default now(),
 unique(workspace_id,stock_item_id,workspace_storage_id));
create table public.stock_item_storage_pars(id uuid primary key default gen_random_uuid(),
 workspace_id uuid, stock_item_id uuid, workspace_storage_id uuid, par_quantity numeric(12,3),
 unique(workspace_id,stock_item_id,workspace_storage_id));
create table public.stock_movements(id uuid primary key default gen_random_uuid(), workspace_id uuid,
 item_id uuid, type text, quantity numeric(12,3), note text default '', created_by uuid,
 created_at timestamptz default now(), source_workspace_storage_id uuid,
 destination_workspace_storage_id uuid, source_location_key text, destination_location_key text,
 transfer_group_id uuid, origin_workflow text, origin_ref_id uuid);
create table public.stock_orders(id uuid primary key default gen_random_uuid(), workspace_id uuid,
 supplier text default '', status text default 'draft', notes text default '',
 sent_at timestamptz, sent_by uuid, partial_received_at timestamptz, partial_received_by uuid,
 received_at timestamptz, received_by uuid, created_by uuid,
 created_at timestamptz default now(), updated_at timestamptz default now());
create table public.stock_order_items(id uuid primary key default gen_random_uuid(), order_id uuid,
 stock_item_id uuid, item_name text default '', quantity numeric(12,3), received_quantity numeric(12,3) default 0,
 unit text default '');
create table public.stock_order_invoices(id uuid primary key default gen_random_uuid(), workspace_id uuid,
 order_id uuid unique, supplier_name text default '', invoice_number text default '',
 created_by uuid, created_at timestamptz default now(), updated_at timestamptz default now());
create table public.stock_order_invoice_files(id uuid primary key default gen_random_uuid(),
 invoice_id uuid, workspace_id uuid, storage_path text, created_at timestamptz default now());
create table public.stock_order_invoice_lines(id uuid primary key default gen_random_uuid(),
 invoice_id uuid, workspace_id uuid, name text default '', quantity numeric, sort_order int default 0);
create function public.is_workspace_member(uuid) returns boolean language sql stable as $$ select true $$;
create function public.can_manage_workspace_stock(uuid) returns boolean language sql stable as $$ select true $$;
create function public.has_workspace_permission(uuid,text,integer) returns boolean language sql stable as $$ select true $$;
insert into auth.users values('${owner}');
insert into public.workspaces values('${ws}','new');
insert into public.workspace_members values('${member}','${ws}','${owner}','owner','Platon',null,null);
insert into public.workspace_departments values('${dept}','${ws}','Bar',true);
insert into public.workspace_storages values
 ('${bar}','${ws}','Bar','Bar','${dept}',true,false),
 ('${back}','${ws}','Beverage','Beverage','${dept}',true,true);
insert into public.stock_items(id,workspace_id,name,unit,supplier,current_quantity)
 values('${item}','${ws}','Coca-Cola','can','Drinks',50);
insert into public.stock_item_location_balances(workspace_id,stock_item_id,workspace_storage_id,location_key,quantity)
 values('${ws}','${item}','${bar}','Bar',20),('${ws}','${item}','${back}','Beverage',30);
insert into public.stock_item_storage_pars(workspace_id,stock_item_id,workspace_storage_id,par_quantity)
 values('${ws}','${item}','${bar}',20),('${ws}','${item}','${back}',24);
`)

const foundation = await readFile(new URL('../supabase/stock_rules_foundation.sql', import.meta.url), 'utf8')
const movements = await readFile(new URL('../supabase/stock_movements_new.sql', import.meta.url), 'utf8')
for (let i = 0; i < 2; i++) {
  await db.exec(foundation)
  await db.exec(movements)
}
console.log('SQL applied twice OK')

async function one(sql) { return (await db.query(sql)).rows[0] }
async function rpc(name, args) {
  const row = await one(`select public.${name}(${args}) as v`)
  return row.v
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); console.log('PASS', msg) }

// Fill had 5 -> 20, back 30 -> 15; replay same request does nothing twice.
let r = await rpc('stock_new_transfer', `'${req(1)}','${ws}','${item}','${back}','${bar}',15,'fill','night refill'`)
assert(Number(r.had) === 5 && Number(r.destination_after) === 20 && Number(r.source_after) === 15, 'fill had5 after20')
r = await rpc('stock_new_transfer', `'${req(1)}','${ws}','${item}','${back}','${bar}',15,'fill','night refill'`)
assert(r.replayed === true, 'double tap replay')

// Add simply: bar 20+2=22, back 15-2=13. Partial back to bar after resetting bar target logic via add mode is covered;
// partial: take 1 more, destination 23 (above target, partial flag false), source 12.
r = await rpc('stock_new_transfer', `'${req(2)}','${ws}','${item}','${back}','${bar}',2,'add','event'`)
assert(Number(r.destination_after) === 22, 'simply add')
r = await rpc('stock_new_transfer', `'${req(3)}','${ws}','${item}','${back}','${bar}',1,'partial','partial'`)
assert(Number(r.destination_after) === 23 && Number(r.source_after) === 12, 'partial transfer')

// Proposal: back recorded 12, target 24 => missing 12. Set back to 10 for Platon example.
await db.exec(`update public.stock_item_location_balances set quantity=10 where workspace_storage_id='${back}'`)
let proposal = await rpc('stock_new_order_proposal', `'${ws}','${back}'`)
assert(Number(proposal[0].proposed_quantity) === 14, 'proposal 14 singles')
let order = await rpc('stock_new_create_order', `'${req(4)}','${ws}','${back}','Drinks','[{"stock_item_id":"${item}","quantity":24,"proposed_quantity":14}]'::jsonb,true,''`)
assert(order.order_id, 'manual order 24')
let line = await one(`select id from public.stock_order_items where order_id='${order.order_id}'`)
let received = await rpc('stock_new_receive', `'${req(5)}','${ws}','${order.order_id}','${back}','[{"order_item_id":"${line.id}","quantity":24,"expiry_date":"2027-06-01"}]'::jsonb,'invoice.jpg','INV-1'`)
assert(received.complete === true, 'receiving invoice expiry complete')
let backQty = await one(`select quantity from public.stock_item_location_balances where workspace_storage_id='${back}'`)
assert(Number(backQty.quantity) === 34, 'back 10+24=34')
let batch = await one(`select count(*)::int n from public.stock_expiry_batches where expiry_date='2027-06-01'`)
assert(batch.n === 1, 'expiry batch')

// Breakage 34 -> 33.
r = await rpc('stock_new_breakage', `'${req(6)}','${ws}','${item}','${back}',1,'broken bottle'`)
assert(Number(r.after) === 33, 'breakage')

// Discrepancy: recorded back 3, take 5 to bar (add), passes, back 0, red pending.
await db.exec(`update public.stock_item_location_balances set quantity=3 where workspace_storage_id='${back}'`)
r = await rpc('stock_new_transfer', `'${req(7)}','${ws}','${item}','${back}','${bar}',5,'add','mismatch'`)
assert(r.discrepancy_id && Number(r.source_after) === 0, 'discrepancy passes red pending')

const history = await rpc('stock_new_history', `'${ws}',null,null,null,null,200`)
assert(history.length >= 8 && history[0].created_by_name === 'Platon' && history[0].created_at, 'history who/when')
console.log('ALL PASS', { history: history.length })
