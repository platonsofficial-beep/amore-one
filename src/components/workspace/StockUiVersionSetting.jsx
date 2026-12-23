import { useState } from 'react'
import { t } from '../../i18n/i18n'
import { resolveStockUiVersion, STOCK_UI_NEW, STOCK_UI_OLD } from '../../lib/stockUiVersion'
import './stockUiVersion.css'

export function StockUiVersionSetting({ version = STOCK_UI_OLD, onChange, isSaving = false }) {
  const current = resolveStockUiVersion(version)
  const [notice, setNotice] = useState('')

  const choose = async (next) => {
    if (next === current || isSaving || !onChange) return
    setNotice('')
    try {
      await onChange(next)
      setNotice(next === STOCK_UI_NEW
        ? t('New stock is on for this venue.')
        : t('Old stock is on for this venue.'))
    } catch {
      setNotice(t('It did not save. The old stock stays on.'))
    }
  }

  const chooseOld = () => { choose(STOCK_UI_OLD) }
  const chooseNew = () => { choose(STOCK_UI_NEW) }

  return (
    <div className="panel staff-panel workspace-panel stock-ui-version-panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">{t('Stock')}</p>
          <h3>{t('Old or new stock')}</h3>
        </div>
      </div>
      <p className="workspace-module-legend">
        {t('Only the owner can change this. If the new stock does not suit you, turn the old one back on. Nothing is deleted.')}
      </p>
      <div className="stock-ui-version-options" role="group" aria-label={t('Old or new stock')}>
        <button
          type="button"
          className={`stock-ui-version-option${current === STOCK_UI_OLD ? ' is-active' : ''}`}
          aria-pressed={current === STOCK_UI_OLD}
          disabled={isSaving}
          onClick={chooseOld}
        >
          <span>{t('Old stock')}</span>
          <small>{t('What you use now')}</small>
        </button>
        <button
          type="button"
          className={`stock-ui-version-option${current === STOCK_UI_NEW ? ' is-active' : ''}`}
          aria-pressed={current === STOCK_UI_NEW}
          disabled={isSaving}
          onClick={chooseNew}
        >
          <span>{t('New stock')}</span>
          <small>{t('Storages first, in order')}</small>
        </button>
      </div>
      {notice ? <p className="stock-ui-version-notice" role="status">{notice}</p> : null}
    </div>
  )
}

export function NewStockPlaceholder({ isOwner = false, onBackToOld, isSaving = false }) {
  const [notice, setNotice] = useState('')
  const back = async () => {
    setNotice('')
    try {
      await onBackToOld?.()
    } catch {
      setNotice(t('It did not save. The old stock stays on.'))
    }
  }
  return (
    <div className="panel staff-panel workspace-panel stock-ui-version-panel">
      <p className="eyebrow">{t('Stock')}</p>
      <h3>{t('New stock')}</h3>
      <p className="workspace-module-legend">
        {t('The new stock screens are not open yet. Your quantities, orders and history stay as they are.')}
      </p>
      {isOwner ? (
        <button type="button" className="ghost-btn stock-ui-version-back" disabled={isSaving} onClick={back}>
          {t('Back to old stock')}
        </button>
      ) : (
        <p className="stock-ui-version-notice">{t('Ask the owner to turn the old stock back on.')}</p>
      )}
      {notice ? <p className="stock-ui-version-notice" role="status">{notice}</p> : null}
    </div>
  )
}
