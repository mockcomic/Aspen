import { resolve, sep } from 'path'

export function safeJoin(repoPath: string, path: string): string {
  const root = resolve(repoPath)
  const target = resolve(root, ...path.split('/').filter(p => p.length > 0))
  if (target !== root && !target.startsWith(root + sep)) {
    throw new Error(`Refusing to touch a path outside the repository: ${path}`)
  }
  return target
}
