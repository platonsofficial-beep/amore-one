import { useState } from 'react'
import { t } from '../../i18n/i18n'
import { SetupGuideReplayButton, TutorialSettings } from '../../setupGuide/SetupGuideUI'
import { StockUiVersionSetting } from './StockUiVersionSetting'

const APP_NAME = typeof __APP_NAME__ !== 'undefined' ? __APP_NAME__ : 'ONE'
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'v1.0.0-core'

const MODULE_ROWS = [
  { key: 'reservations', label: 'Reservations' },
  { key: 'schedule', label: 'Schedule' },
  { key: 'tasks', label: 'Tasks' },
  { key: 'stock', label: 'Stock' },
  { key: 'suppliers', label: 'Suppliers', detail: 'Part of Stock' },
  { key: 'reports', label: 'Insights' },
]

function resolveModuleStatus(connected) {
  if (connected === true) return { label: 'Connected', tone: 'connected' }
  if (connected === false) return { label: 'Not connected', tone: 'disconnected' }
  return { label: 'No live check', tone: 'available' }
}

function BuildInfoBadge() {
  const [copyMessage, setCopyMessage] = useState('')

  const handleCopyBuildInfo = async () => {
    const copyText = [
      APP_NAME,
      `Version ${APP_VERSION}`,
    ].join('\n')

    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(copyText)
      } else {
        const fallbackTextArea = document.createElement('textarea')
        fallbackTextArea.value = copyText
        document.body.appendChild(fallbackTextArea)
        fallbackTextArea.select()
        document.execCommand('copy')
        document.body.removeChild(fallbackTextArea)
      }

      setCopyMessage('Copied')
      setTimeout(() => setCopyMessage(''), 1800)
    } catch {
      setCopyMessage('Copy failed')
      setTimeout(() => setCopyMessage(''), 1800)
    }
  }

  return (
    <div className="build-info-badge workspace-build-info">
      <div>
        <p className="build-info-name">{APP_NAME}</p>
        <p className="build-info-version">{t("Version {{version}}", { version: APP_VERSION })}</p>
      </div>
      <button type="button" className="ghost-btn small build-copy-btn workspace-action-btn" onClick={handleCopyBuildInfo}>
        {t("Copy Build Info")}
      </button>
      {copyMessage ? <small className="build-copy-note">{t(copyMessage)}</small> : null}
    </div>
  )
}

export function WorkspaceSystemSection({ moduleConnections = {}, userId = '', workspaceId = '', stockUiVersion = null, isSavingStockUiVersion = false, onStockUiVersionChange = null }) {
  return (
    <>
      <div className="workspace-section-header">
        <div>
          <p className="eyebrow">{t("Venue")}</p>
          <h3 className="workspace-section-heading">
            <span className="workspace-section-icon" aria-hidden="true">⚙️</span>
            {t("System")}
          </h3>
          <p className="workspace-section-subtitle">
            {t("Application build, and whether each module has live data loaded.")}
          </p>
        </div>
      </div>

      <div className="panel staff-panel workspace-panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">{t("Application")}</p>
            <h3>{t("Build info")}</h3>
          </div>
        </div>
        <BuildInfoBadge />
      </div>

      {stockUiVersion ? (
        <StockUiVersionSetting
          version={stockUiVersion}
          isSaving={isSavingStockUiVersion}
          onChange={onStockUiVersionChange}
        />
      ) : null}

      <div className="panel staff-panel workspace-panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">{t("Modules")}</p>
            <h3>{t("Connection status")}</h3>
          </div>
        </div>
        <p className="workspace-module-legend">
          {t("Connected means live data is loaded. Not connected means that data is not ready. No live check means the module is in ONE and this list does not probe a separate connection.")}
        </p>
        <ul className="workspace-module-list">
          {MODULE_ROWS.map(({ key, label, detail }) => {
            const status = resolveModuleStatus(moduleConnections[key])

            return (
              <li key={key} className="workspace-module-row">
                <span className="workspace-module-label">
                  {t(label)}
                  {detail ? <span className="workspace-module-detail">{t(detail)}</span> : null}
                </span>
                <span className={`workspace-module-status workspace-module-status-${status.tone}`}>
                  {t(status.label)}
                </span>
              </li>
            )
          })}
        </ul>
        <SetupGuideReplayButton />
        <TutorialSettings userId={userId} workspaceId={workspaceId} />
      </div>
    </>
  )
}
