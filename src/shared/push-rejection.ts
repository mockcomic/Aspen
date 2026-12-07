
export const PUSH_NEEDS_PULL_MESSAGE =
  'Push rejected — the remote branch has commits you do not have locally. ' +
  'Pull first, then push again.'

export const PUSH_NEEDS_FORK_MESSAGE =
  'Push rejected — you do not have write access to this repository. ' +
  'Fork it and push to your fork.'

export function isRemoteMovedAhead(stderr: string): boolean {
  if (!/\[rejected\]/.test(stderr)) return false
  return (
    /fetch first/.test(stderr) ||
    /non-fast-forward/.test(stderr) ||
    /tip of your current branch is behind/.test(stderr) ||
    /remote contains work that you do not have/.test(stderr)
  )
}

export function isNeedsPullRejectionMessage(message: string): boolean {
  return message.includes(PUSH_NEEDS_PULL_MESSAGE)
}

export function isNeedsForkRejectionMessage(message: string): boolean {
  return message.includes(PUSH_NEEDS_FORK_MESSAGE)
}

export const NO_ORIGIN_MESSAGE =
  'This repository has no origin remote yet — Publish it first.'

export function isNoOriginMessage(message: string): boolean {
  return message.includes(NO_ORIGIN_MESSAGE)
}

export function isPushPermissionDenied(stderr: string): boolean {
  return (
    /Permission to\s+\S+\s+denied to\s+\S+/.test(stderr) ||
    /returned error: 403\b/.test(stderr) ||
    /Write access to repository not granted/.test(stderr)
  )
}
