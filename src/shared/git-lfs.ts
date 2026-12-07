/**
 * Pure Git LFS helpers (GD's lib/git/lfs.ts): attribute detection and
 * missing-binary error matching.
 */

/** True when a .gitattributes body routes files through the LFS filter. */
export function detectLfsAttributes(gitattributes: string): boolean {
  return /filter=lfs/i.test(gitattributes)
}

/** True when git reports the lfs subcommand / git-lfs binary as missing. */
export function isLfsMissingError(message: string): boolean {
  return (
    /'lfs' is not a git command/i.test(message) ||
    /git-lfs.*not (found|installed)/i.test(message) ||
    /lfs.*command not found/i.test(message)
  )
}