
export const UPDATE_REPO_OWNER = 'mockcomic'
export const UPDATE_REPO_NAME = 'Aspen'
export const UPDATE_REPO = `${UPDATE_REPO_OWNER}/${UPDATE_REPO_NAME}`

export const RELEASES_URL = `https://github.com/${UPDATE_REPO}/releases`
export const LATEST_RELEASE_URL = `${RELEASES_URL}/latest`
export const RELEASES_API_URL = `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`

export const TAG_RE = /^[\w.\-+]{1,100}$/
export const SHA256_RE = /^[a-f0-9]{64}$/
export const ASSET_URL_RE = new RegExp(
  '^(?:https://github\\.com/' + UPDATE_REPO + '/releases/download/[\\w.\\-+%]{1,120}/[\\w.\\-+%]{1,120}' +
  '|https://(?:objects|release-assets)\\.githubusercontent\\.com/[^\\s]+)$'
)
export const FINAL_URL_HOSTS = ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']

export const MANIFEST_NAME = 'update-manifest.json'
export const MANIFEST_SIG_NAME = 'update-manifest.json.sig'

export type UpdatePhase =
  | 'checking'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'up-to-date'
  | 'error'

export interface UpdateState {
  readonly phase: UpdatePhase
  readonly version?: string
  readonly kind?: 'version' | 'build'
  readonly authenticated?: boolean
  readonly authReason?: string | null
  readonly percent?: number
  readonly error?: string
  readonly notes?: string
  readonly canInstall: boolean
  readonly installerPath?: string
  readonly releaseUrl: string
}

export interface UpdateCheckResult {
  readonly status: 'up-to-date' | 'available' | 'error'
  readonly currentVersion: string
  readonly version?: string
  readonly kind?: 'version' | 'build'
  readonly releaseSeen: boolean
  readonly releaseUrl: string
  readonly notes?: string
  readonly authenticated?: boolean
  readonly authReason?: string | null
  readonly error?: string
}

export function parseVersionCore(
  raw: string
): { major: number; minor: number; patch: number } | null {
  const match = /^v?(\d{1,4})\.(\d{1,4})\.(\d{1,4})(?:[-+][\w.\-+]*)?$/.exec(String(raw ?? '').trim())
  if (match === null) return null
  const [major, minor, patch] = [Number(match[1]), Number(match[2]), Number(match[3])]
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) {
    return null
  }
  return { major, minor, patch }
}

export function compareVersionCores(
  a: { major: number; minor: number; patch: number } | null,
  b: { major: number; minor: number; patch: number } | null
): number {
  const x = a ?? { major: -1, minor: -1, patch: -1 }
  const y = b ?? { major: -1, minor: -1, patch: -1 }
  for (const k of ['major', 'minor', 'patch'] as const) {
    if (x[k] !== y[k]) return x[k] > y[k] ? 1 : -1
  }
  return 0
}

export function isVersionNewer(current: string, candidate: string): boolean {
  const a = parseVersionCore(current)
  if (a === null) return false
  return compareVersionCores(parseVersionCore(candidate), a) > 0
}

export function releaseUrlFor(tag: string): string {
  return `${RELEASES_URL}/tag/${encodeURIComponent(tag)}`
}

export interface SanitizedAsset {
  readonly name: string
  readonly url: string
  readonly size: number | null
  readonly sha256: string | null
}

export interface SanitizedRelease {
  readonly tag: string
  readonly version: { major: number; minor: number; patch: number } | null
  readonly versionLabel: string
  readonly url: string
  readonly name: string
  readonly publishedAt: string
  readonly draft: boolean
  readonly prerelease: boolean
  readonly assets: readonly SanitizedAsset[]
  readonly manifestPair: 'pair' | 'half' | 'none'
  readonly notes?: string
  authenticated?: boolean
  authReason?: string | null
}

