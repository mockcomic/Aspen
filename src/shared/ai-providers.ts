
export interface AiProviderPublic {
  readonly id: string
  readonly label: string
  readonly baseUrl: string
  readonly model: string
  readonly hasKey: boolean
}

export interface AiProviderPatch {
  readonly id: string
  readonly label: string
  readonly baseUrl: string
  readonly model: string
  readonly key?: string | null
}

export interface AiProviderRecord {
  readonly id: string
  readonly label: string
  readonly baseUrl: string
  readonly model: string
}

export interface ProviderKeyPlan {
  readonly records: AiProviderRecord[]

  readonly keyWrites: ReadonlyArray<{ id: string; key: string }>

  readonly keyRemovals: ReadonlyArray<string>
}

export function planProviderKeyWrites(
  existing: ReadonlyArray<AiProviderRecord>,
  patch: ReadonlyArray<AiProviderPatch>
): ProviderKeyPlan {
  const records: AiProviderRecord[] = []
  const keyWrites: Array<{ id: string; key: string }> = []
  const keyRemovals: string[] = []
  const seen = new Set<string>()

  for (const entry of patch) {
    const id = entry.id.trim()
    if (id.length === 0 || seen.has(id)) continue
    seen.add(id)
    records.push({
      id,
      label: entry.label.trim(),
      baseUrl: entry.baseUrl.trim(),
      model: entry.model.trim()
    })
    if (entry.key !== undefined) {
      const key = entry.key
      if (key !== null && key.trim().length > 0) {
        keyWrites.push({ id, key: key.trim() })
      } else {
        keyRemovals.push(id)
      }
    }
  }

  for (const old of existing) {
    if (!seen.has(old.id)) keyRemovals.push(old.id)
  }

  return { records, keyWrites, keyRemovals }
}

export function resolveAiProviderBase(
  providers: ReadonlyArray<AiProviderRecord>,
  selectedProviderId: string | null
): AiProviderRecord | null {
  if (selectedProviderId === null || selectedProviderId.length === 0) {
    return null
  }
  return providers.find(p => p.id === selectedProviderId) ?? null
}