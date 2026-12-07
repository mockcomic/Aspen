/**
 * BYOK AI provider profiles (GD's lib/copilot/byok.ts + copilot-custom-providers-dialog).
 * Pure types + planning helpers; key material never lives here — settings.ts
 * stores each provider key in its own safeStorage-encrypted secret file.
 */

/** A provider profile as the renderer sees it (no key material). */
export interface AiProviderPublic {
  readonly id: string
  readonly label: string
  readonly baseUrl: string
  readonly model: string
  readonly hasKey: boolean
}

/** A provider profile edit from the renderer. `key` semantics:
 *  - string: set/replace the key
 *  - null: remove the key
 *  - undefined: keep the existing key
 */
export interface AiProviderPatch {
  readonly id: string
  readonly label: string
  readonly baseUrl: string
  readonly model: string
  readonly key?: string | null
}

/** Stored provider record (keys live in secret files, referenced by id). */
export interface AiProviderRecord {
  readonly id: string
  readonly label: string
  readonly baseUrl: string
  readonly model: string
}

export interface ProviderKeyPlan {
  readonly records: AiProviderRecord[]
  /** Keys to write (encrypted by the caller), per provider id. */
  readonly keyWrites: ReadonlyArray<{ id: string; key: string }>
  /** Provider ids whose key file must be removed. */
  readonly keyRemovals: ReadonlyArray<string>
}

/**
 * Plans the whole-provider-list replacement: which records to store, which
 * keys to write, and which removed/blanked keys to delete.
 */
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

  // Providers that disappeared from the patch lose their key files.
  for (const old of existing) {
    if (!seen.has(old.id)) keyRemovals.push(old.id)
  }

  return { records, keyWrites, keyRemovals }
}

/** Resolves the active provider (selected id wins; null = legacy fields). */
export function resolveAiProviderBase(
  providers: ReadonlyArray<AiProviderRecord>,
  selectedProviderId: string | null
): AiProviderRecord | null {
  if (selectedProviderId === null || selectedProviderId.length === 0) {
    return null
  }
  return providers.find(p => p.id === selectedProviderId) ?? null
}