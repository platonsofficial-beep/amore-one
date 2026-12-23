import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { t } from '../../i18n/i18n'
import { fillEquation, firstLowBackStorageId } from '../../lib/stockNewMovements'
import {
  createNewStockOrder, fetchNewStockHome, getNewOrderProposal, getNewStockHistory,
  newStockRequestId, receiveNewStock, recordNewBreakage, transferNewStock, uploadNewStockInvoicePhoto,
} from '../../services/stockNewMovementService'
import './newStock.css'

const tabs = [
  ['storages', 'Storages'], ['orders', 'Orders'], ['transfer', 'Transfer'], ['history', 'History'],
]

export function NewStockView({ workspaceId, orders = [], isOwner = false, onBackToOld, isSaving = false }) {
  const [tab, setTab] = useState('storages')
  const [data, setData] = useState(null)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [selectedStorage, setSelectedStorage] = useState('')
  const [transfer, setTransfer] = useState({ itemId: '', sourceId: '', destinationId: '', quantity: '', mode: 'fill' })
  const [proposal, setProposal] = useState([])
  const [history, setHistory] = useState([])
  const requestRef = useRef(newStockRequestId())

  const load = useCallback(async () => {
    if (!workspaceId) return
    try { setData(await fetchNewStockHome(workspaceId)) } catch (e) { setNotice(e.message) }
  }, [workspaceId])
  useEffect(() => { load() }, [load])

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
    .filter((p) => p.workspace_storage_id === s.id && Number(p.par_quantity) > balance(p.stock_item_id, s.id))
    .map((p) => ({ storage: s, par: p, missing: Number(p.par_quantity) - balance(p.stock_item_id, s.id) })))

  async function run(action, success) {
    if (busy) return
    setBusy(true); setNotice('')
    try { await action(); requestRef.current = newStockRequestId(); setNotice(success); await load() }
    catch (e) { setNotice(e.message) } finally { setBusy(false) }
  }

  const equation = fillEquation({
    target: target(transfer.itemId, transfer.destinationId), taken: transfer.quantity,
  })

  async function openOrders(storageId) {
    setSelectedStorage(storageId); setTab('orders')
    try {
      const rows = await getNewOrderProposal({ workspaceId, storageId })
      setProposal((rows || []).map((r) => ({ ...r, orderedQuantity: r.proposed_quantity })))
    } catch (e) { setNotice(e.message) }
  }

  async function openHistory() {
    setTab('history')
    try { setHistory(await getNewStockHistory({ workspaceId }) || []) } catch (e) { setNotice(e.message) }
  }

  const storageCard = (storage) => {
    const rows = (data?.balances || []).filter((b) => b.workspace_storage_id === storage.id)
    const lowHere = low.filter(function (x) { return x.storage.id === storage.id }).length
    return (
      <article key={storage.id} className="new-stock-card">
        <div className="new-stock-card-head">
          <div><h3>{storage.name}</h3><small>{deptById.get(storage.department_id) || ''}</small></div>
          {lowHere ? <span className="new-stock-badge">{t('Low at the back')}</span> : null}
        </div>
        <div className="new-stock-rows">
          {rows.slice(0, 8).map((b) => (
            <div key={`${b.stock_item_id}-${b.workspace_storage_id}`} className="new-stock-row">
              <span>{itemById.get(b.stock_item_id)?.name || ''}</span>
              <strong>{Number(b.quantity)}{target(b.stock_item_id, storage.id) != null ? ` / ${target(b.stock_item_id, storage.id)}` : ''}</strong>
            </div>
          ))}
          {!rows.length ? <p>{t('Nothing here yet.')}</p> : null}
        </div>
        <div className="new-stock-actions">
          <button type="button" className="ghost-btn" onClick={() => {
            setTransfer((v) => ({ ...v, destinationId: storage.id })); setTab('transfer')
          }}>{t('Fill it')}</button>
          {back.some(function (s) { return s.id === storage.id }) ? (<>
            <button type="button" className="primary-btn" onClick={() => openOrders(storage.id)}>{t('Order')}</button></>) : null}
        </div>
      </article>
    )
  }

  return (
    <section className="new-stock">
      <header className="new-stock-header">
        <div><p className="eyebrow">{t('Stock')}</p><h2>{t('Your storages')}</h2>
          <p>{t('Tap a storage to see what is inside.')}</p></div>
        {isOwner ? <button type="button" className="ghost-btn" disabled={isSaving} onClick={onBackToOld}>{t('Back to old stock')}</button> : null}
      </header>
      {low.length ? (
        <button type="button" className="new-stock-alert" onClick={() => { openOrders(low[0].storage.id) }}>
          <strong>{low.length} {t('products are running out at the back — time to order')}</strong>
          <span>{t('Tap to see what you need to order')}</span>
        </button>
      ) : null}
      {data?.discrepancies?.length ? (
        <div className="new-stock-alert is-red"><strong>{t('Something does not agree at the back, check it')}</strong>
          <span>{data.discrepancies.length}</span></div>
      ) : null}
      {notice ? <p className="new-stock-notice" role="status">{notice}</p> : null}
      <nav className="new-stock-tabs" aria-label={t('Stock')}>
        {tabs.map(([id, label]) => (
          <button key={id} type="button" className={tab === id ? 'is-active' : ''}
            onClick={() => {
              if (id === 'history') openHistory()
              else if (id === 'orders') openOrders(selectedStorage || firstLowBackStorageId(low, back))
              else setTab(id)
            }}>{t(label)}</button>
        ))}
      </nav>

      {tab === 'storages' ? (
        <>
          <h3 className="new-stock-group">{t('Service storages')}</h3>
          <div className="new-stock-grid">{service.map(storageCard)}</div>
          <h3 className="new-stock-group">{t('Back storages')}</h3>
          <div className="new-stock-grid">{back.map(storageCard)}</div>
        </>
      ) : null}

      {tab === 'transfer' ? (
        <form className="new-stock-form" onSubmit={(e) => {
          e.preventDefault()
          run(() => transferNewStock({
            requestId: requestRef.current, workspaceId, stockItemId: transfer.itemId,
            sourceStorageId: transfer.sourceId, destinationStorageId: transfer.destinationId,
            quantity: transfer.quantity, mode: transfer.mode,
          }), t('Done.'))
        }}>
          <h3>{t('Fill from the back')}</h3>
          <p>{t('You count the shelves. Write what you took.')}</p>
          <label>{t('Product')}<select required value={transfer.itemId} onChange={(e) => setTransfer({ ...transfer, itemId: e.target.value })}>
            <option value="" />{(data?.items || []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
          <label>{t('From')}<select required value={transfer.sourceId} onChange={(e) => setTransfer({ ...transfer, sourceId: e.target.value })}>
            <option value="" />{back.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label>{t('To')}<select required value={transfer.destinationId} onChange={(e) => setTransfer({ ...transfer, destinationId: e.target.value })}>
            <option value="" />{service.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label>{t('How many did you take?')}<input required inputMode="decimal" value={transfer.quantity}
            onChange={(e) => setTransfer({ ...transfer, quantity: e.target.value })} /></label>
          <label>{t('How?')}<select value={transfer.mode} onChange={(e) => setTransfer({ ...transfer, mode: e.target.value })}>
            <option value="fill">{t('Fill to target')}</option>
            <option value="partial">{t('Partial fill')}</option>
            <option value="add">{t('Just add them')}</option>
          </select></label>
          {transfer.mode === 'fill' && equation ? (
            <p className="new-stock-equation">{t('Target')} {equation.target} · {t('You take')} {equation.taken} · {t('So you had')} {equation.had} · {t('After filling')} {equation.after}</p>
          ) : null}
          <button type="submit" className="primary-btn" disabled={busy}>{t('Pass them over')}</button>
          <hr />
          <h3>{t('Breakage')}</h3>
          <BreakageForm data={data} busy={busy} onSubmit={(values) => run(() => recordNewBreakage({
            requestId: requestRef.current, workspaceId, ...values,
          }), t('Written in history.'))} />
        </form>
      ) : null}

      {tab === 'orders' ? (
        <div className="new-stock-form">
          <h3>{t('Orders')}</h3>
          <p>{t('Whatever fell below the limit, you see it here, ready for you to order it.')}</p>
          <label>{t('Back storage')}<select value={selectedStorage} onChange={(e) => { openOrders(e.target.value) }}>
            <option value="" />{back.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          {proposal.map((line, index) => (
            <div key={line.stock_item_id} className="new-stock-row">
              <span>{line.name}<small> {t('missing')} {Number(line.missing)}</small></span>
              <input aria-label={line.name} inputMode="decimal" value={line.orderedQuantity}
                onChange={(e) => setProposal(proposal.map((x, i) => i === index ? { ...x, orderedQuantity: e.target.value } : x))} />
            </div>
          ))}
          {proposal.length ? (
            <button type="button" className="primary-btn" disabled={busy} onClick={() => run(
              () => createNewStockOrder({
                requestId: requestRef.current, workspaceId, destinationStorageId: selectedStorage,
                supplier: proposal[0]?.supplier || '', lines: proposal, send: true,
              }), t('Order sent.'),
            )}>{t('I sent it')}</button>
          ) : <p>{t('Nothing to order here.')}</p>}
          <ReceiveForm data={data} orders={orders} busy={busy} onSubmit={(values) => run(async () => receiveNewStock({
            requestId: requestRef.current, workspaceId, destinationStorageId: selectedStorage, ...values,
            invoiceStoragePath: await uploadNewStockInvoicePhoto({ workspaceId, orderId: values.orderId, file: values.invoiceFile }),
          }), t('Passed into the back storage.'))} />
        </div>
      ) : null}

      {tab === 'history' ? (
        <div className="new-stock-form"><h3>{t('Movement history')}</h3>
          {history.map((m) => (
            <div key={m.id} className="new-stock-row">
              <span>{m.created_by_name || ''} · {m.item_name} · {Number(m.quantity)}
                <small> {m.source_name || ''}{m.destination_name ? ` → ${m.destination_name}` : ''}</small></span>
              <time>{new Date(m.created_at).toLocaleString()}</time>
            </div>
          ))}
          {!history.length ? <p>{t('No movements yet.')}</p> : null}
        </div>
      ) : null}
    </section>
  )
}

function BreakageForm({ data, busy, onSubmit }) {
  const [values, setValues] = useState({ stockItemId: '', storageId: '', quantity: '', reason: '' })
  return (
    <div>
      <label>{t('Product')}<select value={values.stockItemId} onChange={(e) => setValues({ ...values, stockItemId: e.target.value })}>
        <option value="" />{(data?.items || []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
      <label>{t('Storage')}<select value={values.storageId} onChange={(e) => setValues({ ...values, storageId: e.target.value })}>
        <option value="" />{(data?.storages || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label>{t('Quantity')}<input inputMode="decimal" value={values.quantity} onChange={(e) => setValues({ ...values, quantity: e.target.value })} /></label>
      <label>{t('Reason')}<input value={values.reason} onChange={(e) => setValues({ ...values, reason: e.target.value })} /></label>
      <button type="button" className="ghost-btn" disabled={busy} onClick={() => onSubmit(values)}>{t('Write breakage')}</button>
    </div>
  )
}

function ReceiveForm({ data, orders = [], busy, onSubmit }) {
  const [values, setValues] = useState({ orderId: '', orderItemId: '', stockItemId: '', quantity: '', expiryDate: '', invoiceFile: null })
  const order = orders.find(function (o) { return o.id === values.orderId }) || null
  return (
    <div><hr /><h3>{t('It arrived — pass it in')}</h3>
      <p>{t('Photograph the invoice, check what really arrived, then pass it in.')}</p>
      <label>{t('Order')}<select value={values.orderId} onChange={(e) => setValues({ ...values, orderId: e.target.value, orderItemId: '' })}>
        <option value="" />{orders.filter((o) => o.status === 'sent').map((o) => { return (
          <option key={o.id} value={o.id}>{o.supplier || o.id}</option>) })}</select></label>
      <label>{t('Order line')}<select value={values.orderItemId} onChange={(e) => setValues({ ...values, orderItemId: e.target.value })}>
        <option value="" />{(order?.items || []).map((i) => (
          <option key={i.id} value={i.id}>{i.itemName} · {Number(i.receivedQuantity)}/{Number(i.quantity)}</option>))}</select></label>
      <label>{t('Different product instead?')}<select value={values.stockItemId} onChange={(e) => setValues({ ...values, stockItemId: e.target.value })}>
        <option value="" />{(data?.items || []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
      <label>{t('What really arrived?')}<input inputMode="decimal" value={values.quantity} onChange={(e) => setValues({ ...values, quantity: e.target.value })} /></label>
      <label>{t('Expiry date')}<input type="date" value={values.expiryDate} onChange={(e) => setValues({ ...values, expiryDate: e.target.value })} /></label>
      <label>{t('Invoice photo')}<input type="file" accept="image/*" capture="environment"
        onChange={(e) => setValues({ ...values, invoiceFile: e.target.files?.[0] || null })} /></label>
      <button type="button" className="primary-btn" disabled={busy} onClick={() => onSubmit({
        orderId: values.orderId, invoiceFile: values.invoiceFile,
        lines: [{ orderItemId: values.orderItemId || null, stockItemId: values.stockItemId || null,
          quantity: values.quantity, expiryDate: values.expiryDate || null }],
      })}>{t('Pass them into the back storage')}</button>
    </div>
  )
}
