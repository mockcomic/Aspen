
export type CheckoutStrategy = 'ask' | 'stash' | 'carry'

export function isLocalChangesRejection(message: string): boolean {
  return (
    /local changes to the following files would be overwritten/i.test(message) ||
    /would be overwritten by (?:checkout|merge)/i.test(message) ||
    /overwritten by checkout/i.test(message) ||
    /commit your changes or stash/i.test(message)
  )
}

/**
 * True when the renderer must stop and ask what to do with the uncommitted
 * changes before switching branches. Git usually allows the switch and
 * carries the changes over silently, so asking only after a refusal is not
 * enough — 'ask' confirms up front whenever the tree is dirty. 'stash'
 * resolves it automatically and 'carry' means the user opted out of asking.
 */
export function checkoutNeedsAsk(
  strategy: CheckoutStrategy,
  dirtyFileCount: number
): boolean {
  return strategy === 'ask' && dirtyFileCount > 0
}