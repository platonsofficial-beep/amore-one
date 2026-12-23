import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { localeTag, t } from '../../i18n/i18n'
import { fillEquation, firstLowBackStorageId, parseStockQuantity } from '../../lib/stockNewMovements'
import {
  createNewStockOrder, fetchNewStockHome, getNewOrderProposal, getNewStockHistory,
  newStockRequestId, receiveNewStock, recordNewBreakage, transferNewStock, uploadNewStockInvoicePhoto,
} from '../../services/stockNewMovementService'
import './newStock.css'

function friendlyError(error) {
  const message = `${error?.message || error || ''}`
  if (/forbidden|42501|permission|row-level security/i.test(message)) return t('You do not have access to this stock area. Ask the owner.')
  if (/fill_over_target/i.test(message)) return t('That quantity does not fit the fill target. Check what you took.')
  if (/fill_target_missing/i.test(message)) return t('This storage has no fill target for that product. Use partial fill or just add them.')
  if (/internet|connection|network|fetch/i.test(message)) return message
  if (/^[a-z0-9_ -]+$/i.test(message) && message.includes('_')) return t('Something did not save. Check the details and try again.')
  return message || t('Something did not save. Check the details and try again.')
}

function formatQuantity(value) {
  return new Intl.NumberFormat(localeTag(), { maximumFractionDigits: 3 }).format(Number(value || 0))
}

