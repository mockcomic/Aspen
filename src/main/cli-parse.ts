
export type CliCommand =
  | { kind: 'focus' }
  | { kind: 'open'; path: string }
  | { kind: 'clone'; url: string; branch: string | null }

export function parseCliArgs(args: ReadonlyArray<string>): CliCommand {
  const [head, ...rest] = args
  if (head === 'open') {
    const path = rest[0]
    if (path !== undefined && path.trim().length > 0) {
      return { kind: 'open', path: path.trim() }
    }
    return { kind: 'focus' }
  }
  if (head === 'clone') {
    let branch: string | null = null
    const positional: string[] = []
    for (let i = 0; i < rest.length; i += 1) {
      const arg = rest[i] ?? ''
      if (arg === '-b' || arg === '--branch') {
        const value = rest[i + 1]
        if (value === undefined || value.startsWith('-')) return { kind: 'focus' }
        branch = value.trim()
        i += 1
        continue
      }
      if (arg.startsWith('--branch=')) {
        const value = arg.slice('--branch='.length).trim()
        if (value.length === 0) return { kind: 'focus' }
        branch = value
        continue
      }
      positional.push(arg)
    }
    const url = positional[0]
    if (
      url !== undefined &&
      url.trim().length > 0 &&
      !url.startsWith('-')
    ) {
      return { kind: 'clone', url: url.trim(), branch }
    }
    return { kind: 'focus' }
  }
  return { kind: 'focus' }
}