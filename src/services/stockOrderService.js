import {
  computeOrderTotalCost,
  normalizeStockOrderStatus,
  serializeDraftOrderItems,
} from '../lib/stockOrderUtils'
import { normalizeSupplierId, resolveSupplierIdForWrite } from '../lib/stockSupplierUtils'
import { supabase } from '../lib/supabaseClient'
import { getMemberDisplayNamesByAuthUserIds } from './membershipService'
import { getSuppliers } from './supplierService'
import { fetchStockOrderCosts, isMissingColumnError } from './stockCostAccess'

const STOCK_ORDERS_TABLE = 'stock_orders'
const STOCK_ORDER_ITEMS_TABLE = 'stock_order_items'
const VALID_STATUSES = new Set(['draft', 'sent', 'received', 'cancelled'])

/**
 * Explicit read columns — total_cost / cost_price / total_price are absent so
 * purchase prices never travel to staff devices. Managers get costs merged
 * back via fetchStockOrderCosts (gated RPC). supplier_id may not exist on
 * older databases; reads retry with the base list on missing-column errors.
 */
export const STOCK_ORDER_BASE_COLUMNS = [
  'id', 'workspace_id', 'supplier', 'status', 'notes', 'expected_delivery_date',
  'sent_at', 'sent_by', 'partial_received_at', 'partial_received_by',
  'received_at', 'received_by', 'created_by', 'created_at', 'updated_at',
].join(', ')
export const STOCK_ORDER_EXTENDED_COLUMNS = `${STOCK_ORDER_BASE_COLUMNS}, supplier_id`
export const STOCK_ORDER_ITEM_COLUMNS = [
  'id', 'order_id', 'stock_item_id', 'item_name', 'quantity',
  'received_quantity', 'unit',
].join(', ')

async function selectStockOrders(buildQuery) {
  let result = await buildQuery(STOCK_ORDER_EXTENDED_COLUMNS)
  if (result.error && isMissingColumnError(result.error)) {
    result = await buildQuery(STOCK_ORDER_BASE_COLUMNS)
  }
  return result
}

/** Merge manager-only costs into raw order/item rows (no-op for staff). */
async function withOrderCosts(workspaceId, orderRows, itemsByOrderId) {
  const orderIds = (orderRows ?? []).map((order) => order.id).filter(Boolean)
  if (!orderIds.length) return { orderRows, itemsByOrderId }
  const { orderTotals, itemCosts } = await fetchStockOrderCosts(workspaceId, orderIds)
  if (!orderTotals.size && !itemCosts.size) return { orderRows, itemsByOrderId }
  return {
    orderRows: orderRows.map((order) => (
      orderTotals.has(String(order.id))
        ? { ...order, total_cost: orderTotals.get(String(order.id)) }
        : order
    )),
    itemsByOrderId: Object.fromEntries(
      Object.entries(itemsByOrderId).map(([orderId, items]) => [
        orderId,
        items.map((item) => (
          itemCosts.has(String(item.id))
            ? {
              ...item,
              cost_price: itemCosts.get(String(item.id)).costPrice,
              total_price: itemCosts.get(String(item.id)).totalPrice,
            }
            : item
        )),
      ]),
    ),
  }
}

function isTableUnavailableError(error) {
  const message = `${error?.message ?? ''}`.toLowerCase()
  const code = `${error?.code ?? ''}`
  return code === '42P01'
    || message.includes('does not exist')
    || message.includes('relation')
    || message.includes('could not find the table')
}

function mapStockOrderItem(record) {
  return {
    id: record.id,
    orderId: record.order_id ?? record.orderId ?? '',
    stockItemId: record.stock_item_id ?? record.stockItemId ?? null,
    itemName: record.item_name ?? record.itemName ?? '',
    quantity: Number(record.quantity ?? 0),
    receivedQuantity: Number(record.received_quantity ?? record.receivedQuantity ?? 0),
    unit: record.unit ?? '',
    costPrice: Number(record.cost_price ?? record.costPrice ?? 0),
    totalPrice: Number(record.total_price ?? record.totalPrice ?? 0),
  }
}

