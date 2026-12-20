/** Typed confirmation phrase for purchase-order cleanup, per app language. */
export const PURCHASE_ORDER_CLEANUP_CONFIRM_PHRASE = 'DELETE PURCHASE ORDERS'
export const PURCHASE_ORDER_CLEANUP_CONFIRM_PHRASE_EL = 'ΔΙΑΓΡΑΦΗ ΠΑΡΑΓΓΕΛΙΩΝ'

/** Phrase shown to the user, following the app language (Platon, 2026-12-20). */
export function purchaseOrderCleanupConfirmPhrase(locale) {
  return locale === 'el'
    ? PURCHASE_ORDER_CLEANUP_CONFIRM_PHRASE_EL
    : PURCHASE_ORDER_CLEANUP_CONFIRM_PHRASE
}

/** Accept either language's phrase so nobody is trapped by a language switch. */
export function isPurchaseOrderCleanupConfirmPhrase(value) {
  const text = `${value ?? ''}`.trim()
  return text === PURCHASE_ORDER_CLEANUP_CONFIRM_PHRASE
    || text === PURCHASE_ORDER_CLEANUP_CONFIRM_PHRASE_EL
}
