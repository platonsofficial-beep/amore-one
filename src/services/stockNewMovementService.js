import { supabase } from '../lib/supabaseClient'
import { isOffline, OFFLINE_MESSAGE, parseStockQuantity } from '../lib/stockNewMovements'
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

export async function fetchNewStockHome(workspaceId) {
  if (isOffline()) throw new Error(t(OFFLINE_MESSAGE))
  const [storages, balances, pars, items, departments, discrepancies, expiries, receiving] = await Promise.all([
    supabase.from('workspace_storages').select('id,name,location_key,department_id,is_supply,stock_position,active,sort_order').eq('workspace_id', workspaceId).eq('active', true).order('sort_order'),
    supabase.from('stock_item_location_balances').select('stock_item_id,workspace_storage_id,quantity').eq('workspace_id', workspaceId),
    supabase.from('stock_item_storage_pars').select('stock_item_id,workspace_storage_id,par_quantity,target_kind').eq('workspace_id', workspaceId),
    supabase.from('stock_items').select('id,name,unit,supplier,active').eq('workspace_id', workspaceId).eq('active', true).order('name'),
    supabase.from('workspace_departments').select('id,name,active').eq('workspace_id', workspaceId).eq('active', true),
    supabase.from('stock_discrepancies').select('id,stock_item_id,workspace_storage_id,difference_quantity,note,created_at').eq('workspace_id', workspaceId).eq('status', 'open').order('created_at', { ascending: false }),
    supabase.from('stock_expiry_batches').select('id,stock_item_id,workspace_storage_id,quantity_remaining,expiry_date').eq('workspace_id', workspaceId).gt('quantity_remaining', 0).order('expiry_date'),
    supabase.from('stock_member_receiving_access').select('active').eq('workspace_id', workspaceId).eq('active', true),
  ])
  const failed = [storages, balances, pars, items, departments, discrepancies, expiries].find((r) => r.error)
  if (failed) throw new Error(failed.error.message)
  return {
    storages: storages.data || [], balances: balances.data || [], pars: pars.data || [],
    items: items.data || [], departments: departments.data || [],
    discrepancies: discrepancies.data || [], expiries: expiries.data || [], canReceive: Boolean(receiving.data?.length),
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
