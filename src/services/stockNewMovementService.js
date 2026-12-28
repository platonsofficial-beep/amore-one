import { supabase } from '../lib/supabaseClient'
import { isOffline, OFFLINE_MESSAGE, parseCountQuantity, parseStockQuantity } from '../lib/stockNewMovements'
import { t } from '../i18n/i18n'

const inFlight = new Map()

export function newStockRequestId() {
  return globalThis.crypto?.randomUUID?.() || `stock-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

async function rpcOnce(key, name, args) {
  if (isOffline()) throw new Error(t(OFFLINE_MESSAGE))
  if (inFlight.has(key)) return inFlight.get(key)
  const promise = (async () => {
    const { data, error } = await supabase.rpc(name, args)
    if (error) {
      if (isOffline() || /failed to fetch|network/i.test(error.message || '')) {
        throw new Error(t(OFFLINE_MESSAGE))
      }
      throw new Error(error.message || 'Unable to save stock movement.')
    }
    return data
  })().finally(() => inFlight.delete(key))
  inFlight.set(key, promise)
  return promise
}

export function transferNewStock({ requestId = newStockRequestId(), workspaceId, stockItemId, sourceStorageId, destinationStorageId, quantity, mode = 'fill', note = '' } = {}) {
  const qty = parseStockQuantity(quantity)
  if (!workspaceId || !stockItemId || !sourceStorageId || !destinationStorageId || qty == null) {
    throw new Error(t('Choose a product, storages and a quantity above zero.'))
  }
  return rpcOnce(`transfer:${requestId}`, 'stock_new_transfer', {
    p_request_id: requestId, p_workspace_id: workspaceId, p_stock_item_id: stockItemId,
    p_source_storage_id: sourceStorageId, p_destination_storage_id: destinationStorageId,
    p_quantity: qty, p_mode: mode, p_note: note,
  })
}

export function getNewOrderProposal({ workspaceId, storageId } = {}) {
  return rpcOnce(`proposal:${workspaceId}:${storageId}:${Date.now()}`, 'stock_new_order_proposal', {
    p_workspace_id: workspaceId, p_storage_id: storageId,
  })
}

export function createNewStockOrder({ requestId = newStockRequestId(), workspaceId, destinationStorageId, supplier = '', lines = [], send = true, notes = '' } = {}) {
  return rpcOnce(`order:${requestId}`, 'stock_new_create_order', {
    p_request_id: requestId, p_workspace_id: workspaceId,
    p_destination_storage_id: destinationStorageId, p_supplier: supplier,
    p_lines: lines.map((line) => ({
      stock_item_id: line.stockItemId || line.stock_item_id,
      quantity: parseStockQuantity(line.orderedQuantity ?? line.quantity),
      proposed_quantity: line.proposedQuantity ?? line.proposed_quantity ?? null,
    })), p_send: send, p_notes: notes,
  })
}

export function receiveNewStock({ requestId = newStockRequestId(), workspaceId, orderId, destinationStorageId, lines = [], invoiceStoragePath = null, invoiceNumber = '' } = {}) {
  return rpcOnce(`receive:${requestId}`, 'stock_new_receive', {
    p_request_id: requestId, p_workspace_id: workspaceId, p_order_id: orderId,
    p_destination_storage_id: destinationStorageId,
    p_lines: lines.map((line) => ({
      order_item_id: line.orderItemId || line.order_item_id || null,
      stock_item_id: line.stockItemId || line.stock_item_id || null,
      quantity: parseStockQuantity(line.quantity) || 0,
      expiry_date: line.expiryDate || line.expiry_date || null,
    })), p_invoice_storage_path: invoiceStoragePath, p_invoice_number: invoiceNumber,
  })
}

export function recordNewBreakage({ requestId = newStockRequestId(), workspaceId, stockItemId, storageId, quantity, reason } = {}) {
  return rpcOnce(`breakage:${requestId}`, 'stock_new_breakage', {
    p_request_id: requestId, p_workspace_id: workspaceId, p_stock_item_id: stockItemId,
    p_storage_id: storageId, p_quantity: parseStockQuantity(quantity), p_reason: reason,
  })
}

export function getNewStockHistory({ workspaceId, storageId = null, itemId = null, actor = null, day = null, limit = 200 } = {}) {
  return rpcOnce(`history:${workspaceId}:${storageId}:${itemId}:${actor}:${day}:${Date.now()}`, 'stock_new_history', {
    p_workspace_id: workspaceId, p_storage_id: storageId, p_item_id: itemId,
    p_actor: actor, p_day: day, p_limit: limit,
  })
}

export function countNewStock({ requestId = newStockRequestId(), workspaceId, storageId, lines = [], note = '' } = {}) {
  return rpcOnce(`count:${requestId}`, 'stock_new_count', {
    p_request_id: requestId, p_workspace_id: workspaceId, p_storage_id: storageId,
    p_lines: lines.map((l) => ({
      stock_item_id: l.stockItemId || l.stock_item_id,
      quantity: parseCountQuantity(l.quantity),
    })), p_note: note,
  })
}
export function createNewDepartment({ workspaceId, name } = {}) {
  const normalizedName = `${name ?? ''}`.trim().replace(/\s+/g, ' ')
  return rpcOnce(`dept:${workspaceId}:${normalizedName}:${Date.now()}`, 'stock_new_create_department', { p_workspace_id: workspaceId, p_name: normalizedName })
}
export function createNewStorage({ workspaceId, name, position, departmentIds = [] } = {}) {
  return rpcOnce(`storage:${workspaceId}:${name}:${Date.now()}`, 'stock_new_create_storage', {
    p_workspace_id: workspaceId, p_name: name, p_position: position, p_department_ids: departmentIds,
  })
}
export function createNewSupplier({ workspaceId, companyName, email = '', phone = '', contactPerson = '' } = {}) {
  return rpcOnce(`supplier:${workspaceId}:${companyName}:${Date.now()}`, 'stock_new_create_supplier', {
    p_workspace_id: workspaceId, p_company_name: companyName, p_email: email, p_phone: phone, p_contact_person: contactPerson,
  })
}
export function createNewProduct({ requestId = newStockRequestId(), workspaceId, storageId, name, unit = '', supplierId = null, newSupplier = null, target = null, openingQuantity = null, costPrice = null, expiryAlertDays = null, packagingNote = '' } = {}) {
  return rpcOnce(`product:${requestId}`, 'stock_new_create_product', {
    p_request_id: requestId, p_workspace_id: workspaceId, p_storage_id: storageId, p_name: name,
    p_unit: unit, p_supplier_id: supplierId || null,
    p_new_supplier: newSupplier ? { company_name: newSupplier.companyName, email: newSupplier.email || '', phone: newSupplier.phone || '', contact_person: newSupplier.contactPerson || '' } : null,
    p_target: target === '' || target == null ? null : parseStockQuantity(target, { allowZero: true }),
    p_opening_quantity: openingQuantity === '' || openingQuantity == null ? null : parseStockQuantity(openingQuantity, { allowZero: true }),
    p_cost_price: costPrice === '' || costPrice == null ? null : Number(`${costPrice}`.replace(',', '.')),
    p_expiry_alert_days: expiryAlertDays === '' || expiryAlertDays == null ? null : Number(expiryAlertDays),
    p_packaging_note: packagingNote,
  })
}
export function setMemberDepartment({ workspaceId, memberId, departmentId, accessLevel } = {}) {
  return rpcOnce(`memberdept:${memberId}:${departmentId}:${accessLevel}:${Date.now()}`, 'stock_new_set_member_department', {
    p_workspace_id: workspaceId, p_member_id: memberId, p_department_id: departmentId, p_access_level: accessLevel,
  })
}
export function setReceivingAccess({ workspaceId, memberId, active } = {}) {
  return rpcOnce(`receiving:${memberId}:${active}:${Date.now()}`, 'stock_new_set_receiving_access', {
    p_workspace_id: workspaceId, p_member_id: memberId, p_active: Boolean(active),
  })
}
export function setStorageDepartments({ workspaceId, storageId, departmentIds = [] } = {}) {
  return rpcOnce(`storagedepts:${storageId}:${Date.now()}`, 'stock_new_set_storage_departments', {
    p_workspace_id: workspaceId, p_storage_id: storageId, p_department_ids: departmentIds,
  })
}
export function markNewOrderSent({ requestId = newStockRequestId(), workspaceId, orderId, channel } = {}) {
  return rpcOnce(`sent:${requestId}`, 'stock_new_mark_order_sent', {
    p_request_id: requestId, p_workspace_id: workspaceId, p_order_id: orderId, p_channel: channel,
  })
}

export async function fetchNewStockHome(workspaceId) {
  if (isOffline()) throw new Error(t(OFFLINE_MESSAGE))
  const currentUserId = (await supabase.auth.getUser().catch(() => null))?.data?.user?.id || null
  const [storages, balances, pars, items, departments, discrepancies, expiries, suppliers, members, employees, memberDepartments, storageDepartments, receivingAccess, orders, orderItems, itemMeta, itemCosts, movements] = await Promise.all([
    supabase.from('workspace_storages').select('id,name,location_key,department_id,is_supply,stock_position,active,sort_order').eq('workspace_id', workspaceId).eq('active', true).order('sort_order'),
    supabase.from('stock_item_location_balances').select('stock_item_id,workspace_storage_id,quantity').eq('workspace_id', workspaceId),
    supabase.from('stock_item_storage_pars').select('stock_item_id,workspace_storage_id,par_quantity,target_kind').eq('workspace_id', workspaceId),
    supabase.from('stock_items').select('id,name,unit,supplier,category,storage_location,active').eq('workspace_id', workspaceId).eq('active', true).order('name'),
    supabase.from('workspace_departments').select('id,name,active').eq('workspace_id', workspaceId).eq('active', true),
    supabase.from('stock_discrepancies').select('id,stock_item_id,workspace_storage_id,difference_quantity,note,created_at').eq('workspace_id', workspaceId).eq('status', 'open').order('created_at', { ascending: false }),
    supabase.from('stock_expiry_batches').select('id,stock_item_id,workspace_storage_id,quantity_remaining,expiry_date').eq('workspace_id', workspaceId).gt('quantity_remaining', 0).order('expiry_date'),
    supabase.from('suppliers').select('id,company_name,email,phone,contact_person,active').eq('workspace_id', workspaceId).eq('active', true).order('company_name'),
    supabase.from('workspace_members').select('id,display_name,email,role,auth_user_id,employee_id,disabled_at,account_deleted_at').eq('workspace_id', workspaceId),
    supabase.from('employees').select('id,full_name,position,primary_position,department,status,active').eq('workspace_id', workspaceId).order('full_name'),
    supabase.from('workspace_member_departments').select('workspace_member_id,department_id,access_level').eq('workspace_id', workspaceId),
    supabase.from('workspace_storage_departments').select('workspace_storage_id,department_id').eq('workspace_id', workspaceId),
    supabase.from('stock_member_receiving_access').select('workspace_member_id,active').eq('workspace_id', workspaceId),
    supabase.from('stock_orders').select('id,supplier,status,destination_storage_id,created_at,sent_at').eq('workspace_id', workspaceId).in('status', ['draft', 'sent']).order('created_at', { ascending: false }),
    supabase.from('stock_order_items').select('id,order_id,stock_item_id,item_name,quantity,received_quantity,unit,expiry_date'),
    supabase.from('stock_items').select('id,supplier_id,packaging_note,expiry_alert_days').eq('workspace_id', workspaceId).eq('active', true),
    supabase.from('stock_items').select('id,cost_price').eq('workspace_id', workspaceId).eq('active', true),
    supabase.from('stock_movements').select('stock_item_id,created_at').eq('workspace_id', workspaceId).order('created_at', { ascending: false }).limit(1000),
  ])
  const metaById = new Map((itemMeta.error ? [] : (itemMeta.data || [])).map((r) => [r.id, r]))
  const costById = new Map((itemCosts.error ? [] : (itemCosts.data || [])).map((r) => [r.id, r.cost_price]))
  const failed = [storages, balances, pars, items, departments, discrepancies, expiries].find((r) => r.error)
  if (failed) throw new Error(failed.error.message)
  return {
    storages: storages.data || [], balances: balances.data || [], pars: pars.data || [],
    items: (items.data || []).map((item) => ({ ...item, ...(metaById.get(item.id) || {}), cost_price: costById.has(item.id) ? costById.get(item.id) : null })), departments: departments.data || [],
    discrepancies: discrepancies.data || [], expiries: expiries.data || [], canReceive: Boolean((receivingAccess.data || []).some((r) => r.active && (members.data || []).some((m) => m.id === r.workspace_member_id && m.auth_user_id === currentUserId))),
    movements: movements.error ? [] : (movements.data || []),
    suppliers: suppliers.error ? [] : (suppliers.data || []),
    members: members.error ? [] : (members.data || []),
    employees: employees.error ? [] : (employees.data || []),
    memberDepartments: memberDepartments.error ? [] : (memberDepartments.data || []),
    storageDepartments: storageDepartments.error ? [] : (storageDepartments.data || []),
    receivingAccess: receivingAccess.error ? [] : (receivingAccess.data || []),
    orders: (orders.error ? [] : (orders.data || [])).map((o) => ({
      ...o, items: (orderItems.error ? [] : (orderItems.data || [])).filter((i) => i.order_id === o.id),
    })),
  }
}

export async function uploadNewStockInvoicePhoto({ workspaceId, orderId, file } = {}) {
  if (!file) return null
  if (isOffline()) throw new Error(t(OFFLINE_MESSAGE))
  const safe = `${file.name || 'invoice.jpg'}`.replace(/[^\w.-]+/g, '-')
  const path = `${workspaceId}/${orderId}/${Date.now()}-${safe}`
  const { error } = await supabase.storage.from('stock-invoices').upload(path, file, {
    contentType: file.type || 'image/jpeg', upsert: false,
  })
  if (error) throw new Error(error.message)
  return path
}