export function NewStockView({
  workspaceId, orders = [], isOwner = false, canManage = false, canReceive = false,
  onBackToOld, onOrdersChanged, isSaving = false,
}) {
  const [tab, setTab] = useState('storages')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState({})
  const [selectedStorage, setSelectedStorage] = useState('')
  const [transfer, setTransfer] = useState({ itemId: '', sourceId: '', destinationId: '', quantity: '', mode: 'fill' })
  const [proposal, setProposal] = useState([])
  const [history, setHistory] = useState([])
  const [historySearch, setHistorySearch] = useState('')
  const [historyStorage, setHistoryStorage] = useState('')
  const [historyDay, setHistoryDay] = useState('')
  const requestsRef = useRef(new Map())

  const load = useCallback(async () => {
    if (!workspaceId) return
    setLoading(true)
    try { setData(await fetchNewStockHome(workspaceId)) } catch (e) { setNotice(friendlyError(e)) } finally { setLoading(false) }
  }, [workspaceId])
  useEffect(() => { load() }, [load])

  const effectiveCanReceive = isOwner || canManage || canReceive || Boolean(data?.canReceive)
  const tabs = [
    ['storages', 'Storages'],
    ...(canManage || effectiveCanReceive ? [['orders', 'Orders']] : []),
    ['transfer', 'Transfer'], ['history', 'History'],
  ]
  useEffect(() => {
    if (tab === 'orders' && !canManage && !effectiveCanReceive) setTab('storages')
  }, [tab, canManage, effectiveCanReceive])

  const itemById = useMemo(() => new Map((data?.items || []).map((i) => [i.id, i])), [data])
  const deptById = useMemo(() => new Map((data?.departments || []).map((d) => [d.id, d.name])), [data])
  const balance = useCallback((itemId, storageId) => Number(
    data?.balances.find((b) => b.stock_item_id === itemId && b.workspace_storage_id === storageId)?.quantity || 0,
  ), [data])
  const target = useCallback((itemId, storageId) => {
    const row = data?.pars.find((p) => p.stock_item_id === itemId && p.workspace_storage_id === storageId)
    return row ? Number(row.par_quantity) : null
  }, [data])
  const service = (data?.storages || []).filter((s) => s.stock_position !== 'back' && !s.is_supply)
  const back = (data?.storages || []).filter((s) => s.stock_position === 'back' || s.is_supply)
  const low = back.flatMap((s) => (data?.pars || [])
    .filter((p) => p.workspace_storage_id === s.id && (!p.target_kind || p.target_kind === 'order')
      && Number(p.par_quantity) > balance(p.stock_item_id, s.id))
    .map((p) => ({ storage: s, par: p, missing: Number(p.par_quantity) - balance(p.stock_item_id, s.id) })))
  const soonExpiries = (data?.expiries || []).filter((e) => {
    const days = (new Date(`${e.expiry_date}T12:00:00`) - new Date()) / 86400000
    return days <= 30
  })

  function requestIdFor(key) {
    if (!requestsRef.current.has(key)) requestsRef.current.set(key, newStockRequestId())
    return requestsRef.current.get(key)
  }

  async function run(key, action, success, after) {
    if (busy) return
    setBusy(true); setNotice('')
    try {
      await action(requestIdFor(key))
      requestsRef.current.delete(key)
      setNotice(success)
      await load()
      if (after) await after()
      if (onOrdersChanged) await onOrdersChanged()
    } catch (e) { setNotice(friendlyError(e)) } finally { setBusy(false) }
  }

  const equation = fillEquation({ target: target(transfer.itemId, transfer.destinationId), taken: transfer.quantity })

  async function openOrders(storageId) {
    const nextStorage = storageId || selectedStorage || firstLowBackStorageId(low, back)
    setSelectedStorage(nextStorage); setTab('orders')
    if (!nextStorage || !canManage) { setProposal([]); return }
    try {
      const rows = await getNewOrderProposal({ workspaceId, storageId: nextStorage })
      setProposal((rows || []).map((r) => ({ ...r, orderedQuantity: r.proposed_quantity })))
    } catch (e) { setNotice(friendlyError(e)) }
  }

  async function openHistory(storageId = historyStorage, day = historyDay) {
    setTab('history')
    try {
      setHistory(await getNewStockHistory({
        workspaceId, storageId: storageId || null, day: day || null,
      }) || [])
    } catch (e) { setNotice(friendlyError(e)) }
  }

  const query = search.trim().toLocaleLowerCase()
  const storageCard = (storage) => {
    let rows = (data?.balances || []).filter((b) => b.workspace_storage_id === storage.id)
      .sort((a, b) => (itemById.get(a.stock_item_id)?.name || '').localeCompare(itemById.get(b.stock_item_id)?.name || ''))
    if (query) {
      const storageMatches = storage.name.toLocaleLowerCase().includes(query)
      if (!storageMatches) rows = rows.filter((b) => (itemById.get(b.stock_item_id)?.name || '').toLocaleLowerCase().includes(query))
      if (!storageMatches && !rows.length) return null
    }
    const lowHere = low.filter((x) => x.storage.id === storage.id).length
    const isExpanded = expanded[storage.id] || Boolean(query)
    const visible = isExpanded ? rows : rows.slice(0, 8)
    return (
      <article key={storage.id} className="new-stock-card">
        <div className="new-stock-card-head">
          <div><h3>{storage.name}</h3><small>{deptById.get(storage.department_id) || ''}</small></div>
          {lowHere ? <span className="new-stock-badge">{t('Low at the back')}</span> : null}
        </div>
        <div className="new-stock-rows">
          {visible.map((b) => {
            const expiry = (data?.expiries || []).find((e) => e.stock_item_id === b.stock_item_id && e.workspace_storage_id === storage.id)
            return (
              <div key={`${b.stock_item_id}-${b.workspace_storage_id}`} className="new-stock-row">
                <span>{itemById.get(b.stock_item_id)?.name || ''}
                  {expiry ? <small className="new-stock-expiry"> {t('expires')} {new Date(`${expiry.expiry_date}T12:00:00`).toLocaleDateString(localeTag())}</small> : null}
                </span>
                <strong>{formatQuantity(b.quantity)}{target(b.stock_item_id, storage.id) != null ? ` / ${formatQuantity(target(b.stock_item_id, storage.id))}` : ''}</strong>
              </div>
            )
          })}
          {!rows.length ? <p>{t('Nothing here yet.')}</p> : null}
        </div>
        {rows.length > 8 && !query ? (
          <button type="button" className="ghost-btn new-stock-show-all"
            onClick={() => setExpanded((v) => ({ ...v, [storage.id]: !isExpanded }))}>
            {isExpanded ? t('Show less') : `${t('Show all')} (${rows.length})`}
          </button>
        ) : null}
        <div className="new-stock-actions">
          <button type="button" className="ghost-btn" onClick={() => {
            setTransfer((v) => ({ ...v, destinationId: storage.id })); setTab('transfer')
          }}>{t('Fill it')}</button>
          {canManage && back.some(function (s) { return s.id === storage.id }) ? (
            <button type="button" className="primary-btn" onClick={() => openOrders(storage.id)}>{t('Order')}</button>
          ) : null}
        </div>
      </article>
    )
  }

  const proposalBySupplier = useMemo(() => {
    const groups = new Map()
    proposal.forEach((line, index) => {
      const supplier = line.supplier || t('No supplier')
      if (!groups.has(supplier)) groups.set(supplier, [])
      groups.get(supplier).push({ ...line, index })
    })
    return [...groups.entries()]
  }, [proposal])

  const discrepancyNames = (data?.discrepancies || []).map(function (d) { return itemById.get(d.stock_item_id)?.name || '' }).filter(Boolean).join(', ')
  const filteredHistory = history.filter((m) => {
    if (!historySearch.trim()) return true
    const q = historySearch.trim().toLocaleLowerCase()
    return [m.created_by_name, m.item_name, m.source_name, m.destination_name, m.note]
      .some((v) => `${v || ''}`.toLocaleLowerCase().includes(q))
  })
  const historyType = (type) => t({
    transfer_in: 'Transfer in', transfer_out: 'Transfer out', receive: 'Received',
    stock_count: 'Count', adjustment: 'Adjustment', usage: 'Usage',
  }[type] || 'Movement history')

  return (
    <section className="new-stock">
      <header className="new-stock-header">
        <div><p className="eyebrow">{t('Stock')}</p><h2>{t('Your storages')}</h2>
          <p>{t('Tap a storage to see what is inside.')}</p></div>
        {isOwner ? <button type="button" className="ghost-btn" disabled={isSaving} onClick={onBackToOld}>{t('Back to old stock')}</button> : null}
      </header>
      {canManage && low.length ? (
        <button type="button" className="new-stock-alert" onClick={function () { openOrders(low[0].storage.id) }}>
          <strong>{low.length} {t('products are running out at the back — time to order')}</strong>
          <span>{t('Tap to see what you need to order')}</span>
        </button>
      ) : null}
      {soonExpiries.length ? (
        <div className="new-stock-alert">
          <strong>{t('Expires soon')}</strong>
          <span>{soonExpiries.slice(0, 3).map((e) => `${itemById.get(e.stock_item_id)?.name || ''} · ${new Date(`${e.expiry_date}T12:00:00`).toLocaleDateString(localeTag())}`).join(' · ')}</span>
        </div>
      ) : null}
      {data?.discrepancies?.length ? (
        <div className="new-stock-alert is-red"><strong>{t('Something does not agree at the back, check it')}</strong>
          <span>{discrepancyNames}</span></div>
      ) : null}
      {notice ? <p className="new-stock-notice" role="status">{notice}</p> : null}
      {loading && !data ? <p className="new-stock-notice">{t('Loading stock…')}</p> : null}
      <nav className="new-stock-tabs" aria-label={t('Stock')} style={{ '--new-stock-tab-count': tabs.length }}>
        {tabs.map(([id, label]) => (
          <button key={id} type="button" className={tab === id ? 'is-active' : ''}
            onClick={() => {
              if (id === 'history') openHistory()
              else if (id === 'orders') openOrders()
              else setTab(id)
            }}>{t(label)}</button>
        ))}
      </nav>

      {tab === 'storages' ? (
        <>
          <label className="new-stock-search">{t('Search storages and products')}
            <input value={search} onChange={function (e) { setSearch(e.target.value) }} />
          </label>
          <h3 className="new-stock-group">{t('Service storages')}</h3>
          <div className="new-stock-grid">{service.map(storageCard)}</div>
          <h3 className="new-stock-group">{t('Back storages')}</h3>
          <div className="new-stock-grid">{back.map(storageCard)}</div>
        </>
      ) : null}

      {tab === 'transfer' ? (
        <form className="new-stock-form" onSubmit={(e) => {
          e.preventDefault()
          const key = `transfer:${JSON.stringify(transfer)}`
          run(key, (requestId) => transferNewStock({
            requestId, workspaceId, stockItemId: transfer.itemId,
            sourceStorageId: transfer.sourceId, destinationStorageId: transfer.destinationId,
            quantity: transfer.quantity, mode: transfer.mode,
          }), t('Done.'))
        }}>
          <h3>{t('Fill from the back')}</h3>
          <p>{t('You count the shelves. Write what you took.')}</p>
          <label>{t('Product')}<select required value={transfer.itemId} onChange={(e) => setTransfer({ ...transfer, itemId: e.target.value })}>
            <option value="" />{(data?.items || []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
          <label>{t('From')}<select required value={transfer.sourceId} onChange={(e) => setTransfer({ ...transfer, sourceId: e.target.value })}>
            <option value="" />{(data?.storages || []).filter(function (s) { return s.id !== transfer.destinationId }).map(function (s) { return ( <option key={s.id} value={s.id}>{s.name}</option>) })}</select></label>
          <label>{t('To')}<select required value={transfer.destinationId} onChange={(e) => setTransfer({ ...transfer, destinationId: e.target.value })}>
            <option value="" />{(data?.storages || []).filter(function (s) { return s.id !== transfer.sourceId }).map(function (s) { return ( <option key={s.id} value={s.id}>{s.name}</option>) })}</select></label>
          <label>{t('How many did you take?')}<input required inputMode="decimal" value={transfer.quantity}
            onChange={(e) => setTransfer({ ...transfer, quantity: e.target.value })} /></label>
          <label>{t('How?')}<select value={transfer.mode} onChange={(e) => setTransfer({ ...transfer, mode: e.target.value })}>
            <option value="fill">{t('Fill to target')}</option>
            <option value="partial">{t('Partial fill')}</option>
            <option value="add">{t('Just add them')}</option>
          </select></label>
          {transfer.mode === 'fill' && equation ? (
            <p className="new-stock-equation">{t('Target')} {formatQuantity(equation.target)} · {t('You take')} {formatQuantity(equation.taken)} · {t('So you had')} {formatQuantity(equation.had)} · {t('After filling')} {formatQuantity(equation.after)}</p>
          ) : null}
          {transfer.mode === 'fill' && transfer.itemId && transfer.destinationId && target(transfer.itemId, transfer.destinationId) == null ? (
            <p className="new-stock-notice">{t('This storage has no fill target for that product. Use partial fill or just add them.')}</p>
          ) : null}
          <button type="submit" className="primary-btn" disabled={busy}>{t('Pass them over')}</button>
          <hr />
          <h3>{t('Breakage')}</h3>
          <BreakageForm data={data} busy={busy} onSubmit={(values) => {
            const key = `breakage:${JSON.stringify(values)}`
            run(key, (requestId) => recordNewBreakage({ requestId, workspaceId, ...values }), t('Written in history.'))
          }} />
        </form>
      ) : null}

      {tab === 'orders' ? (
        <div className="new-stock-form">
          <h3>{t('Orders')}</h3>
          <p>{t('Whatever fell below the limit, you see it here, ready for you to order it.')}</p>
          <label>{t('Back storage')}<select value={selectedStorage} onChange={function (e) { openOrders(e.target.value) }}>
            <option value="" />{back.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          {canManage ? proposalBySupplier.map(([supplier, lines]) => (
            <div key={supplier} className="new-stock-supplier">
              <h4>{supplier}</h4>
              {lines.map((line) => (
                <div key={line.stock_item_id} className="new-stock-row">
                  <span>{line.name}<small> {t('recorded')} {formatQuantity(line.recorded)} · {t('target')} {formatQuantity(line.target)}
                    {Number(line.incoming) > 0 ? ` · ${t('already coming')} ${formatQuantity(line.incoming)}` : ''} · {t('missing')} {formatQuantity(line.missing)}</small></span>
                  <input aria-label={line.name} inputMode="decimal" value={line.orderedQuantity}
                    onChange={(e) => setProposal(proposal.map((x, i) => i === line.index ? { ...x, orderedQuantity: e.target.value } : x))} />
                </div>
              ))}
              <button type="button" className="primary-btn" disabled={busy || !lines.some((l) => parseStockQuantity(l.orderedQuantity))}
                onClick={() => {
                  const validLines = lines.filter((l) => parseStockQuantity(l.orderedQuantity))
                  const key = `order:${selectedStorage}:${supplier}:${JSON.stringify(validLines.map((l) => [l.stock_item_id, l.orderedQuantity]))}`
                  run(key, (requestId) => createNewStockOrder({
                    requestId, workspaceId, destinationStorageId: selectedStorage,
                    supplier: supplier === t('No supplier') ? '' : supplier, lines: validLines, send: true,
                  }), t('Order sent.'), function () { return openOrders(selectedStorage) })
                }}>{t('Order from')} {supplier}</button>
            </div>
          )) : null}
          {canManage && !proposal.length ? <p>{t('Nothing to order here.')}</p> : null}
          {effectiveCanReceive ? (
            <ReceiveForm data={data} orders={orders} busy={busy} selectedStorage={selectedStorage}
              onSubmit={(values) => {
                const key = `receive:${JSON.stringify({ ...values, invoiceFile: values.invoiceFile?.name || '' })}`
                run(key, async (requestId) => receiveNewStock({
                  requestId, workspaceId, destinationStorageId: values.destinationStorageId || selectedStorage, ...values,
                  invoiceStoragePath: await uploadNewStockInvoicePhoto({ workspaceId, orderId: values.orderId, file: values.invoiceFile }),
                }), t('Passed into the back storage.'), function () { return openOrders(selectedStorage) })
              }} />
          ) : null}
        </div>
      ) : null}

      {tab === 'history' ? (
        <div className="new-stock-form"><h3>{t('Movement history')}</h3>
          <div className="new-stock-history-filters">
            <label>{t('Search history')}<input value={historySearch} onChange={function (e) { setHistorySearch(e.target.value) }} /></label>
            <label>{t('Storage')}<select value={historyStorage} onChange={(e) => { setHistoryStorage(e.target.value); openHistory(e.target.value, historyDay) }}>
              <option value="">{t('All storages')}</option>
              {(data?.storages || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            <label>{t('Day')}<input type="date" value={historyDay} onChange={(e) => { setHistoryDay(e.target.value); openHistory(historyStorage, e.target.value) }} /></label>
          </div>
          {filteredHistory.map((m) => (
            <div key={m.id} className="new-stock-row new-stock-history-row">
              <span>{historyType(m.type)} · {m.created_by_name || ''} · {m.item_name} · {formatQuantity(m.quantity)}
                <small> {m.source_name || ''}{m.destination_name ? ` → ${m.destination_name}` : ''}</small></span>
              <time>{new Date(m.created_at).toLocaleString(localeTag())}</time>
            </div>
          ))}
          {!filteredHistory.length ? <p>{t('No movements yet.')}</p> : null}
        </div>
      ) : null}
    </section>
  )
}

function BreakageForm({ data, busy, onSubmit }) {
  const [values, setValues] = useState({ stockItemId: '', storageId: '', quantity: '', reason: '' })
  const valid = values.stockItemId && values.storageId && parseStockQuantity(values.quantity) && values.reason.trim()
  return (
    <div>
      <label>{t('Product')}<select value={values.stockItemId} onChange={(e) => setValues({ ...values, stockItemId: e.target.value })}>
        <option value="" />{(data?.items || []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
      <label>{t('Storage')}<select value={values.storageId} onChange={(e) => setValues({ ...values, storageId: e.target.value })}>
        <option value="" />{(data?.storages || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label>{t('Quantity')}<input inputMode="decimal" value={values.quantity} onChange={(e) => setValues({ ...values, quantity: e.target.value })} /></label>
      <label>{t('Reason')}<input value={values.reason} onChange={(e) => setValues({ ...values, reason: e.target.value })} /></label>
      <button type="button" className="ghost-btn" disabled={busy || !valid} onClick={() => onSubmit(values)}>{t('Write breakage')}</button>
    </div>
  )
}

function ReceiveForm({ data, orders = [], busy, selectedStorage, onSubmit }) {
  const [values, setValues] = useState({ orderId: '', orderItemId: '', stockItemId: '', quantity: '', expiryDate: '', invoiceFile: null })
  const order = orders.find((o) => o.id === values.orderId) || null
  const valid = values.orderId && (values.orderItemId || values.stockItemId) && parseStockQuantity(values.quantity)
  const preview = values.invoiceFile ? URL.createObjectURL(values.invoiceFile) : ''
  return (
    <div><hr /><h3>{t('It arrived — pass it in')}</h3>
      <p>{t('Photograph the invoice, check what really arrived, then pass it in.')}</p>
      <label>{t('Order')}<select value={values.orderId} onChange={(e) => setValues({ ...values, orderId: e.target.value, orderItemId: '' })}>
        <option value="" />{orders.filter(function (o) { return o.status === 'sent' }).map(function (o) { return (
          <option key={o.id} value={o.id}>{o.supplier || o.id}</option>) })}</select></label>
      <label>{t('Order line')}<select value={values.orderItemId} onChange={(e) => setValues({ ...values, orderItemId: e.target.value, stockItemId: '' })}>
        <option value="" />{(order?.items || []).map((i) => (
          <option key={i.id} value={i.id}>{i.itemName} · {formatQuantity(i.receivedQuantity)}/{formatQuantity(i.quantity)}</option>))}</select></label>
      <label>{t('Different product instead?')}<select value={values.stockItemId} onChange={(e) => setValues({ ...values, stockItemId: e.target.value, orderItemId: '' })}>
        <option value="" />{(data?.items || []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
      <label>{t('What really arrived?')}<input inputMode="decimal" value={values.quantity} onChange={(e) => setValues({ ...values, quantity: e.target.value })} /></label>
      <label>{t('Expiry date')}<input type="date" value={values.expiryDate} onChange={(e) => setValues({ ...values, expiryDate: e.target.value })} /></label>
      <label>{t('Invoice photo')}<input type="file" accept="image/*" capture="environment"
        onChange={(e) => setValues({ ...values, invoiceFile: e.target.files?.[0] || null })} /></label>
      {preview ? <img className="new-stock-invoice-preview" src={preview} alt={t('Invoice photo')} /> : null}
      {!valid ? <p>{t('Choose an order, a line and how much really arrived.')}</p> : null}
      <button type="button" className="primary-btn" disabled={busy || !valid} onClick={() => onSubmit({
        orderId: values.orderId, invoiceFile: values.invoiceFile,
        destinationStorageId: order?.destination_storage_id || order?.destinationStorageId || selectedStorage,
        lines: [{ orderItemId: values.orderItemId || null, stockItemId: values.stockItemId || null,
          quantity: values.quantity, expiryDate: values.expiryDate || null }],
      })}>{t('Pass them into the back storage')}</button>
    </div>
  )
}