function mapStockOrder(record, items = []) {
  const rawDeliveryDate = record.expected_delivery_date ?? record.expectedDeliveryDate ?? null
  const expectedDeliveryDate = rawDeliveryDate
    ? `${rawDeliveryDate}`.slice(0, 10)
    : null

  return {
    id: record.id,
    workspaceId: record.workspace_id ?? record.workspaceId ?? '',
    supplier: record.supplier ?? '',
    supplierId: normalizeSupplierId(record.supplier_id ?? record.supplierId ?? null),
    status: normalizeStockOrderStatus(record.status),
    totalCost: Number(record.total_cost ?? record.totalCost ?? 0),
    notes: record.notes ?? '',
    expectedDeliveryDate,
    sentAt: record.sent_at ?? record.sentAt ?? null,
    sentBy: record.sent_by ?? record.sentBy ?? null,
    partialReceivedAt: record.partial_received_at ?? record.partialReceivedAt ?? null,
    partialReceivedBy: record.partial_received_by ?? record.partialReceivedBy ?? null,
    receivedAt: record.received_at ?? record.receivedAt ?? null,
    receivedBy: record.received_by ?? record.receivedBy ?? null,
    createdBy: record.created_by ?? record.createdBy ?? null,
    createdAt: record.created_at ?? record.createdAt ?? null,
    updatedAt: record.updated_at ?? record.updatedAt ?? null,
    items: items.map(mapStockOrderItem),
  }
}

export function serializeStockOrder(order, workspaceId, { supplierId = null } = {}) {
  const items = serializeDraftOrderItems(order.items)
  const totalCost = computeOrderTotalCost(items.map((item) => ({
    quantity: item.quantity,
    costPrice: item.cost_price,
    totalPrice: item.total_price,
  })))

  const supplier = `${order.supplier ?? ''}`.trim()
  const payload = {
    workspace_id: workspaceId,
    supplier,
    supplier_id: supplierId,
    status: normalizeStockOrderStatus(order.status ?? 'draft'),
    total_cost: totalCost,
    notes: `${order.notes ?? ''}`.trim(),
    created_by: order.createdBy ?? null,
  }

  const expectedDeliveryDate = order.expectedDeliveryDate ?? order.expected_delivery_date
  if (expectedDeliveryDate) {
    payload.expected_delivery_date = expectedDeliveryDate
  }

  return payload
}

async function resolveStockOrderSupplierId(workspaceId, {
  supplier = '',
  supplierId = null,
  supplier_id = null,
} = {}) {
  const supplierName = `${supplier ?? ''}`.trim()
  const explicitId = supplierId ?? supplier_id ?? null
  const fromExplicit = resolveSupplierIdForWrite({
    supplierName,
    supplierId: explicitId,
  })
  if (fromExplicit != null) return fromExplicit
  if (!supplierName) return null

  try {
    const suppliers = await getSuppliers(workspaceId)
    return resolveSupplierIdForWrite({
      supplierName,
      suppliers,
    })
  } catch (error) {
    console.warn('[stockOrderService] supplier_id resolve skipped:', error)
    return null
  }
}

async function fetchOrderItems(orderIds = []) {
  if (orderIds.length === 0) return {}

  const { data, error } = await supabase
    .from(STOCK_ORDER_ITEMS_TABLE)
    .select(STOCK_ORDER_ITEM_COLUMNS)
    .in('order_id', orderIds)
    .order('item_name', { ascending: true })

  if (error) {
    console.warn('[stockOrderService] fetchOrderItems error:', error)
    if (isTableUnavailableError(error)) return {}
    return {}
  }

  const itemsByOrderId = {}

  ;(data ?? []).forEach((record) => {
    const orderId = record.order_id ?? record.orderId
    if (!itemsByOrderId[orderId]) {
      itemsByOrderId[orderId] = []
    }
    itemsByOrderId[orderId].push(record)
  })

  return itemsByOrderId
}

function collectOrderActorIds(orders = []) {
  const ids = new Set()

  orders.forEach((order) => {
    if (order.createdBy) ids.add(order.createdBy)
    if (order.sentBy) ids.add(order.sentBy)
    if (order.partialReceivedBy) ids.add(order.partialReceivedBy)
    if (order.receivedBy) ids.add(order.receivedBy)
  })

  return Array.from(ids)
}

