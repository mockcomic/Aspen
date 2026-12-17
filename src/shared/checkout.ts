
export type CheckoutStrategy = 'ask' | 'stash'

export function isLocalChangesRejection(message: string): boolean {
  return (
    /local changes to the following files would be overwritten/i.test(message) ||
    /would be overwritten by (?:checkout|merge)/i.test(message) ||
    /overwritten by checkout/i.test(message) ||
    /commit your changes or stash/i.test(message)
  )
}