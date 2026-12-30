import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { localeTag, t } from '../../i18n/i18n'
import { clampZoom, departmentExists, duplicateProductGroups, duplicateProductIds, fillEquation, adjustProposalForOpenOrders, firstLowBackStorageId, lowStockLines, missingDepartmentNames, parseCountQuantity, parseStockQuantity, pinchZoom, productDisplayName, stockSetupHeadingKey, VENUE_STOCK_PRESETS, venueStockPreset } from '../../lib/stockNewMovements'
import { buildStockOrderMailtoUrl, buildStockOrderPrintHtml, buildStockOrderSendMessage, buildStockOrderSendSubject, buildStockOrderViberUrl, buildStockOrderWhatsAppUrl, formatStockOrderSendText, openStockOrderExternalLink, openStockOrderPrintWindow } from '../../lib/stockOrderSend'
import { localeTag as currentLocaleTag } from '../../i18n/i18n'
import {
  countNewStock, createNewDepartment, createNewProduct, createNewStockOrder, createNewStorage,
  createNewSupplier, fetchNewStockHome, getNewOrderProposal, getNewStockHistory, markNewOrderSent,
  newStockRequestId, receiveNewStock, recordNewBreakage, setMemberDepartment, setReceivingAccess,
  setStorageDepartments, transferNewStock, uploadNewStockInvoicePhoto,
} from '../../services/stockNewMovementService'
import { buildLibraryRows, filterLibraryRows, libraryStatusCounts } from '../../lib/stockLibrary'
import { OneSelect } from '../OneSelect'
import './newStock.css'

const UNIT_PRESETS = [
  ['Bottle', 'bottle'], ['Can', 'can'], ['Kilogram', 'kg'],
  ['Liter', 'litre'], ['Piece', 'piece'], ['Box', 'box'],
]
const PACKAGING_PRESETS = [
  ['Single', 'Single'], ['Pack of 6', 'Pack of 6'], ['Pack of 12', 'Pack of 12'],
  ['Pack of 24', 'Pack of 24'], ['Case', 'Case'],
]

function presetDisplayValue(value, presets) {
  const preset = presets.find(([presetValue]) => presetValue === value)
  return preset ? t(preset[1]) : value
}

function presetInputValue(value, presets) {
  const preset = presets.find(([, label]) => t(label).toLowerCase() === value.trim().toLowerCase())
  return preset ? preset[0] : value
}