function enrichOrderWithAuthors(order, authorNames = {}) {
  return {
    ...order,
    createdByName: order.createdBy
      ? (authorNames[order.createdBy] ?? 'Unknown')
      : 'System',
    sentByName: order.sentBy ? (authorNames[order.sentBy] ?? 'Unknown') : null,
    partialReceivedByName: order.partialReceivedBy
      ? (authorNames[order.partialReceivedBy] ?? 'Unknown')
      : null,
    receivedByName: order.receivedBy ? (authorNames[order.receivedBy] ?? 'Unknown') : null,
  }
}

export async function getStockOrders(workspaceId) {
  const normalizedWorkspaceId = `${workspaceId ?? ''}`.trim()
  if (!normalizedWorkspaceId) return []

  const { data, error } = await selectStockOrders((columns) => supabase
    .from(STOCK_ORDERS_TABLE)
    .select(columns)
    .eq('workspace_id', normalizedWorkspaceId)
    .order('created_at', { ascending: true }))

  if (error) {
    console.warn('[stockOrderService] getStockOrders error:', error)
    if (isTableUnavailableError(error)) return []
    return []
  }

  const rawOrders = data ?? []
  const rawItemsByOrderId = await fetchOrderItems(rawOrders.map((order) => order.id))
  const { orderRows: orders, itemsByOrderId } = await withOrderCosts(
    normalizedWorkspaceId, rawOrders, rawItemsByOrderId,
  )

  return orders.map((order, index) => ({
    ...mapStockOrder(order, itemsByOrderId[order.id] ?? []),
    orderNumber: index + 1,
  }))
}

export async function getStockOrdersWithAuthors(workspaceId) {
  const orders = await getStockOrders(workspaceId)
  const authorIds = collectOrderActorIds(orders)
  const authorNames = await getMemberDisplayNamesByAuthUserIds(workspaceId, authorIds)

  return orders.map((order) => enrichOrderWithAuthors(order, authorNames))
}

export async function getStockOrderById(workspaceId, orderId) {
  const normalizedWorkspaceId = `${workspaceId ?? ''}`.trim()
  const normalizedOrderId = `${orderId ?? ''}`.trim()
  if (!normalizedWorkspaceId || !normalizedOrderId) return null

  const { data, error } = await selectStockOrders((columns) => supabase
    .from(STOCK_ORDERS_TABLE)
    .select(columns)
    .eq('workspace_id', normalizedWorkspaceId)
    .eq('id', normalizedOrderId)
    .maybeSingle())

  if (error) {
    console.warn('[stockOrderService] getStockOrderById error:', error)
    if (isTableUnavailableError(error)) return null
    return null
  }

  if (!data) return null

  const rawItemsByOrderId = await fetchOrderItems([data.id])
  const { orderRows: [orderRow], itemsByOrderId } = await withOrderCosts(
    normalizedWorkspaceId, [data], rawItemsByOrderId,
  )
  const allOrders = await getStockOrders(normalizedWorkspaceId)
  const orderNumber = allOrders.find((order) => order.id === data.id)?.orderNumber ?? 1
  const order = mapStockOrder(orderRow, itemsByOrderId[data.id] ?? [])
  const authorNames = await getMemberDisplayNamesByAuthUserIds(
    normalizedWorkspaceId,
    collectOrderActorIds([order]),
  )

  return enrichOrderWithAuthors({
    ...order,
    orderNumber,
  }, authorNames)
}

export async function createStockOrder(workspaceId, order, { createdBy = null } = {}) {
  const normalizedWorkspaceId = `${workspaceId ?? ''}`.trim()
  if (!normalizedWorkspaceId) {
    throw new Error('Workspace is required to create a stock order.')
  }

  const items = serializeDraftOrderItems(order.items)
  if (items.length === 0) {
    throw new Error('Add at least one product to create an order.')
  }

  const supplierId = await resolveStockOrderSupplierId(normalizedWorkspaceId, order)
  const payload = serializeStockOrder({ ...order, items }, normalizedWorkspaceId, { supplierId })
  payload.created_by = createdBy

  const { data, error } = await supabase
    .from(STOCK_ORDERS_TABLE)
    .insert([payload])
    .select(STOCK_ORDER_BASE_COLUMNS)
    .single()

  if (error) {
    console.error('[stockOrderService] createStockOrder error:', error)
    if (isTableUnavailableError(error)) {
      throw new Error('Stock order tables are not ready yet. Run stock_orders_schema.sql in Supabase.')
    }
    throw new Error(error.message || 'Unable to create stock order right now.')
  }

  const { error: itemsError } = await supabase
    .from(STOCK_ORDER_ITEMS_TABLE)
    .insert(items.map((item) => ({
      ...item,
      order_id: data.id,
      received_quantity: 0,
    })))

  if (itemsError) {
    console.error('[stockOrderService] createStockOrder items error:', itemsError)
    await supabase.from(STOCK_ORDERS_TABLE).delete().eq('id', data.id)
    throw new Error(itemsError.message || 'Unable to save order items right now.')
  }

  return getStockOrderById(normalizedWorkspaceId, data.id)
}

