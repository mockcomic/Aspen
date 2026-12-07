/**
 * Checkout strategy helpers (GD's models/uncommitted-changes-strategy.ts):
 * git refuses a branch switch when local changes would be overwritten —
 * this recognizes that rejection so the store can offer the strategy dialog.
 */

export type CheckoutStrategy = 'ask' | 'stash'

export function isLocalChangesRejection(message: string): boolean {
  return (
    /local changes/i.test(message) ||
    /would be overwritten/i.test(message) ||
    /overwritten by checkout/i.test(message) ||
    /commit your changes or stash/i.test(message)
  )
}