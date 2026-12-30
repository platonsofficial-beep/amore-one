import { useFloorPlanBuilder } from '../hooks/useFloorPlanBuilder'
import { getAdjacentAreaId } from '../models/floorPlans'
import { t } from '../../i18n/i18n'

import { OneSelect } from '../../components/OneSelect'
export function BuilderToolbar({ onBack, onViewFit }) {
  const { state, dispatch, activeFloor } = useFloorPlanBuilder()
  const { floors } = state
  const isEditing = state.mode === 'editing'

  const switchArea = (direction) => {
    dispatch({
      type: 'SET_ACTIVE_FLOOR',
      payload: {
        floorId: getAdjacentAreaId(floors, state.activeFloorId, direction),
      },
    })
  }

  return (
    <header className="fpb-toolbar fpb-toolbar-simple" aria-label={t("Floor plan builder")}>
      <div className="fpb-toolbar-group">
        <button type="button" className="fpb-toolbar-btn" onClick={onBack}>
          {t('← Back')}
        </button>
      </div>

      <div className="fpb-toolbar-group fpb-area-switcher">
        <button
          type="button"
          className="fpb-area-nav-btn"
          onClick={() => switchArea('prev')}
          aria-label={t("Previous area")}
        >
          ‹
        </button>

        <label className="fpb-floor-select">
          <span className="sr-only">{t("Restaurant area")}</span>
          <OneSelect
            className="fpb-floor-select-input"
            value={state.activeFloorId}
            onChange={(event) => dispatch({
              type: 'SET_ACTIVE_FLOOR',
              payload: { floorId: event.target.value },
            })}
          >
            {floors.map((floor) => (
              <option key={floor.id} value={floor.id}>{floor.label}</option>
            ))}
          </OneSelect>
          <span className="fpb-floor-select-chevron" aria-hidden="true">▾</span>
        </label>

        <button
          type="button"
          className="fpb-area-nav-btn"
          onClick={() => switchArea('next')}
          aria-label={t("Next area")}
        >
          ›
        </button>
      </div>

      <div className="fpb-toolbar-group fpb-toolbar-area-label">
        <span className="fpb-area-current-label">{activeFloor.label}</span>
      </div>

      <div className="fpb-toolbar-group fpb-toolbar-actions-end">
        {isEditing ? (
          <>
            <button
              type="button"
              className={`fpb-toolbar-btn fpb-toolbar-btn-touch${state.multiSelectEnabled ? ' is-active' : ''}`}
              onClick={() => dispatch({
                type: 'SET_MULTI_SELECT_ENABLED',
                payload: { enabled: !state.multiSelectEnabled },
              })}
              aria-pressed={state.multiSelectEnabled}
            >
              {t("Select multiple")}
            </button>
            <button
              type="button"
              className="fpb-toolbar-btn"
              onClick={onViewFit}
              aria-label={t("Fit to view")}
            >
              {t("Fit")}
            </button>
            <button
              type="button"
              className="fpb-toolbar-btn fpb-toolbar-btn-primary"
              onClick={() => dispatch({ type: 'AUTO_ARRANGE_AND_PUBLISH' })}
            >
              {t("Auto arrange layout")}
            </button>
            <button
              type="button"
              className="fpb-toolbar-btn"
              onClick={() => dispatch({ type: 'CANCEL_EDITING' })}
            >
              {t("Cancel changes")}
            </button>
            <button
              type="button"
              className="fpb-toolbar-btn"
              onClick={() => dispatch({ type: 'SAVE_LAYOUT' })}
            >
              {t("Save layout")}
            </button>
            <button
              type="button"
              className="fpb-toolbar-btn"
              onClick={() => dispatch({ type: 'PUBLISH_LAYOUT' })}
            >
              {t("Publish to reservations")}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="fpb-toolbar-btn"
              onClick={onViewFit}
              aria-label={t("Fit to view")}
            >
              {t("Fit")}
            </button>
            <button
              type="button"
              className="fpb-toolbar-btn fpb-toolbar-btn-primary"
              onClick={() => dispatch({ type: 'START_EDITING' })}
            >
              {t("Edit layout")}
            </button>
            <button
              type="button"
              className="fpb-toolbar-btn"
              onClick={() => dispatch({ type: 'PUBLISH_LAYOUT' })}
            >
              {t("Publish to reservations")}
            </button>
          </>
        )}
        <span className={`fpb-mode-badge${isEditing ? '' : ' is-preview'}`}>
          {isEditing ? t("Edit mode") : t("View mode")}
        </span>
      </div>
    </header>
  )
}