export async function createStockOrdersFromGroups(workspaceId, groups = [], { createdBy = null } = {}) {
  const createdOrders = []

  for (const group of groups) {
    const order = await createStockOrder(workspaceId, {
      supplier: group.supplier,
      supplierId: group.supplierId ?? group.supplier_id ?? null,
      notes: group.notes ?? '',
      expectedDeliveryDate: group.expectedDeliveryDate ?? null,
      status: 'draft',
      items: group.items,
    }, { createdBy })

    createdOrders.push(order)
  }

  return createdOrders
}

export async function updateStockOrderDraft(workspaceId, orderId, {
  supplier,
  notes,
  expectedDeliveryDate,
  items,
}) {
  const normalizedWorkspaceId = `${workspaceId ?? ''}`.trim()
  const normalizedOrderId = `${orderId ?? ''}`.trim()
  if (!normalizedWorkspaceId || !normalizedOrderId) {
    throw new Error('Workspace and order are required.')
  }

  const existing = await getStockOrderById(normalizedWorkspaceId, normalizedOrderId)
  if (!existing) {
    throw new Error('Order not found.')
  }

  if (existing.status !== 'draft') {
    throw new Error('Only draft orders can be edited.')
  }

  const serializedItems = serializeDraftOrderItems(items ?? existing.items)
  if (serializedItems.length === 0) {
    throw new Error('Add at least one product to keep this order.')
  }

  const totalCost = computeOrderTotalCost(serializedItems.map((item) => ({
    quantity: item.quantity,
    costPrice: item.cost_price,
    totalPrice: item.total_price,
  })))

  const nextSupplier = supplier !== undefined ? `${supplier}`.trim() : existing.supplier
  const supplierId = await resolveStockOrderSupplierId(normalizedWorkspaceId, {
    supplier: nextSupplier,
  })

  const updatePayload = {
    supplier: nextSupplier,
    supplier_id: supplierId,
    notes: notes !== undefined ? `${notes}`.trim() : existing.notes,
    total_cost: totalCost,
  }

  if (expectedDeliveryDate !== undefined) {
    updatePayload.expected_delivery_date = expectedDeliveryDate || null
  }

  const { error } = await supabase
    .from(STOCK_ORDERS_TABLE)
    .update(updatePayload)
    .eq('workspace_id', normalizedWorkspaceId)
    .eq('id', normalizedOrderId)

  if (error) {
    console.error('[stockOrderService] updateStockOrderDraft error:', error)
    throw new Error(error.message || 'Unable to update order right now.')
  }

  await supabase
    .from(STOCK_ORDER_ITEMS_TABLE)
    .delete()
    .eq('order_id', normalizedOrderId)

  const { error: itemsError } = await supabase
    .from(STOCK_ORDER_ITEMS_TABLE)
    .insert(serializedItems.map((item) => ({
      ...item,
      order_id: normalizedOrderId,
      received_quantity: 0,
    })))

  if (itemsError) {
    console.error('[stockOrderService] updateStockOrderDraft items error:', itemsError)
    throw new Error(itemsError.message || 'Unable to update order items right now.')
  }

  return getStockOrderById(normalizedWorkspaceId, normalizedOrderId)
}

