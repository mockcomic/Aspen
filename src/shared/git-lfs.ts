
export function detectLfsAttributes(gitattributes: string): boolean {
  return /filter=lfs/i.test(gitattributes)
}

export function isLfsMissingError(message: string): boolean {
  return (
    /'lfs' is not a git command/i.test(message) ||
    /git-lfs.*not (found|installed)/i.test(message) ||
    /lfs.*command not found/i.test(message)
  )
}