import { getTodayAttentionItemA11y } from '../../lib/todayAttentionNavigation'
import { getTodayAttentionRowBadge } from '../../lib/todayAttentionPresentationUtils'
import { t } from '../../i18n/i18n'

export function TodayAttentionListItem({
  item,
  attentionPermissions = {},
  onAttentionItemClick,
  onCompleteAttentionItem,
  variant = 'desktop',
  category = '',
}) {
  const { isActionable, actionLabel } = getTodayAttentionItemA11y(item, attentionPermissions)
  const tone = item?.tone ?? 'default'
  const badge = getTodayAttentionRowBadge(item)
  const isMobile = variant === 'mobile'

  const itemClassName = [
    isMobile ? 'mobile-manager-attention-item mobile-manager-priority-item' : 'today-attention-item',
    `tone-${tone}`,
    isMobile && category ? `category-${category}` : '',
    isActionable ? 'is-actionable' : 'is-static',
  ].filter(Boolean).join(' ')

  const triggerClassName = isMobile
    ? 'mobile-manager-attention-trigger is-tappable'
    : 'today-attention-trigger is-tappable'

  const inlineActionLabel = item?.actionLabel
    || (item?.key === 'schedule-issues' ? t("Assign") : '')
    || (item?.key?.startsWith('orders:') ? t("Receive") : '')

  const copy = isMobile ? (
    <>
      <span className={`mobile-manager-priority-dot tone-${tone}`} aria-hidden="true" />
      <div className="mobile-manager-attention-copy" aria-hidden={isActionable ? 'true' : undefined}>
        <strong>{t(item.label)}</strong>
        <span>{t(item.detail)}</span>
      </div>
      {badge ? (
        <span className={`today-attention-row-badge tone-${tone}`}>{badge}</span>
      ) : null}
    </>
  ) : (
    <span className="today-attention-copy" aria-hidden={isActionable ? 'true' : undefined}>
      <span className="today-attention-row-top">
        <strong className="today-attention-row-title">{t(item.label)}</strong>
        {badge ? (
          <span className={`today-attention-row-badge tone-${tone}`}>{badge}</span>
        ) : null}
      </span>
      {item.detail ? (
        <span className="today-attention-row-subtitle">{t(item.detail)}</span>
      ) : null}
    </span>
  )

  return (
    <li className={itemClassName}>
      {isActionable ? (
        <button
          type="button"
          className={triggerClassName}
          aria-label={actionLabel}
          onClick={() => onAttentionItemClick?.(item)}
        >
          {copy}
        </button>
      ) : copy}
      {inlineActionLabel && isActionable && !item?.canComplete ? (
        <button
          type="button"
          className="today-attention-action-btn"
          onClick={(event) => {
            event.stopPropagation()
            onAttentionItemClick?.(item)
          }}
        >
          {t(inlineActionLabel)}
        </button>
      ) : null}
      {item?.canComplete ? (
        <button
          type="button"
          className="today-attention-complete-btn"
          onClick={(event) => {
            event.stopPropagation()
            onCompleteAttentionItem?.(item)
          }}
        >
          {t("Complete")}
        </button>
      ) : null}
    </li>
  )
}
