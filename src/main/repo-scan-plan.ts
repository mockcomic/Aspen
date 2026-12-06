
export function pathKey(rawPath: string): string {
  let key = rawPath.replace(/\\/g, '/')
  while (key.length > 1 && key.endsWith('/')) key = key.slice(0, -1)
  if (process.platform !== 'linux') key = key.toLowerCase()
  return key
}

export function parentKey(key: string): string {
  const cut = key.lastIndexOf('/')
  if (cut <= 0) return ''
  return key.slice(0, cut)
}

export interface ScannedEntry {
  readonly key: string
  readonly path: string
}

export interface ScanPlanInput {
  readonly folderKey: string
  readonly candidates: ReadonlyArray<ScannedEntry>
  readonly stored: ReadonlyArray<ScannedEntry>
  readonly dismissed: ReadonlyArray<ScannedEntry>
}

export interface ScanPlan {
  readonly toAdd: ReadonlyArray<string>
  readonly toRemove: ReadonlyArray<string>
  readonly toUnDismiss: ReadonlyArray<string>
}

export function planScan(input: ScanPlanInput): ScanPlan {
  const candidateKeys = new Set(input.candidates.map(c => c.key))
  const storedKeys = new Set(input.stored.map(s => s.key))
  const dismissedKeys = new Set(input.dismissed.map(d => d.key))

  const toAdd: string[] = []
  for (const c of input.candidates) {
    if (!storedKeys.has(c.key) && !dismissedKeys.has(c.key)) toAdd.push(c.path)
  }

  const toRemove: string[] = []
  for (const s of input.stored) {
    if (parentKey(s.key) !== input.folderKey) continue
    if (!candidateKeys.has(s.key)) toRemove.push(s.path)
  }

  const toUnDismiss: string[] = []
  for (const d of input.dismissed) {
    if (parentKey(d.key) !== input.folderKey) continue
    if (!candidateKeys.has(d.key) && !storedKeys.has(d.key)) {
      toUnDismiss.push(d.path)
    }
  }

  return { toAdd, toRemove, toUnDismiss }
}
