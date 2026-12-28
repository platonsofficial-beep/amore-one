import { useEffect, useState } from 'react'
import { useFloorPlanBuilder } from '../hooks/useFloorPlanBuilder'
import { TABLE_TYPES } from '../models/componentCatalog'
import {
  createTableObjectFromType,
  findReferenceTableForShape,
  resolveTableSizeForNewTable,
} from '../models/floorPlanObject'
import { floorBoundaryService } from '../services/FloorBoundaryService'
import { findFreeTablePosition } from '../lib/autoArrangeLayout'
import { PanelHeader } from './PanelHeader'
import { t } from '../../i18n/i18n'

const BASIC_TABLE_SHAPES = ['round', 'square', 'rectangle']

const SHAPE_ADD_LABELS = {
  round: '+ Round table',
  square: '+ Square table',
  rectangle: '+ Rectangle table',
}

export function BuilderToolbox({ onClose, showCloseButton = false, closeLabel = 'Close panel' }) {
  const {
    dispatch,
    state,
    activeFloor,
    activeWorkspaceBounds,
  } = useFloorPlanBuilder()
  const { floors } = state
  const [newAreaName, setNewAreaName] = useState('')
  const [renameValue, setRenameValue] = useState(activeFloor?.label ?? '')

  useEffect(() => {
    setRenameValue(activeFloor?.label ?? '')
  }, [activeFloor?.id, activeFloor?.label])

  const handleCreateArea = () => {
    const label = newAreaName.trim()
    if (!label) return

    dispatch({ type: 'ADD_FLOOR', payload: { label } })
    setNewAreaName('')
  }

  const handleRenameArea = () => {
    const label = renameValue.trim()
    if (!label || label === activeFloor?.label) return

    dispatch({
      type: 'RENAME_FLOOR',
      payload: { floorId: state.activeFloorId, label },
    })
  }

  const handleDeleteArea = () => {
    if (floors.length <= 1) return

    const confirmed = window.confirm(
      t("Delete \"{{name}}\" and remove its tables?", { name: activeFloor.label }),
    )
    if (!confirmed) return

    dispatch({
      type: 'DELETE_FLOOR',
      payload: { floorId: state.activeFloorId },
    })
  }

  const placeTable = (tableType) => {
    const shape = tableType.shape ?? 'round'
    const referenceTable = findReferenceTableForShape({
      objects: state.objects,
      shape,
      floorId: state.activeFloorId,
      selectedTableIds: state.selectedTableIds,
    })
    const size = resolveTableSizeForNewTable(shape, referenceTable)
    // First free spot on the floor, not centre + a diagonal offset per
    // existing table (that stacked every new table on the previous one).
    const freePosition = findFreeTablePosition(
      state.objects,
      state.activeFloorId,
      size,
      activeWorkspaceBounds,
    )
    const centeredPosition = floorBoundaryService.clampToFloor(
      freePosition ?? {
        x: activeWorkspaceBounds.centerX - (size.width / 2),
        y: activeWorkspaceBounds.centerY - (size.height / 2),
      },
      size,
      activeWorkspaceBounds,
    )
    const object = createTableObjectFromType({
      tableType,
      position: centeredPosition,
      floorId: state.activeFloorId,
      areaLabel: activeFloor.label,
      objects: state.objects,
      selectedTableIds: state.selectedTableIds,
      size,
      floors,
    })

    dispatch({ type: 'ADD_OBJECT', payload: { object } })
  }

  const isEditing = state.mode === 'editing'
  const basicTableTypes = TABLE_TYPES.filter((tableType) => (
    BASIC_TABLE_SHAPES.includes(tableType.shape)
  ))

  return (
    <aside className={`fpb-toolbox fpb-toolbox-simple${isEditing ? '' : ' is-locked'}`} aria-label={t("Floor plan builder")}>
      <div className="fpb-toolbox-scroll">
        <PanelHeader
          eyebrow={t("Restaurant")}
          title={t("Areas")}
          onClose={onClose}
          showClose={showCloseButton}
          closeLabel={closeLabel}
        />

        <div className="fpb-area-panel">
          <label className="fpb-area-field">
            <span>{t("Rename area")}</span>
            <input
              type="text"
              value={renameValue}
              onChange={(event) => setRenameValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') handleRenameArea()
              }}
              disabled={!isEditing}
            />
          </label>
          <button
            type="button"
            className="fpb-area-action-btn"
            onClick={handleRenameArea}
            disabled={!isEditing || !renameValue.trim() || renameValue.trim() === activeFloor?.label}
          >
            {t("Rename area")}
          </button>

          <label className="fpb-area-field">
            <span>{t("New area")}</span>
            <input
              type="text"
              value={newAreaName}
              onChange={(event) => setNewAreaName(event.target.value)}
              placeholder={t("e.g. Patio")}
              onKeyDown={(event) => {
                if (event.key === 'Enter') handleCreateArea()
              }}
              disabled={!isEditing}
            />
          </label>
          <button
            type="button"
            className="fpb-area-action-btn"
            data-help="setup.create-area"
            onClick={handleCreateArea}
            disabled={!isEditing || !newAreaName.trim()}
          >
            {t("Create area")}
          </button>

          <button
            type="button"
            className="fpb-area-action-btn fpb-area-action-btn-danger"
            onClick={handleDeleteArea}
            disabled={!isEditing || floors.length <= 1}
          >
            {t("Delete area")}
          </button>

          <div className="fpb-area-toggles" role="group" aria-label={t("Online booking for this area")}>
            <button
              type="button"
              className={`fpb-area-toggle${activeFloor?.smoking ? ' is-on' : ''}`}
              aria-pressed={Boolean(activeFloor?.smoking)}
              disabled={!isEditing}
              onClick={() => dispatch({
                type: 'UPDATE_FLOOR_ONLINE',
                payload: { floorId: state.activeFloorId, smoking: !activeFloor?.smoking },
              })}
            >
              <span>{t("Smoking")}</span>
              <strong>{activeFloor?.smoking ? t("Yes") : t("No")}</strong>
            </button>
            <button
              type="button"
              className={`fpb-area-toggle${activeFloor?.onlineBookingVisible ? ' is-on' : ''}`}
              aria-pressed={Boolean(activeFloor?.onlineBookingVisible)}
              disabled={!isEditing}
              onClick={() => dispatch({
                type: 'UPDATE_FLOOR_ONLINE',
                payload: {
                  floorId: state.activeFloorId,
                  onlineBookingVisible: !activeFloor?.onlineBookingVisible,
                },
              })}
            >
              <span>{t("Visible for online booking")}</span>
              <strong>{activeFloor?.onlineBookingVisible ? t("Yes") : t("No")}</strong>
            </button>
          </div>
        </div>

        <div className="fpb-panel-header fpb-panel-header-spaced">
          <p className="fpb-panel-eyebrow">{t("Floor plan")}</p>
          <h2 className="fpb-panel-title">{t("Tables")}</h2>
        </div>

        <div className="fpb-toolbox-table-actions" aria-label={t("Add tables")}>
          {basicTableTypes.map((tableType) => (
            <button
              key={tableType.id}
              type="button"
              className="fpb-toolbox-add-shape-btn"
              data-help={tableType.id === basicTableTypes[0]?.id ? 'setup.add-table' : undefined}
              disabled={!isEditing}
              onClick={() => placeTable(tableType)}
            >
              {t(SHAPE_ADD_LABELS[tableType.shape] ?? `+ ${tableType.label}`)}
            </button>
          ))}
        </div>

        <p className="fpb-toolbox-hint">
          {isEditing
            ? <>{t("Adds a table to the center of")} <strong>{activeFloor?.label}</strong>. {t("Drag to move, tap to edit properties.")}</>
            : t("Layout is locked in view mode. Click Edit layout to make changes.")}
        </p>
      </div>
    </aside>
  )
}