export function sanitizeRelease(raw: unknown): SanitizedRelease | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>
  const tag = typeof obj.tag_name === 'string' ? obj.tag_name.trim()
    : typeof obj.tag === 'string' ? obj.tag.trim() : ''
  if (!TAG_RE.test(tag)) return null
  const publishedRaw = typeof obj.published_at === 'string' ? obj.published_at
    : typeof obj.publishedAt === 'string' ? obj.publishedAt : ''
  const publishedAt = publishedRaw !== '' && Number.isFinite(Date.parse(publishedRaw)) ? publishedRaw : null
  if (publishedAt === null) return null
  const assets: SanitizedAsset[] = []
  let hasManifest = false
  let hasManifestSig = false
  if (Array.isArray(obj.assets)) {
    for (const item of obj.assets as unknown[]) {
      const a = (item !== null && typeof item === 'object' ? item : {}) as Record<string, unknown>
      const name = typeof a.name === 'string' ? a.name.trim() : ''
      const url = (typeof a.browser_download_url === 'string' ? a.browser_download_url
        : typeof a.url === 'string' ? a.url : '').trim()
      if (!TAG_RE.test(name)) continue
      if (!/[\w]/.test(name.replace(/^\.+/, ''))) continue
      if (!ASSET_URL_RE.test(url)) continue
      if (name === MANIFEST_NAME) hasManifest = true
      if (name === MANIFEST_SIG_NAME) hasManifestSig = true
      const d = typeof a.digest === 'string' ? a.digest.trim().toLowerCase() : ''
      const sha256 = /^sha256:[a-f0-9]{64}$/.test(d) ? d.slice(7)
        : SHA256_RE.test(d) ? d
          : typeof a.sha256 === 'string' && SHA256_RE.test(a.sha256) ? a.sha256 : null
      assets.push({ name, url, size: Number.isFinite(+(a.size as number)) ? +(a.size as number) : null, sha256 })
      if (assets.length >= 16) break
    }
  }
  return {
    tag,
    version: parseVersionCore(tag),
    versionLabel: tag.replace(/^v/i, ''),
    url: releaseUrlFor(tag),
    name: typeof obj.name === 'string' ? obj.name.slice(0, 120) : tag,
    publishedAt,
    draft: obj.draft === true,
    prerelease: obj.prerelease === true,
    assets,
    manifestPair: hasManifest && hasManifestSig ? 'pair' : hasManifest || hasManifestSig ? 'half' : 'none',
    notes: releaseNotesFrom(obj).slice(0, 4000)
  }
}

export function decide(
  latest: SanitizedRelease | null,
  localVersion: string,
  appPublishMs: number
): { status: 'none' } | { status: 'up-to-date' } | { status: 'available'; kind: 'version' | 'build' } {
  if (latest === null) return { status: 'none' }
  if (latest.draft || latest.prerelease) return { status: 'none' }
  const local = parseVersionCore(localVersion)
  if (local === null) return { status: 'none' }
  const cmp = compareVersionCores(latest.version, local)
  if (cmp > 0) return { status: 'available', kind: 'version' }
  if (cmp < 0) return { status: 'up-to-date' }
  const publishedMs = Date.parse(latest.publishedAt)
  if (!Number.isFinite(publishedMs) || !Number.isFinite(appPublishMs)) return { status: 'up-to-date' }
  if (publishedMs > appPublishMs) return { status: 'available', kind: 'build' }
  return { status: 'up-to-date' }
}

export function chooseAsset(
  release: SanitizedRelease | null,
  wantPortable: boolean
): SanitizedAsset | null {
  if (release === null) return null
  const list = release.assets.filter(a => a.name !== MANIFEST_NAME && a.name !== MANIFEST_SIG_NAME)
  const want = wantPortable ? /-portable\.exe$/i : /-setup\.exe$/i
  return (
    list.find(a => want.test(a.name) && a.sha256 !== null) ||
    list.find(a => want.test(a.name)) ||
    list.find(a => /\.exe$/i.test(a.name) && a.sha256 !== null) ||
    list.find(a => /\.exe$/i.test(a.name)) ||
    null
  )
}

export interface ManifestAsset {
  readonly name: string
  readonly sha256: string
  readonly size: number | null
}

export interface VerifiedManifest {
  readonly schema: 1
  readonly tag: string
  readonly generatedAt: string
  readonly assets: readonly ManifestAsset[]
}

export function applyManifest(
  rel: SanitizedRelease,
  manifest: VerifiedManifest
): SanitizedRelease {
  const byName = new Map(manifest.assets.map(a => [a.name, a]))
  const assets = rel.assets.map(a => {
    const m = byName.get(a.name)
    if (m === undefined) return { ...a, sha256: null }
    return { ...a, sha256: m.sha256 }
  })
  return { ...rel, assets, authenticated: true, authReason: null }
}

export function releaseNotesFrom(json: Record<string, unknown>): string {
  return typeof json.body === 'string' ? json.body : ''
}