function PresetChips({ presets, value, onChange, label }) {
  return (
    <div className="new-stock-preset-chips" role="group" aria-label={label}>
      {presets.map(([presetValue, presetLabel]) => (
        <button key={presetValue} type="button" aria-pressed={value === presetValue}
          className={value === presetValue ? 'is-selected' : ''}
          onClick={() => onChange(presetValue)}>{t(presetLabel)}</button>
      ))}
    </div>
  )
}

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
  venueName = '', senderName = '',
  onBackToOld, onOrdersChanged, isSaving = false,
}) {
  const [tab, setTab] = useState('library')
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
  const [countStorage, setCountStorage] = useState('')
  const [countValues, setCountValues] = useState({})
  const [sendOrderId, setSendOrderId] = useState('')
  const requestsRef = useRef(new Map())
  const tabsSentinelRef = useRef(null)
  const tabsRef = useRef(null)
  const [tabsStuck, setTabsStuck] = useState(false)
  useEffect(() => {
    let frame = 0
    const check = () => {
      frame = 0
      const sentinel = tabsSentinelRef.current
      const tabsEl = tabsRef.current
      if (!sentinel || !tabsEl) return
      setTabsStuck(tabsEl.getBoundingClientRect().top - sentinel.getBoundingClientRect().top > 2)
    }
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(check) }
    check()
    document.addEventListener('scroll', onScroll, { capture: true, passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      document.removeEventListener('scroll', onScroll, { capture: true })
      window.removeEventListener('resize', onScroll)
    }
  }, [])

  const load = useCallback(async () => {
    if (!workspaceId) return
    setLoading(true)
    try { setData(await fetchNewStockHome(workspaceId)) } catch (e) { setNotice(friendlyError(e)) } finally { setLoading(false) }
  }, [workspaceId])
  useEffect(() => { load() }, [load])

  const effectiveCanReceive = isOwner || canManage || canReceive || Boolean(data?.canReceive)
  const tabs = [
    ['library', 'Library'], ['storages', 'Storages'],
    ...(canManage || effectiveCanReceive ? [['orders', 'Orders']] : []),
    ['transfer', 'Transfer'], ['count', 'Counting'], ['history', 'History'],
  ]
  useEffect(() => {
    if (tab === 'orders' && !canManage && !effectiveCanReceive) setTab('library')
  }, [tab, canManage, effectiveCanReceive])

  const itemById = useMemo(() => new Map((data?.items || []).map((i) => [i.id, i])), [data])
  const duplicateIds = useMemo(() => duplicateProductIds(data?.items || []), [data])
  const duplicateGroups = useMemo(() => duplicateProductGroups(data?.items || []), [data])
  const itemLabel = useCallback((item) => productDisplayName(item, duplicateIds), [duplicateIds])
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
  const low = lowStockLines({
    pars: data?.pars || [], balances: data?.balances || [], orders: data?.orders || [],
    backStorageIds: back.map((s) => s.id),
  }).map((x) => ({ ...x, storage: back.find((s) => s.id === x.storageId) }))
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
      const result = await action(requestIdFor(key))
      requestsRef.current.delete(key)
      setNotice(success)
      await load()
      if (after) await after(result)
      if (onOrdersChanged) await onOrdersChanged()
      return result
    } catch (e) { setNotice(friendlyError(e)); return null } finally { setBusy(false) }
  }

  const equation = fillEquation({ target: target(transfer.itemId, transfer.destinationId), taken: transfer.quantity })

  async function openOrders(storageId) {
    const nextStorage = storageId || selectedStorage || firstLowBackStorageId(low, back)
    setSelectedStorage(nextStorage); setTab('orders')
    if (!nextStorage || !canManage) { setProposal([]); return }
    try {
      const rows = await getNewOrderProposal({ workspaceId, storageId: nextStorage })
      const openOrders = data?.orders?.length ? data.orders : orders
      setProposal(adjustProposalForOpenOrders(rows || [], openOrders, nextStorage)
        .map((r) => ({ ...r, orderedQuantity: r.proposed_quantity })))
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
                <span>{itemLabel(itemById.get(b.stock_item_id))}
                  {duplicateIds.has(b.stock_item_id) ? <small className="new-stock-duplicate">{t('Same name as another product')}</small> : null}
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
        <div><p className="eyebrow">{t('Stock')}</p><h2>{t(tab === 'library' ? 'Library' : tab === 'setup' ? 'Stock setup' : 'Your storages')}</h2>
          <p>{t(tab === 'library' ? 'All your products in one place. Filter them however you want.' : 'Tap a storage to see what is inside.')}</p></div>
        {isOwner ? (
          <div className="new-stock-header-actions">
            <button type="button" className={`new-stock-gear${tab === 'setup' ? ' is-active' : ''}`}
              aria-label={t('Stock setup')} title={t('Stock setup')} aria-pressed={tab === 'setup'}
              onClick={function () { setTab('setup') }}>
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="3.2" />
                <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09c.24.7.8 1.3 1 1.51.38.22.84.34 1.32.34.47 0 .93-.12 1.32-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87c.22.38.8.94 1.51 1H21a2 2 0 1 1 0 4h-.09c-.7.24-1.29.8-1.51 1Z" />
              </svg>
            </button>
            <button type="button" className="ghost-btn" disabled={isSaving} onClick={onBackToOld}>{t('Back to old stock')}</button>
          </div>
        ) : null}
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
        <div className="new-stock-alert is-red"><div><strong>{t('Something does not agree at the back, check it')}</strong>
          <span>{discrepancyNames}</span></div>
          <span className="new-stock-alert-actions">{data.discrepancies.slice(0, 3).map((d) => (
            <button key={d.id} type="button" className="ghost-btn" onClick={() => {
              setCountStorage(d.workspace_storage_id); setCountValues({ [d.stock_item_id]: '' }); setTab('count')
            }}>{t('Count')} {itemById.get(d.stock_item_id)?.name || ''}</button>))}</span></div>
      ) : null}
      {tab === 'storages' && duplicateGroups.length ? (
        <div className="new-stock-alert"><div>
          <strong>{t('Products with the same name')}</strong>
          <span>{duplicateGroups.map((group) => `${group[0].name.trim()} ×${group.length}`).join(' · ')}</span>
          <span>{t('Nothing is hidden. Each one stays separate, with its supplier and unit next to it.')}</span>
        </div></div>
      ) : null}
      {isOwner && data && !data.storages.length ? (
        <button type="button" className="new-stock-alert" onClick={function () { setTab('setup') }}>
          <strong>{t(stockSetupHeadingKey(data))}</strong>
          <span>{t('Departments, storages, suppliers and products, step by step.')}</span>
        </button>
      ) : null}
      {notice ? <p className="new-stock-notice" role="status">{notice}</p> : null}
      {loading && !data ? <p className="new-stock-notice">{t('Loading stock…')}</p> : null}
      <div ref={tabsSentinelRef} className="new-stock-tabs-sentinel" aria-hidden="true" />
      <nav ref={tabsRef} className={`new-stock-tabs${tabsStuck ? ' is-stuck' : ''}`} aria-label={t('Stock')} style={{ '--new-stock-tab-count': tabs.length }}>
        {tabs.map(([id, label]) => (
          <button key={id} type="button" className={tab === id ? 'is-active' : ''}
            onClick={() => {
              if (id === 'history') openHistory()
              else if (id === 'orders') openOrders()
              else setTab(id)
            }}>{t(label)}</button>
        ))}
      </nav>

      {tab === 'library' ? (
        <LibraryPanel data={data} showPrices={isOwner || canManage}
          onTransfer={(itemId) => { setTransfer((v) => ({ ...v, itemId })); setTab('transfer') }}
          onCount={(storageId) => { setCountStorage(storageId || ''); setCountValues({}); setTab('count') }} />
      ) : null}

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
          <label>{t('Product')}<OneSelect required value={transfer.itemId} onChange={(e) => setTransfer({ ...transfer, itemId: e.target.value })}>
            <option value="" />{(data?.items || []).map((i) => <option key={i.id} value={i.id}>{itemLabel(i)}</option>)}</OneSelect></label>
          <label>{t('From')}<OneSelect required value={transfer.sourceId} onChange={(e) => setTransfer({ ...transfer, sourceId: e.target.value })}>
            <option value="" />{(data?.storages || []).filter(function (s) { return s.id !== transfer.destinationId }).map(function (s) { return ( <option key={s.id} value={s.id}>{s.name}</option>) })}</OneSelect></label>
          <label>{t('To')}<OneSelect required value={transfer.destinationId} onChange={(e) => setTransfer({ ...transfer, destinationId: e.target.value })}>
            <option value="" />{(data?.storages || []).filter(function (s) { return s.id !== transfer.sourceId }).map(function (s) { return ( <option key={s.id} value={s.id}>{s.name}</option>) })}</OneSelect></label>
          <label>{t('How many did you take?')}<input required inputMode="decimal" value={transfer.quantity}
            onChange={(e) => setTransfer({ ...transfer, quantity: e.target.value })} /></label>
          <label>{t('How?')}<OneSelect value={transfer.mode} onChange={(e) => setTransfer({ ...transfer, mode: e.target.value })}>
            <option value="fill">{t('Fill to target')}</option>
            <option value="partial">{t('Partial fill')}</option>
            <option value="add">{t('Just add them')}</option>
          </OneSelect></label>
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
          <label>{t('Back storage')}<OneSelect value={selectedStorage} onChange={function (e) { openOrders(e.target.value) }}>
            <option value="" />{back.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</OneSelect></label>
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
                    supplier: supplier === t('No supplier') ? '' : supplier, lines: validLines, send: false,
                  }), t('Order ready. Send it to the supplier.'), async function (result) {
                    if (result?.order_id) setSendOrderId(result.order_id)
                    return openOrders(selectedStorage)
                  })
                }}>{t('Prepare order')} · {supplier}</button>
            </div>
          )) : null}
          {canManage && !proposal.length ? <p>{t('Nothing to order here.')}</p> : null}
          {effectiveCanReceive ? (
            <ReceiveForm data={data} orders={data?.orders?.length ? data.orders : orders} busy={busy} selectedStorage={selectedStorage}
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

      {tab === 'orders' && canManage ? (
        <SendOrderPanel data={data} busy={busy} sendOrderId={sendOrderId} setSendOrderId={setSendOrderId} venueName={venueName} senderName={senderName} canManage={canManage} orders={orders}
          onMarkSent={(order, channel) => {
            const key = `sent:${order.id}:${channel}`
            run(key, (requestId) => markNewOrderSent({ requestId, workspaceId, orderId: order.id, channel }),
              t('I sent it'), function () { setSendOrderId(''); return openOrders(selectedStorage) })
          }} />
      ) : null}

      {tab === 'count' ? (
        <CountPanel data={data} busy={busy} storageId={countStorage} setStorageId={setCountStorage}
          values={countValues} setValues={setCountValues} balance={balance}
          onSubmit={(storageId, lines) => {
            const key = `count:${storageId}:${JSON.stringify(lines)}`
            run(key, (requestId) => countNewStock({ requestId, workspaceId, storageId, lines }),
              t('Counting complete'), function () { setCountValues({}) })
          }} />
      ) : null}

      {tab === 'setup' && isOwner ? (
        <SetupPanel data={data} busy={busy} run={run} workspaceId={workspaceId} />
      ) : null}

      {tab === 'history' ? (
        <div className="new-stock-form"><h3>{t('Movement history')}</h3>
          <div className="new-stock-history-filters">
            <label>{t('Search history')}<input value={historySearch} onChange={function (e) { setHistorySearch(e.target.value) }} /></label>
            <label>{t('Storage')}<OneSelect value={historyStorage} onChange={(e) => { setHistoryStorage(e.target.value); openHistory(e.target.value, historyDay) }}>
              <option value="">{t('All storages')}</option>
              {(data?.storages || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</OneSelect></label>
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


function LibraryPanel({ data, showPrices, onTransfer, onCount }) {
  const empty = { search: '', storageId: '', departmentId: '', supplier: '', category: '', unit: '', position: '', target: '', price: '', quantity: '', status: 'all', sort: 'name' }
  const [filters, setFilters] = useState(empty)
  const [openGroup, setOpenGroup] = useState('status')
  const [openId, setOpenId] = useState('')
  const rows = useMemo(function () { return buildLibraryRows(data || {}) }, [data])
  const counts = useMemo(function () { return libraryStatusCounts(rows, filters) }, [rows, filters])
  const visible = useMemo(function () { return filterLibraryRows(rows, filters) }, [rows, filters])
  const suppliers = [...new Set(rows.map(function (r) { return r.supplier }).filter(Boolean))].sort()
  const categories = [...new Set(rows.map(function (r) { return r.category }).filter(Boolean))].sort()
  const units = [...new Set(rows.map(function (r) { return r.unit }).filter(Boolean))].sort()
  const set = function (key, value) { setFilters(function (v) { return { ...v, [key]: value } }) }
  const isActive = function (key, value) {
    return key === 'status' ? value !== 'all' : key === 'sort' ? value !== 'name' : Boolean(value)
  }
  const activeEntries = Object.entries(filters).filter(function ([key, value]) { return isActive(key, value) })
  const activeCount = activeEntries.length
  const statuses = [['all', 'All'], ['low', 'Low'], ['out', 'Out of stock'], ['expiring', 'Expiring'], ['duplicate', 'Duplicates'], ['recent', 'Recently moved']]
  const money = function (v) { return new Intl.NumberFormat(localeTag(), { style: 'currency', currency: 'EUR' }).format(v) }
  const countFor = function (key, value) {
    return filterLibraryRows(rows, { ...filters, [key]: value, sort: 'name' }).length
  }
  const select = function (label, key, options) {
    return (
      <label key={key}>{t(label)}<OneSelect value={filters[key]} onChange={function (e) { set(key, e.target.value) }}>
        {options.map(function ([value, text]) {
          return <option key={value} value={value}>{value ? `${text} (${countFor(key, value)})` : text}</option>
        })}
      </OneSelect></label>
    )
  }
  const groups = [
    { id: 'status', title: 'Status', hint: 'What are you looking for?', keys: ['status'] },
    { id: 'where', title: 'Where', hint: 'Storage, department, front or back.', keys: ['storageId', 'departmentId', 'position'] },
    { id: 'product', title: 'Product', hint: 'Supplier, category, unit.', keys: ['supplier', 'category', 'unit'] },
    { id: 'numbers', title: 'Quantities and prices', hint: 'Quantity, target, cost price.', keys: ['quantity', 'target', 'price'] },
    { id: 'sort', title: 'Sort', hint: 'In what order you see them.', keys: ['sort'] },
  ]
  const groupActive = function (group) {
    return group.keys.filter(function (key) { return isActive(key, filters[key]) }).length
  }
  const chipLabel = function (key, value) {
    const storage = (data?.storages || []).find(function (s) { return s.id === value })
    const department = (data?.departments || []).find(function (d) { return d.id === value })
    const labels = {
      search: `${t('Search products')}: ${value}`,
      status: t((statuses.find(function ([id]) { return id === value }) || [])[1] || value),
      storageId: storage?.name || value,
      departmentId: department?.name || value,
      supplier: value === '__none__' ? t('No supplier') : value,
      category: value, unit: value,
      position: t(value === 'back' ? 'Back storages' : 'Service storages'),
      target: t(value === 'has' ? 'Has target' : 'No target'),
      quantity: `${t('Quantity')} ${value === '51-999999' ? '51+' : value.replace('-', '–')}`,
      price: value === 'none' ? t('No price') : `${t('Cost price')} ${value === '20-999999' ? '€20+' : `€${value.replace('-', '–')}`}`,
      sort: t({ 'quantity-desc': 'Quantity, most first', 'quantity-asc': 'Quantity, least first', recent: 'Recently moved first', 'price-desc': 'Price, highest first', 'price-asc': 'Price, lowest first' }[value] || value),
    }
    return labels[key] || value
  }
  const groupBody = function (group) {
    if (group.id === 'status') {
      return (
        <div className="new-stock-library-status" role="group" aria-label={t('Status')}>
          {statuses.map(function ([id, label]) {
            return (
              <button key={id} type="button" aria-pressed={filters.status === id}
                className={filters.status === id ? 'is-selected' : ''} onClick={function () { set('status', id) }}>
                {t(label)} ({counts[id]})</button>
            )
          })}
        </div>
      )
    }
    if (group.id === 'where') {
      return (
        <div className="new-stock-library-filters">
          {select('Storage', 'storageId', [['', t('All storages')], ...(data?.storages || []).map(function (s) { return [s.id, s.name] })])}
          {select('Department', 'departmentId', [['', t('All departments')], ...(data?.departments || []).map(function (d) { return [d.id, d.name] })])}
          {select('Where', 'position', [['', t('Front and back')], ['service', t('Service storages')], ['back', t('Back storages')]])}
        </div>
      )
    }
    if (group.id === 'product') {
      return (
        <div className="new-stock-library-filters">
          {select('Supplier', 'supplier', [['', t('All suppliers')], ['__none__', t('No supplier')], ...suppliers.map(function (name) { return [name, name] })])}
          {select('Category', 'category', [['', t('All categories')], ...categories.map(function (name) { return [name, name] })])}
          {select('Unit', 'unit', [['', t('All units')], ...units.map(function (name) { return [name, name] })])}
        </div>
      )
    }
    if (group.id === 'numbers') {
      return (
        <div className="new-stock-library-filters">
          {select('Quantity', 'quantity', [['', t('Any quantity')], ['0-0', '0'], ['1-5', '1–5'], ['6-20', '6–20'], ['21-50', '21–50'], ['51-999999', '51+']])}
          {select('Target', 'target', [['', t('With or without target')], ['has', t('Has target')], ['none', t('No target')]])}
          {showPrices ? select('Cost price', 'price', [['', t('Any price')], ['none', t('No price')], ['0-1', '€0–1'], ['1-5', '€1–5'], ['5-20', '€5–20'], ['20-999999', '€20+']]) : null}
        </div>
      )
    }
    return (
      <div className="new-stock-library-filters">
        {select('Sort', 'sort', [['name', t('Name A–Z')], ['quantity-desc', t('Quantity, most first')], ['quantity-asc', t('Quantity, least first')],
          ['recent', t('Recently moved first')],
          ...(showPrices ? [['price-desc', t('Price, highest first')], ['price-asc', t('Price, lowest first')]] : [])])}
      </div>
    )
  }
  return (
    <div className="new-stock-library">
      <label className="new-stock-library-search">{t('Search products')}
        <input value={filters.search} placeholder={t('Name or supplier…')}
          onChange={function (e) { set('search', e.target.value) }} />
        <small>{t('Search finds name, supplier, category, unit, storage and department.')}</small></label>
      <div className="new-stock-library-meta">
        <strong>{t('Showing')} {visible.length} {t('of')} {rows.length} {t('products')}</strong>
        {activeCount ? <button type="button" className="ghost-btn"
          onClick={function () { setFilters(empty) }}>{t('Clear all')} ({activeCount})</button> : null}
      </div>
      {activeCount ? (
        <div className="new-stock-library-active" aria-label={t('Active filters')}>
          <span>{t('Active filters')}:</span>
          {activeEntries.map(function ([key, value]) {
            return (
              <button key={key} type="button" className="new-stock-library-chip"
                aria-label={`${t('Remove filter')}: ${chipLabel(key, value)}`}
                onClick={function () { set(key, empty[key]) }}>
                {chipLabel(key, value)} <span aria-hidden="true">×</span></button>
            )
          })}
        </div>
      ) : null}
      <div className="new-stock-library-groups">
        {groups.map(function (group) {
          const open = openGroup === group.id
          const active = groupActive(group)
          return (
            <section key={group.id} className={`new-stock-library-group${open ? ' is-open' : ''}`}>
              <button type="button" className="new-stock-library-group-head" aria-expanded={open}
                onClick={function () { setOpenGroup(open ? '' : group.id) }}>
                <span><strong>{t(group.title)}</strong><small>{t(group.hint)}</small></span>
                {active ? <em>{active}</em> : null}
                <span className="new-stock-library-arrow" aria-hidden="true" />
              </button>
              {open ? <div className="new-stock-library-group-body">{groupBody(group)}</div> : null}
            </section>
          )
        })}
      </div>
      <div className="new-stock-library-list">
        {visible.map(function (row) {
          const open = openId === row.id
          return (
            <article key={row.id} className={`new-stock-library-item${open ? ' is-open' : ''}`}>
              <button type="button" className="new-stock-library-head" aria-expanded={open}
                onClick={function () { setOpenId(open ? '' : row.id) }}>
                <span className="new-stock-library-name"><strong>{row.name}</strong>
                  <small>{[row.category || t('No category'), row.supplier || t('No supplier'), row.unit].filter(Boolean).join(' · ')}</small>
                  <span className="new-stock-library-badges">
                    {row.isLow ? <em>{t('Low')}</em> : null}
                    {row.isOut ? <em>{t('Out of stock')}</em> : null}
                    {row.isExpiring ? <em>{t('Expires soon')} {new Date(`${row.nearestExpiry}T12:00:00`).toLocaleDateString(localeTag())}</em> : null}
                    {row.isDuplicate ? <em>{t('Same name as another product')}</em> : null}
                    {row.isRecentlyMoved ? <em>{t('Recently moved')}</em> : null}
                  </span></span>
                <span className="new-stock-library-total"><strong>{formatQuantity(row.total)}</strong>
                  <small>{t('total')}{row.unit ? ` · ${row.unit}` : ''}</small></span>
                <span className="new-stock-library-arrow" aria-hidden="true" />
              </button>
              {open ? (
                <div className="new-stock-library-detail">
                  <p>{[row.category || t('No category'), row.supplier || t('No supplier'),
                    row.packagingNote ? `${t('Packaging note')}: ${row.packagingNote}` : '',
                    showPrices && row.costPrice != null ? `${t('Cost price')}: ${money(row.costPrice)}` : '',
                    row.lastMovedAt ? `${t('Last movement')}: ${new Date(row.lastMovedAt).toLocaleDateString(localeTag())}` : ''].filter(Boolean).join(' · ')}</p>
                  {row.breakdown.length ? row.breakdown.map(function (line) {
                    return (
                      <div key={line.storageId} className="new-stock-row">
                        <span>{line.storageName}
                          <small>{line.departments.map(function (d) { return d.name }).join(' · ') || t('Only you (owner)')}
                            {' · '}{t(line.position === 'back' ? 'Back storages' : 'Service storages')}</small></span>
                        <strong>{formatQuantity(line.quantity)}{line.target != null ? ` / ${formatQuantity(line.target)}` : ''}</strong>
                      </div>
                    )
                  }) : <p>{t('Not in any storage yet.')}</p>}
                  {row.expiries.map(function (e) {
                    return (
                      <p key={e.id} className="new-stock-expiry">{t('expires')} {new Date(`${e.expiry_date}T12:00:00`).toLocaleDateString(localeTag())}
                        {' · '}{formatQuantity(e.quantity_remaining)}</p>
                    )
                  })}
                  <div className="new-stock-actions">
                    <button type="button" className="ghost-btn" onClick={function () { onTransfer(row.id) }}>{t('Transfer')}</button>
                    <button type="button" className="ghost-btn" onClick={function () { onCount(row.breakdown[0]?.storageId) }}>{t('Counting')}</button>
                  </div>
                </div>
              ) : null}
            </article>
          )
        })}
        {!visible.length ? <p className="new-stock-notice">{t('No products with these filters.')}</p> : null}
      </div>
    </div>
  )
}

function BreakageForm({ data, busy, onSubmit }) {
  const duplicateIds = duplicateProductIds(data?.items || [])
  const [values, setValues] = useState({ stockItemId: '', storageId: '', quantity: '', reason: '' })
  const valid = values.stockItemId && values.storageId && parseStockQuantity(values.quantity) && values.reason.trim()
  return (
    <div>
      <label>{t('Product')}<OneSelect value={values.stockItemId} onChange={(e) => setValues({ ...values, stockItemId: e.target.value })}>
        <option value="" />{(data?.items || []).map((i) => <option key={i.id} value={i.id}>{productDisplayName(i, duplicateIds)}</option>)}</OneSelect></label>
      <label>{t('Storage')}<OneSelect value={values.storageId} onChange={(e) => setValues({ ...values, storageId: e.target.value })}>
        <option value="" />{(data?.storages || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</OneSelect></label>
      <label>{t('Quantity')}<input inputMode="decimal" value={values.quantity} onChange={(e) => setValues({ ...values, quantity: e.target.value })} /></label>
      <label>{t('Reason')}<input value={values.reason} onChange={(e) => setValues({ ...values, reason: e.target.value })} /></label>
      <button type="button" className="ghost-btn" disabled={busy || !valid} onClick={() => onSubmit(values)}>{t('Write breakage')}</button>
    </div>
  )
}

function ReceiveForm({ data, orders = [], busy, selectedStorage, onSubmit }) {
  const duplicateIds = duplicateProductIds(data?.items || [])
  const [orderId, setOrderId] = useState('')
  const [lines, setLines] = useState([])
  const [invoiceFile, setInvoiceFile] = useState(null)
  const [extraItemId, setExtraItemId] = useState('')
  const order = orders.find((o) => o.id === orderId) || null
  const preview = useMemo(() => (invoiceFile ? URL.createObjectURL(invoiceFile) : ''), [invoiceFile])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
  function chooseOrder(id) {
    setOrderId(id)
    const next = orders.find((o) => o.id === id)
    setLines((next?.items || []).map((i) => ({
      key: i.id, orderItemId: i.id, stockItemId: i.stock_item_id || i.stockItemId || null,
      name: i.item_name || i.itemName || '', ordered: Number(i.quantity || 0),
      received: Number(i.received_quantity ?? i.receivedQuantity ?? 0),
      quantity: String(Math.max(0, Number(i.quantity || 0) - Number(i.received_quantity ?? i.receivedQuantity ?? 0))),
      expiryDate: i.expiry_date || '',
    })))
  }
  const valid = orderId && lines.some(function (l) { return parseCountQuantity(l.quantity) !== 0 })
  return (
    <div><hr /><h3>{t('It arrived — pass it in')}</h3>
      <p>{t('Photograph the invoice, check what really arrived, then pass it in.')}</p>
      <label>{t('Order')}<OneSelect value={orderId} onChange={function (e) { chooseOrder(e.target.value) }}>
        <option value="" />{orders.filter(function (o) { return o.status === 'sent' }).map(function (o) { return (
          <option key={o.id} value={o.id}>{o.supplier || o.id}</option>) })}</OneSelect></label>
      <label>{t('Invoice photo')}<input type="file" accept="image/*" capture="environment"
        onChange={function (e) { setInvoiceFile(e.target.files?.[0] || null) }} /></label>
      {preview ? <InvoiceZoom src={preview} /> : null}
      {order ? <h4>{t('What really arrived?')}</h4> : null}
      {lines.map((line, index) => {
        const diff = parseCountQuantity(line.quantity) == null ? null
          : Math.round((line.received + parseCountQuantity(line.quantity) - line.ordered) * 1000) / 1000
        return (
          <div key={line.key} className="new-stock-receive-line">
            <span>{line.name}<small>{t('ordered')} {formatQuantity(line.ordered)} · {t('already received')} {formatQuantity(line.received)}
              {diff != null && diff !== 0 ? ` · ${diff < 0 ? `${t('missing')} ${formatQuantity(-diff)}` : `+${formatQuantity(diff)} ${t('extra')}`}` : ''}</small></span>
            <input aria-label={line.name} inputMode="decimal" value={line.quantity}
              onChange={(e) => setLines(lines.map((x, i) => i === index ? { ...x, quantity: e.target.value } : x))} />
            <input aria-label={t('Expiry date')} type="date" value={line.expiryDate}
              onChange={(e) => setLines(lines.map((x, i) => i === index ? { ...x, expiryDate: e.target.value } : x))} />
            <button type="button" className="ghost-btn" onClick={() => setLines(lines.filter((_, i) => i !== index))}>{t('Remove')}</button>
          </div>
        )
      })}
      {order ? (
        <div className="new-stock-inline-add">
          <label>{t('Different product instead?')}<OneSelect value={extraItemId} onChange={function (e) { setExtraItemId(e.target.value) }}>
            <option value="" />{(data?.items || []).map((i) => <option key={i.id} value={i.id}>{productDisplayName(i, duplicateIds)}</option>)}</OneSelect></label>
          <button type="button" className="ghost-btn" disabled={!extraItemId} onClick={() => {
            const item = (data?.items || []).find((i) => i.id === extraItemId)
            setLines([...lines, { key: `extra-${extraItemId}-${lines.length}`, orderItemId: null,
              stockItemId: extraItemId, name: productDisplayName(item, duplicateIds), ordered: 0, received: 0, quantity: '', expiryDate: '' }])
            setExtraItemId('')
          }}>{t('Add product')}</button>
        </div>
      ) : null}
      {!valid ? <p>{t('Choose an order and write what really arrived. Blank lines stay open.')}</p> : null}
      <button type="button" className="primary-btn" disabled={busy || !valid} onClick={() => onSubmit({
        orderId, invoiceFile,
        destinationStorageId: order?.destination_storage_id || order?.destinationStorageId || selectedStorage,
        lines: lines.filter((l) => parseCountQuantity(l.quantity) !== 0).map((l) => ({
          orderItemId: l.orderItemId, stockItemId: l.stockItemId,
          quantity: l.quantity, expiryDate: l.expiryDate || null,
        })),
      })}>{t('Pass them into the back storage')}</button>
    </div>
  )
}

function InvoiceZoom({ src }) {
  const [open, setOpen] = useState(false)
  const [scale, setScale] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const gesture = useRef(null)
  function reset() { setScale(1); setOffset({ x: 0, y: 0 }) }
  if (!open) return (
    <button type="button" className="new-stock-invoice-thumb" onClick={function () { setOpen(true) }}>
      <img className="new-stock-invoice-preview" src={src} alt={t('Invoice photo')} />
      <span>{t('Zoom')}</span>
    </button>
  )
  return (
    <div className="new-stock-zoom" role="dialog" aria-label={t('Invoice photo')}>
      <div className="new-stock-zoom-bar">
        <button type="button" className="ghost-btn" onClick={() => setScale(clampZoom(scale - 0.25))}>{t('Zoom out')}</button>
        <span>{Math.round(scale * 100)}%</span>
        <button type="button" className="ghost-btn" onClick={() => setScale(clampZoom(scale + 0.25))}>{t('Zoom in')}</button>
        <button type="button" className="ghost-btn" onClick={reset}>{t('Zoom to 100%')}</button>
        <button type="button" className="ghost-btn" onClick={() => { reset(); setOpen(false) }}>{t('Close')}</button>
      </div>
      <div className="new-stock-zoom-stage"
        onTouchStart={(e) => {
          if (e.touches.length === 2) {
            const dx = e.touches[0].clientX - e.touches[1].clientX
            const dy = e.touches[0].clientY - e.touches[1].clientY
            gesture.current = { distance: Math.hypot(dx, dy), scale }
          } else if (e.touches.length === 1) {
            gesture.current = { x: e.touches[0].clientX - offset.x, y: e.touches[0].clientY - offset.y }
          }
        }}
        onTouchMove={(e) => {
          e.preventDefault()
          if (e.touches.length === 2 && gesture.current?.distance) {
            const dx = e.touches[0].clientX - e.touches[1].clientX
            const dy = e.touches[0].clientY - e.touches[1].clientY
            setScale(pinchZoom(gesture.current.scale, gesture.current.distance, Math.hypot(dx, dy)))
          } else if (e.touches.length === 1 && gesture.current?.x != null) {
            setOffset({ x: e.touches[0].clientX - gesture.current.x, y: e.touches[0].clientY - gesture.current.y })
          }
        }}
        onDoubleClick={() => (scale > 1 ? reset() : setScale(2))}>
        <img src={src} alt={t('Invoice photo')} draggable={false}
          style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` }} />
      </div>
    </div>
  )
}

function CountPanel({ data, busy, storageId, setStorageId, values, setValues, balance, onSubmit }) {
  const duplicateIds = duplicateProductIds(data?.items || [])
  const storage = (data?.storages || []).find((s) => s.id === storageId) || (data?.storages || [])[0]
  const rows = storage ? (data?.items || []).map((item) => ({ item, recorded: balance(item.id, storage.id) }))
    .filter(({ item, recorded }) => recorded > 0 || (data?.pars || []).some((p) => p.stock_item_id === item.id && p.workspace_storage_id === storage.id)
      || (data?.discrepancies || []).some((d) => d.stock_item_id === item.id && d.workspace_storage_id === storage.id)) : []
  const counted = rows.filter(function ({ item }) { return parseCountQuantity(values[item.id]) != null })
  return (
    <div className="new-stock-form"><h3>{t('Counting')}</h3>
      <p>{t('Write what you counted. Blank means you did not count it — it never becomes zero.')}</p>
      <label>{t('Storage')}<OneSelect value={storage?.id || ''} onChange={(e) => { setStorageId(e.target.value); setValues({}) }}>
        {(data?.storages || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</OneSelect></label>
      {rows.map(({ item, recorded }) => {
        const value = parseCountQuantity(values[item.id])
        const discrepancy = (data?.discrepancies || []).some((d) => d.stock_item_id === item.id && d.workspace_storage_id === storage.id)
        return (
          <div key={item.id} className={`new-stock-row${discrepancy ? ' is-red' : ''}`}>
            <span>{productDisplayName(item, duplicateIds)}
              {duplicateIds.has(item.id) ? <small className="new-stock-duplicate">{t('Same name as another product')}</small> : null}
              <small>{t('recorded')} {formatQuantity(recorded)}
              {value != null ? ` · ${t('counted')} ${formatQuantity(value)} · ${value - recorded >= 0 ? '+' : ''}${formatQuantity(value - recorded)}` : ''}
              {discrepancy ? ` · ${t('Something does not agree at the back, check it')}` : ''}</small></span>
            <input aria-label={productDisplayName(item, duplicateIds)} inputMode="decimal" value={values[item.id] || ''}
              onChange={(e) => setValues({ ...values, [item.id]: e.target.value })} />
          </div>
        )
      })}
      {!rows.length ? <p>{t('Nothing here yet.')}</p> : null}
      <button type="button" className="primary-btn" disabled={busy || !storage || counted.length === 0}
        onClick={() => onSubmit(storage.id, rows.map(({ item }) => ({ stockItemId: item.id, quantity: values[item.id] || '' })))}>
        {t('Save count')} ({counted.length})</button>
    </div>
  )
}

function SendOrderPanel({ data, busy, sendOrderId, setSendOrderId, onMarkSent, venueName = '', senderName = '', canManage = false, orders = [] }) {
  const drafts = (data?.orders || []).filter((o) => o.status === 'draft')
  const order = drafts.find((o) => o.id === sendOrderId) || drafts[0]
  if (!order) return null
  const supplier = (data?.suppliers || []).find((s) => s.company_name === order.supplier)
  const fullOrder = (orders || []).find((o) => o.id === order.id) || {}
  const sendOrder = {
    supplier: order.supplier,
    orderNumber: fullOrder.orderNumber ?? order.order_number ?? order.orderNumber,
    notes: fullOrder.notes ?? order.notes,
    expectedDeliveryDate: fullOrder.expectedDeliveryDate ?? order.expected_delivery_date ?? order.expectedDeliveryDate,
    items: (order.items || []).map((i) => {
      const fullItem = (fullOrder.items || []).find((entry) => entry.id === i.id) || {}
      return {
        itemName: i.item_name, quantity: i.quantity, unit: i.unit,
        costPrice: fullItem.costPrice ?? i.cost_price ?? i.costPrice,
        totalPrice: fullItem.totalPrice ?? i.total_price ?? i.totalPrice,
      }
    }),
  }
  const language = currentLocaleTag()
  const sendCopy = { supplierName: order.supplier, venueName, senderName, includeCost: canManage === true, language }
  const subject = buildStockOrderSendSubject(sendOrder, venueName, language)
  const body = formatStockOrderSendText(sendOrder, sendCopy)
  const message = buildStockOrderSendMessage(sendOrder, sendCopy)
  const whatsAppMessage = buildStockOrderSendMessage(sendOrder, { ...sendCopy, channel: 'whatsapp' })
  const mailto = buildStockOrderMailtoUrl(supplier?.email || '', { subject, body })
  const whatsapp = buildStockOrderWhatsAppUrl(supplier?.phone || '', whatsAppMessage)
  return (
    <div className="new-stock-form"><h3>{t('Send order')}</h3>
      <label>{t('Order')}<OneSelect value={order.id} onChange={(e) => setSendOrderId(e.target.value)}>
        {drafts.map((o) => <option key={o.id} value={o.id}>{o.supplier || o.id}</option>)}</OneSelect></label>
      <pre className="new-stock-order-text">{message}</pre>
      {!supplier?.email && !supplier?.phone ? <p>{t('Add an email or phone on this supplier to send the order. Print still works.')}</p> : null}
      <div className="new-stock-actions new-stock-send-actions">
        <button type="button" className="ghost-btn" disabled={!mailto} onClick={() => openStockOrderExternalLink(mailto)}>{t('Email')}</button>
        <button type="button" className="ghost-btn" disabled={!whatsapp} onClick={() => openStockOrderExternalLink(whatsapp)}>{t('WhatsApp')}</button>
        <button type="button" className="ghost-btn" onClick={() => openStockOrderExternalLink(buildStockOrderViberUrl(message))}>{t('Viber')}</button>
        <button type="button" className="ghost-btn" onClick={() => openStockOrderPrintWindow(buildStockOrderPrintHtml({ title: subject, body, language }))}>{t('Print')}</button>
      </div>
      <button type="button" className="primary-btn" disabled={busy}
        onClick={() => onMarkSent(order, 'other')}>{t('I sent it')}</button>
    </div>
  )
}

function SetupSection({ id, step, title, description, open, onToggle, children }) {
  return (
    <section id={`stock-setup-${id}`} className={`new-stock-setup-section${open ? ' is-open' : ''}`}>
      <button type="button" className="new-stock-setup-section-head" aria-expanded={open} onClick={onToggle}>
        <span className="new-stock-setup-step" aria-hidden="true">{step}</span>
        <span className="new-stock-setup-section-title"><strong>{title}</strong><small>{description}</small></span>
        <span className="new-stock-setup-chevron" aria-hidden="true">{open ? '−' : '+'}</span>
      </button>
      <div className="new-stock-setup-section-body">{children}</div>
    </section>
  )
}

function SetupPanel({ data, busy, run, workspaceId }) {
  const [openSetup, setOpenSetup] = useState('departments')
  const [venueKey, setVenueKey] = useState('restaurant')
  const [checkedDepts, setCheckedDepts] = useState(() => venueStockPreset('restaurant').departments)
  const [customDept, setCustomDept] = useState('')
  const [storage, setStorage] = useState({ name: '', position: 'service', departmentIds: [] })
  const [supplier, setSupplier] = useState({ companyName: '', email: '', phone: '', contactPerson: '' })
  const [product, setProduct] = useState({ name: '', unit: '', storageId: '', supplierId: '', newSupplierName: '', newSupplierEmail: '', newSupplierPhone: '', target: '', openingQuantity: '', costPrice: '', expiryAlertDays: '', packagingNote: '' })
  const [newSupplierOpen, setNewSupplierOpen] = useState(false)
  const [accessSearch, setAccessSearch] = useState('')
  const toggleNewSupplier = function () { setNewSupplierOpen(function (open) { return !open }) }
  const duplicateIds = duplicateProductIds(data?.items || [])
  const duplicateItems = product.name.trim() ? (data?.items || []).filter((i) => i.name.trim().replace(/\s+/g, ' ').toLocaleLowerCase() === product.name.trim().replace(/\s+/g, ' ').toLocaleLowerCase()) : []
  const missingDepartments = missingDepartmentNames(checkedDepts, data?.departments || [])
  const duplicateSummary = duplicateItems.map((item) => productDisplayName(item, duplicateIds)).join(' · ')
  const customDepartmentExists = departmentExists(customDept, data?.departments || [])
  const productStorage = (data?.storages || []).find((s) => s.id === product.storageId)
  const targetHint = !productStorage
    ? 'How many you want there. E.g. 20 Coca-Cola.'
    : (productStorage.stock_position === 'back' || productStorage.is_supply)
      ? 'Back storage: we order up to this. E.g. target 24, you have 10, proposal 14.'
      : 'How many when it is full. E.g. 20 at the bar, you take 15, so you had 5.'
  const toggle = function (list, value) { return list.includes(value) ? list.filter(function (x) { return x !== value }) : [...list, value] }
  const employeeById = new Map((data?.employees || []).map((employee) => [employee.id, employee]))
  const linkedEmployeeIds = new Set((data?.members || []).map((member) => member.employee_id).filter(Boolean))
  const accessRows = [
    ...(data?.members || []).map((member) => {
      const employee = employeeById.get(member.employee_id)
      return {
        key: `member:${member.id}`, member, employee,
        name: employee?.full_name || member.display_name || member.email || '',
        detail: [member.role, employee?.primary_position || employee?.position, employee?.department].filter(Boolean).join(' · '),
        owner: member.role === 'owner',
        disabledAccount: Boolean(member.disabled_at || member.account_deleted_at),
        inactive: employee?.active === false || /inactive/i.test(employee?.status || ''),
      }
    }),
    ...(data?.employees || []).filter((employee) => !linkedEmployeeIds.has(employee.id)).map((employee) => ({
      key: `employee:${employee.id}`, member: null, employee,
      name: employee.full_name || '',
      detail: [employee.primary_position || employee.position, employee.department].filter(Boolean).join(' · '),
      owner: false, disabledAccount: false,
      inactive: employee.active === false || /inactive/i.test(employee.status || ''),
    })),
  ]
  accessRows.sort(function (a, b) {
    if (a.owner !== b.owner) return a.owner ? -1 : 1
    if (Boolean(a.member) !== Boolean(b.member)) return a.member ? -1 : 1
    return a.name.localeCompare(b.name)
  })
  const accessQuery = accessSearch.trim().toLocaleLowerCase()
  const visibleAccessRows = accessQuery
    ? accessRows.filter((row) => `${row.name} ${row.detail} ${row.member?.email || ''}`.toLocaleLowerCase().includes(accessQuery))
    : accessRows
  return (
    <div className="new-stock-setup"><div className="new-stock-setup-intro"><h3>{t('Stock setup')}</h3>
      <p>{t(stockSetupHeadingKey(data || {}))}</p></div>
      <nav className="new-stock-setup-nav" aria-label={t('Stock setup')}>
        {[['departments', 'Departments'], ['storages', 'Storages'], ['suppliers', 'Suppliers'], ['products', 'Products'], ['access', 'Access']].map(([id, label]) => (
          <button key={id} type="button" className={openSetup === id ? 'is-active' : ''}
            onClick={() => { setOpenSetup(id); document.getElementById(`stock-setup-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}>{t(label)}</button>
        ))}
      </nav>
      <SetupSection id="departments" step="1" open={openSetup === 'departments'} onToggle={() => setOpenSetup(openSetup === 'departments' ? '' : 'departments')} title={t('Departments')} description={t('Who sees what. Bar, Service, Kitchen — or your own.')}>
      <h5>{t('Venue category')}</h5>
      <label>{t('Category')}<OneSelect value={venueKey} onChange={(e) => { setVenueKey(e.target.value); setCheckedDepts(venueStockPreset(e.target.value).departments) }}>
        {VENUE_STOCK_PRESETS.map((preset) => <option key={preset.key} value={preset.key}>{t(preset.label)}</option>)}</OneSelect></label>
      <div className="new-stock-checks">{venueStockPreset(venueKey).departments.map((name) => {
        const exists = departmentExists(name, data?.departments || [])
        return (
          <label key={name}><input type="checkbox" checked={exists || checkedDepts.includes(name)} disabled={exists}
            onChange={() => setCheckedDepts(toggle(checkedDepts, name))} /> {name}
            <small className={exists ? 'new-stock-department-exists' : 'new-stock-duplicate'}>{exists ? t('Already exists') : t('Missing')}</small></label>
        )
      })}</div>
      <button type="button" className="primary-btn" disabled={busy || !missingDepartments.length} onClick={() => {
        run(`depts:${venueKey}:${missingDepartments.join('|')}`, async () => {
          for (const name of missingDepartments) await createNewDepartment({ workspaceId, name })
        }, t('Departments ready.'))
      }}>{missingDepartments.length ? `${t('Create missing departments')}: ${missingDepartments.join(', ')}` : t('All selected departments already exist.')}</button>
      <div className="new-stock-inline-add">
        <label>{t('New department')}<input value={customDept} onChange={function (e) { setCustomDept(e.target.value) }} /></label>
        <button type="button" className="ghost-btn" disabled={busy || !customDept.trim() || customDepartmentExists} onClick={() => {
          run(`dept:${customDept}`, () => createNewDepartment({ workspaceId, name: customDept }), t('Departments ready.'),
            function () { setCustomDept('') })
        }}>{t('Add')}</button>
      </div>
      {customDepartmentExists ? <p className="new-stock-notice">{t('Already exists')}</p> : null}
      <p className="new-stock-setup-summary">{t('Departments')}: {(data?.departments || []).map(function (d) { return d.name }).join(' · ') || t('Nothing here yet.')}</p>
      </SetupSection>
      <SetupSection id="storages" step="2" open={openSetup === 'storages'} onToggle={() => setOpenSetup(openSetup === 'storages' ? '' : 'storages')} title={t('New storage')} description={t('Service storages in front, back storages behind them.')}>
      <label>{t('Name')}<input value={storage.name} onChange={(e) => setStorage({ ...storage, name: e.target.value })} /></label>
      <label>{t('Where?')}<OneSelect value={storage.position} onChange={(e) => setStorage({ ...storage, position: e.target.value })}>
        <option value="service">{t('Service storages')}</option><option value="back">{t('Back storages')}</option></OneSelect></label>
      <div className="new-stock-checks">{(data?.departments || []).map((d) => (
        <label key={d.id}><input type="checkbox" checked={storage.departmentIds.includes(d.id)}
          onChange={() => setStorage({ ...storage, departmentIds: toggle(storage.departmentIds, d.id) })} /> {d.name}</label>))}</div>
      <button type="button" className="primary-btn" disabled={busy || !storage.name.trim()} onClick={() => {
        run(`storage:${JSON.stringify(storage)}`, () => createNewStorage({ workspaceId, ...storage }), t('Storage ready.'),
          function () { setStorage({ name: '', position: 'service', departmentIds: [] }) })
      }}>{t('Create storage')}</button>
      </SetupSection>
      <SetupSection id="suppliers" step="3" open={openSetup === 'suppliers'} onToggle={() => setOpenSetup(openSetup === 'suppliers' ? '' : 'suppliers')} title={t('New supplier')} description={t('Who brings you the products.')}>
      <label>{t('Company')}<input value={supplier.companyName} onChange={(e) => setSupplier({ ...supplier, companyName: e.target.value })} /></label>
      <label>{t('Email')}<input value={supplier.email} onChange={(e) => setSupplier({ ...supplier, email: e.target.value })} /></label>
      <label>{t('Phone')}<input value={supplier.phone} onChange={(e) => setSupplier({ ...supplier, phone: e.target.value })} /></label>
      <button type="button" className="primary-btn" disabled={busy || !supplier.companyName.trim()} onClick={() => {
        run(`supplier:${JSON.stringify(supplier)}`, () => createNewSupplier({ workspaceId, ...supplier }), t('Supplier ready.'),
          function () { setSupplier({ companyName: '', email: '', phone: '', contactPerson: '' }) })
      }}>{t('Create supplier')}</button>
      </SetupSection>
      <SetupSection id="products" step="4" open={openSetup === 'products'} onToggle={() => setOpenSetup(openSetup === 'products' ? '' : 'products')} title={t('New product')} description={t('Put it in a storage, with its target.')}>
      <div className="new-stock-product-groups">
        <section className="new-stock-product-group" aria-labelledby="new-stock-product-group-title">
          <div className="new-stock-product-group-head">
            <h5 id="new-stock-product-group-title">{t('Product')}</h5>
            <p>{t('What it is and where it goes.')}</p>
          </div>
          <label>{t('Product')}<input value={product.name} onChange={(e) => setProduct({ ...product, name: e.target.value })} />
            <small className="new-stock-field-hint">{t('The name as you say it. E.g. Coca-Cola 330ml.')}</small></label>
          {duplicateItems.length ? <p className="new-stock-notice">{t('A product with this name already exists.')} {duplicateSummary}</p> : null}
          <label>{t('Storage')}<OneSelect value={product.storageId} onChange={(e) => setProduct({ ...product, storageId: e.target.value })}>
            <option value="" />{(data?.storages || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</OneSelect>
            <small className="new-stock-field-hint">{t('Where it goes first. E.g. Beverage at the back, or the Bar.')}</small></label>
          <div className="new-stock-product-field">
            <label>{t('Unit')}<input value={presetDisplayValue(product.unit, UNIT_PRESETS)}
              onChange={(e) => setProduct({ ...product, unit: presetInputValue(e.target.value, UNIT_PRESETS) })} /></label>
            <PresetChips presets={UNIT_PRESETS} value={product.unit} label={t('Unit options')}
              onChange={(unit) => setProduct((current) => ({ ...current, unit }))} />
            <small className="new-stock-field-hint">{t('How you count it: bottle, can, kg, litre.')}</small>
          </div>
          <div className="new-stock-product-field">
            <label>{t('Packaging note')}<input value={presetDisplayValue(product.packagingNote, PACKAGING_PRESETS)}
              onChange={(e) => setProduct({ ...product, packagingNote: presetInputValue(e.target.value, PACKAGING_PRESETS) })} /></label>
            <PresetChips presets={PACKAGING_PRESETS} value={product.packagingNote} label={t('Packaging options')}
              onChange={(packagingNote) => setProduct((current) => ({ ...current, packagingNote }))} />
            <small className="new-stock-field-hint">{t('How the supplier brings it. E.g. pack of 24. You still count singles.')}</small>
          </div>
        </section>
        <section className="new-stock-product-group" aria-labelledby="new-stock-supplier-group-title">
          <div className="new-stock-product-group-head">
            <h5 id="new-stock-supplier-group-title">{t('Supplier')}</h5>
            <p>{t('Who brings it.')}</p>
          </div>
          <label>{t('Supplier')}<OneSelect value={product.supplierId} onChange={(e) => setProduct({ ...product, supplierId: e.target.value })}>
            <option value="" />{(data?.suppliers || []).map((s) => <option key={s.id} value={s.id}>{s.company_name}</option>)}</OneSelect>
            <small className="new-stock-field-hint">{t('Pick who brings it, if you already have them.')}</small></label>
          {!product.supplierId ? (
            <div className={`new-stock-new-supplier${newSupplierOpen ? ' is-open' : ''}`}>
              <button type="button" className="new-stock-new-supplier-toggle" aria-expanded={newSupplierOpen}
                aria-controls="new-stock-new-supplier-fields" onClick={toggleNewSupplier}>
                <span>{t('Or new supplier now')}</span>
                {!newSupplierOpen && product.newSupplierName.trim() ? <small>{product.newSupplierName.trim()}</small> : null}
                <span className="new-stock-new-supplier-arrow" aria-hidden="true" />
              </button>
              <div id="new-stock-new-supplier-fields" className="new-stock-new-supplier-fields" hidden={!newSupplierOpen}>
                <label>{t('Company')}<input value={product.newSupplierName} onChange={(e) => setProduct({ ...product, newSupplierName: e.target.value })} />
                  <small className="new-stock-field-hint">{t("The supplier's name. E.g. Lanitis.")}</small></label>
                <label>{t('Email')}<input value={product.newSupplierEmail} onChange={(e) => setProduct({ ...product, newSupplierEmail: e.target.value })} />
                  <small className="new-stock-field-hint">{t('Where the order goes by email. Optional.')}</small></label>
                <label>{t('Phone')}<input value={product.newSupplierPhone} onChange={(e) => setProduct({ ...product, newSupplierPhone: e.target.value })} />
                  <small className="new-stock-field-hint">{t('For WhatsApp or Viber orders. Optional.')}</small></label>
              </div>
            </div>
          ) : null}
        </section>
        <section className="new-stock-product-group" aria-labelledby="new-stock-quantities-group-title">
          <div className="new-stock-product-group-head">
            <h5 id="new-stock-quantities-group-title">{t('Quantities and prices')}</h5>
            <p>{t('How much you want to keep.')}</p>
          </div>
          <label>{t('Target')}<input inputMode="decimal" value={product.target} onChange={(e) => setProduct({ ...product, target: e.target.value })} />
            <small className="new-stock-field-hint">{t(targetHint)}</small></label>
          <label>{t('Opening quantity')}<input inputMode="decimal" value={product.openingQuantity} onChange={(e) => setProduct({ ...product, openingQuantity: e.target.value })} />
            <small className="new-stock-field-hint">{t('How many you have right now. E.g. 5.')}</small></label>
          <label>{t('Cost price')}<input inputMode="decimal" value={product.costPrice} onChange={(e) => setProduct({ ...product, costPrice: e.target.value })} />
            <small className="new-stock-field-hint">{t('What one costs you. E.g. €0.50 per can.')}</small></label>
          <label>{t('Expiry alert days')}<input inputMode="numeric" value={product.expiryAlertDays} onChange={(e) => setProduct({ ...product, expiryAlertDays: e.target.value })} />
            <small className="new-stock-field-hint">{t('How many days before it expires we warn you. E.g. 1 for cream, 30 for soft drinks.')}</small></label>
        </section>
      </div>
      <button type="button" className="primary-btn" disabled={busy || !product.name.trim() || !product.storageId} onClick={() => {
        run(`product:${JSON.stringify(product)}`, (requestId) => createNewProduct({
          requestId, workspaceId, ...product,
          newSupplier: product.newSupplierName.trim() ? {
            companyName: product.newSupplierName, email: product.newSupplierEmail, phone: product.newSupplierPhone,
          } : null,
        }), t('Product ready.'), function () {
          setProduct({ name: '', unit: '', storageId: '', supplierId: '', newSupplierName: '', newSupplierEmail: '', newSupplierPhone: '', target: '', openingQuantity: '', costPrice: '', expiryAlertDays: '', packagingNote: '' })
          setNewSupplierOpen(false)
        })
      }}>{t('Create product')}</button>
      </SetupSection>
      <SetupSection id="access" step="5" open={openSetup === 'access'} onToggle={() => setOpenSetup(openSetup === 'access' ? '' : 'access')} title={t('Team access')} description={t('Who sees what.')}>
      <p>{t('The whole team is here. Choose which departments each person sees. Closed departments stay locked in the database.')}</p>
      <div className="new-stock-access-search">
        <label htmlFor="new-stock-access-search">{t('Search team')}</label>
        <input id="new-stock-access-search" type="search" value={accessSearch} placeholder={t('Name, role or department')}
          onChange={(e) => setAccessSearch(e.target.value)} />{null}
      </div>
      <p className="new-stock-access-count">{t('Whole team')} ({visibleAccessRows.length})</p>
      {visibleAccessRows.map((row) => {
        const member = row.member
        const editable = Boolean(member) && !row.owner && !row.disabledAccount
        const receiving = row.owner || (member && (data?.receivingAccess || []).some(function (r) { return r.workspace_member_id === member.id && r.active }))
        return (
          <div key={row.key} className={`new-stock-member new-stock-access-row${member ? '' : ' is-unlinked'}`}>
            <div className="new-stock-member-head">
              <div><strong>{row.name}</strong>{row.detail ? <small>{row.detail}</small> : null}</div>
              <span className="new-stock-member-badges">
                {row.owner ? <span className="new-stock-access-badge is-owner">{t('Sees everything')}</span> : null}
                {!member ? <span className="new-stock-access-badge">{t('No account yet')}</span> : null}
                {row.disabledAccount ? <span className="new-stock-access-badge">{t('Account disabled')}</span> : null}
                {row.inactive ? <span className="new-stock-access-badge">{t('Inactive')}</span> : null}
              </span>
            </div>
            {!member ? <p className="new-stock-access-note">{t('Invite them and connect their account first. Then you can choose their departments here.')}</p> : null}
            {row.disabledAccount ? <p className="new-stock-access-note">{t('This account is disabled, so its access cannot be changed here.')}</p> : null}
            <div className="new-stock-checks">{(data?.departments || []).map((d) => {
              const access = member && (data?.memberDepartments || []).find((x) => x.workspace_member_id === member.id && x.department_id === d.id)
              return (
                <label key={d.id}><input type="checkbox" checked={row.owner || Boolean(access)} disabled={busy || !editable}
                  onChange={(e) => editable && run(`memberdept:${member.id}:${d.id}:${e.target.checked}`,
                    () => setMemberDepartment({ workspaceId, memberId: member.id, departmentId: d.id, accessLevel: e.target.checked ? 2 : 0 }),
                    t('Saved.'))} /> {d.name}</label>
              )
            })}
            <label><input type="checkbox" checked={Boolean(receiving)} disabled={busy || !editable}
              onChange={(e) => editable && run(`receiving:${member.id}:${e.target.checked}`,
                () => setReceivingAccess({ workspaceId, memberId: member.id, active: e.target.checked }), t('Saved.'))} />
              {t('Can receive deliveries')}</label></div>
          </div>
        )
      })}
      {!visibleAccessRows.length ? <p>{t('No one found. Try another name.')}</p> : null}
      <div className="new-stock-shared-head">
        <h5 className="new-stock-setup-subtitle">{t('Which departments see each storage')}</h5>
        <p>{t('Tick a department to let it see and use that storage. Tick more than one to share it.')}</p>
      </div>
      {(data?.storages || []).map((s) => {
        const deptIds = (data?.storageDepartments || []).filter(function (x) { return x.workspace_storage_id === s.id }).map(function (x) { return x.department_id })
        return (
          <div key={s.id} className="new-stock-member">
            <div className="new-stock-storage-access-head">
              <strong>{s.name}</strong>
              {deptIds.length === 0 ? <span className="new-stock-owner-only-badge">{t('Only you (owner)')}</span> : null}
            </div>
            <div className="new-stock-checks">{(data?.departments || []).map((d) => (
              <label key={d.id}><input type="checkbox" checked={deptIds.includes(d.id)} disabled={busy}
                onChange={(e) => run(`storagedepts:${s.id}:${d.id}:${e.target.checked}`,
                  () => setStorageDepartments({ workspaceId, storageId: s.id,
                    departmentIds: e.target.checked ? [...deptIds, d.id] : deptIds.filter((x) => x !== d.id) }),
                  t('Saved.'))} /> {d.name}</label>))}</div>
          </div>
        )
      })}
      </SetupSection>
    </div>
  )
}