export async function updateStockOrderStatus(workspaceId, orderId, nextStatus, {
  createdBy = null,
} = {}) {
  const normalizedWorkspaceId = `${workspaceId ?? ''}`.trim()
  const normalizedOrderId = `${orderId ?? ''}`.trim()
  const normalizedStatus = normalizeStockOrderStatus(nextStatus)

  if (!normalizedWorkspaceId || !normalizedOrderId) {
    throw new Error('Workspace and order are required.')
  }

  if (!VALID_STATUSES.has(normalizedStatus)) {
    throw new Error('Invalid order status.')
  }

  const existing = await getStockOrderById(normalizedWorkspaceId, normalizedOrderId)
  if (!existing) {
    throw new Error('Order not found.')
  }

  if (normalizedStatus === 'sent' && existing.status !== 'draft') {
    throw new Error('Only draft orders can be marked as sent.')
  }

  if (normalizedStatus === 'cancelled' && existing.status !== 'draft') {
    throw new Error('Only draft orders can be cancelled.')
  }

  if (normalizedStatus === 'draft' && existing.status !== 'cancelled') {
    throw new Error('Only cancelled orders can be restored.')
  }

  const updatePayload = { status: normalizedStatus }

  if (normalizedStatus === 'sent') {
    updatePayload.sent_at = new Date().toISOString()
    updatePayload.sent_by = createdBy
  }

  if (normalizedStatus === 'draft') {
    updatePayload.sent_at = null
    updatePayload.sent_by = null
  }

  const { error } = await supabase
    .from(STOCK_ORDERS_TABLE)
    .update(updatePayload)
    .eq('workspace_id', normalizedWorkspaceId)
    .eq('id', normalizedOrderId)

  if (error) {
    console.error('[stockOrderService] updateStockOrderStatus error:', error)
    throw new Error(error.message || 'Unable to update order status right now.')
  }

  return getStockOrderById(normalizedWorkspaceId, normalizedOrderId)
}

export async function receiveStockOrderPartial(workspaceId, orderId, {
  receiveItems = [], workspaceStorageId, requestId,
} = {}) {
  if (!workspaceId || !orderId || !workspaceStorageId || !requestId) {
    throw new Error('Order, destination storage and receipt request are required.')
  }
  const lines = receiveItems.filter((entry) => Number(entry.receiveNow) !== 0).map((entry) => ({
    id: entry.id, quantity: Number(entry.receiveNow), expected_received: Number(entry.expectedReceivedQuantity),
  }))
  if (!lines.length || lines.some((line) => !line.id || !Number.isFinite(line.quantity)
    || line.quantity <= 0 || !Number.isFinite(line.expected_received) || line.expected_received < 0)) {
    throw new Error('Enter valid receiving quantities and refresh the order if its received quantities are missing.')
  }
  const { data, error } = await supabase.rpc('receive_stock_order', {
    p_workspace_id: workspaceId, p_order_id: orderId, p_workspace_storage_id: workspaceStorageId,
    p_request_id: requestId, p_lines: lines,
  })
  if (error) {
    const message = `${error.message ?? ''}`
    if (message.includes('stale_quantity') || message.includes('exceeds_remaining')) {
      throw new Error('This order has changed. Refresh it and check the remaining quantities before receiving.')
    }
    if (message.includes('balance_reconciliation_required')) {
      throw new Error('Stock totals and storage balances do not match. Reconcile the product balances before receiving.')
    }
    if (message.includes('storage_unavailable')) throw new Error('Choose an active destination storage in this workspace.')
    if (message.includes('product_unavailable')) throw new Error('A product is missing or inactive. Review this order before receiving.')
    if (error.code === 'PGRST202' || error.code === '42883') throw new Error('Receiving is not ready. Apply the order receiving database update.')
    throw new Error(message || 'Unable to confirm delivery. Retry the same submission or refresh to check its status.')
  }
  if (!data?.order || !Array.isArray(data.order.items)) throw new Error('Delivery response could not be verified. Retry the same submission.')
  return mapStockOrder(data.order, data.order.items)
}

export async function deleteStockOrder(workspaceId, orderId) {
  const normalizedWorkspaceId = `${workspaceId ?? ''}`.trim()
  const normalizedOrderId = `${orderId ?? ''}`.trim()
  if (!normalizedWorkspaceId || !normalizedOrderId) {
    throw new Error('Workspace and order are required.')
  }

  const existing = await getStockOrderById(normalizedWorkspaceId, normalizedOrderId)
  if (!existing) return

  if (existing.status !== 'draft') {
    throw new Error('Only draft orders can be deleted.')
  }

  const { error } = await supabase
    .from(STOCK_ORDERS_TABLE)
    .delete()
    .eq('workspace_id', normalizedWorkspaceId)
    .eq('id', normalizedOrderId)

  if (error) {
    console.error('[stockOrderService] deleteStockOrder error:', error)
    throw new Error(error.message || 'Unable to delete order right now.')
  }
}
