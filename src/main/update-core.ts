import { createHash, createPublicKey, verify as ed25519Verify } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { spawn } from 'node:child_process'
import {
  applyManifest,
  ASSET_URL_RE,
  decide,
  FINAL_URL_HOSTS,
  MANIFEST_NAME,
  MANIFEST_SIG_NAME,
  RELEASES_API_URL,
  RELEASES_URL,
  sanitizeRelease,
  SHA256_RE,
  TAG_RE,
  UPDATE_REPO,
  type ManifestAsset,
  type SanitizedAsset,
  type SanitizedRelease,
  type VerifiedManifest
} from '../shared/updates'

const FETCH_TIMEOUT_MS = 12_000
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000
const JSON_MAX_BYTES = 256 * 1024
const MANIFEST_MAX_BYTES = 64 * 1024
const DOWNLOAD_MAX_BYTES = 512 * 1024 * 1024

import TRUSTED_KEY_RAW from './update-key.pub.pem?raw'
const TRUSTED_KEY_PEM: string | null =
  typeof TRUSTED_KEY_RAW === 'string' && TRUSTED_KEY_RAW.includes('BEGIN PUBLIC KEY')
    ? TRUSTED_KEY_RAW
    : null


export interface FetchInit {
  readonly headers?: Record<string, string>
  readonly signal?: AbortSignal
  readonly redirect?: 'follow' | 'manual' | 'error'
}

export interface FetchLike {
  (url: string, init?: FetchInit): Promise<Response>
}

function makeFetch(timeoutMs: number): FetchLike {
  return (url, init) =>
    fetch(url, {
      ...(init ?? {}),
      cache: 'no-store',
      signal: init?.signal ?? AbortSignal.timeout(timeoutMs)
    })
}

const defaultFetch: FetchLike = makeFetch(FETCH_TIMEOUT_MS)
const downloadFetch: FetchLike = makeFetch(DOWNLOAD_TIMEOUT_MS)


async function readCapped(
  res: Response,
  maxBytes: number
): Promise<{ buf?: Buffer; overflow: boolean; failed: boolean }> {
  if (!res.body) return { overflow: false, failed: false }
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    let done = false
    let value: Uint8Array | undefined
    try {
      const r = await reader.read()
      done = r.done
      value = r.value
    } catch {
      return { overflow: false, failed: true }
    }
    if (done) break
    if (value === undefined) continue
    total += value.byteLength
    if (total > maxBytes) return { overflow: true, failed: false }
    chunks.push(value)
  }
  return { buf: Buffer.concat(chunks), overflow: false, failed: false }
}


let infoCachePath: string | null = null
let latest: SanitizedRelease | null = null
let lastCheckMs = 0
let lastError: string | null = null
let checking: Promise<CheckOutcome> | null = null

const verifiedDownloads = new Set<string>()

export function configure(cacheDir: string | null): void {
  infoCachePath = cacheDir === null ? null : join(cacheDir, 'update-info.json')
  loadCache()
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function loadCache(): void {
  if (infoCachePath === null) return
  try {
    const raw: unknown = JSON.parse(readFileSync(infoCachePath, 'utf8'))
    if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
      const rec = raw as Record<string, unknown>
      latest = sanitizeRelease(rec.release ?? null)
      if (latest !== null) delete (latest as { authenticated?: boolean }).authenticated
      const ms = rec.lastCheckMs
      if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) lastCheckMs = ms
    }
  } catch {
  }
}

function saveCache(): void {
  if (infoCachePath === null || latest === null) return
  try {
    mkdirSync(dirname(infoCachePath), { recursive: true })
    const tmp = infoCachePath + '.tmp'
    writeFileSync(tmp, JSON.stringify({ lastCheckMs, release: latest }, null, 1), 'utf8')
    renameSync(tmp, infoCachePath)
  } catch {
  }
}


export function verifyManifest(
  bytes: Buffer,
  sigB64: string,
  expectTag: string,
  opts: { keyPem?: string | null } = {}
): { ok: true; manifest: VerifiedManifest } | { ok: false; reason: string } {
  const fail = (reason: string): { ok: false; reason: string } => ({ ok: false, reason })
  const keyPem = opts.keyPem === undefined ? TRUSTED_KEY_PEM : opts.keyPem
  if (!keyPem) return fail('no signing key is bundled with this build')
  if (!Buffer.isBuffer(bytes)) return fail('manifest is not bytes')
  if (bytes.length === 0 || bytes.length > MANIFEST_MAX_BYTES) return fail('manifest size is invalid')
  if (typeof sigB64 !== 'string' || !/^[A-Za-z0-9+/=\s]{64,128}$/.test(sigB64.trim())) {
    return fail('signature is malformed')
  }
  const sig = Buffer.from(sigB64.trim(), 'base64')
  if (sig.length !== 64) return fail('signature is malformed')
  let pub: ReturnType<typeof createPublicKey>
  try {
    pub = createPublicKey(keyPem)
  } catch {
    return fail('the bundled signing key is unreadable')
  }
  let ok = false
  try {
    ok = ed25519Verify(null, bytes, pub, sig)
  } catch {
    ok = false
  }
  if (!ok) return fail('signature does not verify (tampered manifest or the wrong key)')
  let raw: unknown
  try {
    raw = JSON.parse(bytes.toString('utf8'))
  } catch {
    return fail('manifest is not valid JSON')
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return fail('manifest is not an object')
  const m = raw as Record<string, unknown>
  if (m.schema !== 1) return fail('manifest schema is not understood by this build')
  const LEGACY_REPOS = ['mockcomic/BetterGitHub']
  if (m.repo !== UPDATE_REPO && !LEGACY_REPOS.includes(String(m.repo))) {
    return fail('manifest was signed for a different repository')
  }
  if (typeof m.tag !== 'string' || m.tag !== expectTag) return fail('manifest was signed for a different release')
  if (!Number.isFinite(Date.parse(String(m.generatedAt ?? '')))) return fail('manifest carries no valid date')
  if (!Array.isArray(m.assets) || m.assets.length === 0 || m.assets.length > 16) {
    return fail('manifest lists no usable files')
  }
  const assets: ManifestAsset[] = []
  for (const item of m.assets as unknown[]) {
    const a = (item !== null && typeof item === 'object' ? item : {}) as Record<string, unknown>
    const name = typeof a.name === 'string' ? a.name : ''
    const sha256 = typeof a.sha256 === 'string' ? a.sha256.toLowerCase() : ''
    if (!TAG_RE.test(name) || !/[\w]/.test(name.replace(/^\.+/, ''))) {
      return fail('manifest carries a bad file name')
    }
    if (!SHA256_RE.test(sha256)) return fail('manifest carries a bad checksum')
    assets.push({ name, sha256, size: Number.isFinite(+(a.size as number)) && +(a.size as number) >= 0 ? +(a.size as number) : null })
  }
  return { ok: true, manifest: { schema: 1, tag: m.tag, generatedAt: String(m.generatedAt), assets } }
}

async function fetchAssetBytes(
  asset: SanitizedAsset,
  doFetch: FetchLike,
  maxBytes: number
): Promise<Buffer | null> {
  try {
    const res = await doFetch(asset.url, {
      redirect: 'follow',
      headers: { 'User-Agent': `aspen/${'update-manifest'}` }
    })
    if (!res || !res.ok) return null
    if (typeof res.url === 'string' && res.url !== '') {
      try {
        const u = new URL(res.url)
        if (u.protocol !== 'https:' || !FINAL_URL_HOSTS.includes(u.hostname)) return null
      } catch {
        return null
      }
    }
    const got = await readCapped(res, maxBytes)
    if (got.overflow || got.failed || got.buf === undefined) return null
    return got.buf
  } catch {
    return null
  }
}


export interface CheckOutcome {
  readonly ok: boolean
  readonly status: 'available' | 'up-to-date' | 'none' | 'error'
  readonly kind?: 'version' | 'build'
  readonly error?: string
}

export interface CheckOptions {
  appVersion: string
  appPublishMs?: number
  fetchImpl?: FetchLike
  headers?: Record<string, string>
  verifyKeyPem?: string | null
}

export async function check(opts: CheckOptions): Promise<CheckOutcome> {
  const doFetch = opts.fetchImpl ?? defaultFetch
  if (checking !== null) return checking
  const run = (async (): Promise<CheckOutcome> => {
    try {
      const res = await doFetch(RELEASES_API_URL, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `aspen/update-check (${opts.appVersion || 'dev'})`,
          ...(opts.headers ?? {})
        }
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const got = await readCapped(res, JSON_MAX_BYTES)
      if (got.overflow) throw new Error('release metadata over byte cap')
      if (got.failed || got.buf === undefined) throw new Error('unreadable response')
      let parsed: unknown
      try {
        parsed = JSON.parse(got.buf.toString('utf8'))
      } catch {
        throw new Error('GitHub returned a release payload Aspen could not read')
      }
      const rel = sanitizeRelease(parsed)
      lastCheckMs = Date.now()
      lastError = null
      if (rel === null || rel.draft || rel.prerelease) {
        latest = null
        return { ok: true, status: 'none' }
      }
      rel.authenticated = false
      rel.authReason = rel.manifestPair === 'none' ? 'no manifest' : 'no valid manifest'
      if (rel.manifestPair === 'pair') {
        const mA = rel.assets.find(a => a.name === MANIFEST_NAME)
        const mS = rel.assets.find(a => a.name === MANIFEST_SIG_NAME)
        if (mA && mS) {
          const [manifestBytes, sigBytes] = await Promise.all([
            fetchAssetBytes(mA, doFetch, MANIFEST_MAX_BYTES),
            fetchAssetBytes(mS, doFetch, 1024)
          ])
          if (manifestBytes !== null && sigBytes !== null) {
            const v = verifyManifest(manifestBytes, sigBytes.toString('utf8').trim(), rel.tag, {
              keyPem: opts.verifyKeyPem
            })
            if (v.ok) Object.assign(rel, applyManifest(rel, v.manifest))
            else rel.authReason = v.reason
          }
        }
      }
      latest = rel
      saveCache()
      const verdict = decide(
        rel,
        opts.appVersion,
        Number.isFinite(+(opts.appPublishMs ?? NaN)) ? +opts.appPublishMs! : NaN
      )
      if (verdict.status === 'available') return { ok: true, ...verdict }
      if (verdict.status === 'up-to-date') return { ok: true, status: 'up-to-date' }
      return { ok: true, status: 'none' }
    } catch (err) {
      lastError = messageOf(err)
      return { ok: false, status: 'error', error: lastError }
    } finally {
      checking = null
    }
  })()
  checking = run
  return run
}

export function snapshot(appVersion: string, appPublishMs?: number): {
  release: SanitizedRelease | null
  verdict: ReturnType<typeof decide>
  lastCheckMs: number
  error: string | null
} {
  const verdict = latest !== null
    ? decide(
        latest,
        appVersion,
        Number.isFinite(+(appPublishMs ?? NaN)) ? +(appPublishMs as number) : NaN
      )
    : ({ status: 'none' } as const)
  return { release: latest, verdict, lastCheckMs, error: latest === null ? lastError : null }
}


export interface DownloadOptions {
  asset: SanitizedAsset
  authenticated: boolean
  destDir: string
  tag?: string
  fetchImpl?: FetchLike
  onProgress?: (p: { pct: number | null; bytes: number; total: number | null }) => void
  maxBytes?: number
}

export type DownloadResult =
  | { ok: true; path: string; size: number; sha256: string; verified: true }
  | { ok: false; error: string }

export async function download(opts: DownloadOptions): Promise<DownloadResult> {
  const { asset } = opts
  if (
    typeof asset?.url !== 'string' ||
    typeof asset.name !== 'string' ||
    !TAG_RE.test(asset.name) ||
    !assetLooksDownloadable(asset.url)
  ) {
    return { ok: false, error: 'no downloadable file in that release' }
  }
  if (opts.authenticated !== true) {
    return { ok: false, error: 'that update is not authenticated; open the release page instead' }
  }
  if (typeof asset.sha256 !== 'string' || !SHA256_RE.test(asset.sha256)) {
    return { ok: false, error: 'no published checksum for that file' }
  }
  const destDir = typeof opts.destDir === 'string' ? opts.destDir : ''
  if (destDir === '') return { ok: false, error: 'no Downloads folder to write to' }
  const doFetch = opts.fetchImpl ?? downloadFetch
  const maxBytes = opts.maxBytes !== undefined && Number.isFinite(+opts.maxBytes) && +opts.maxBytes > 0
    ? +opts.maxBytes
    : DOWNLOAD_MAX_BYTES
  const base = basename(asset.name)
  const finalPath = join(destDir, base)
  const partPath = finalPath + '.part'
  const total = Number.isFinite(+(asset.size ?? NaN)) && +(asset.size as number) > 0 ? +(asset.size as number) : null

  let bytes = 0
  let lastPct: number | null = -1
  let out: ReturnType<typeof createWriteStream> | null = null
  try {
    mkdirSync(destDir, { recursive: true })
    const res = await doFetch(asset.url, {
      redirect: 'follow',
      headers: { 'User-Agent': 'aspen/update-download' }
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    if (!res.body) throw new Error('empty response')
    const finalUrl = typeof res.url === 'string' && res.url !== '' ? res.url : asset.url
    let u: URL
    try {
      u = new URL(finalUrl)
    } catch {
      throw new Error('unreadable redirect target')
    }
    if (u.protocol !== 'https:' || !FINAL_URL_HOSTS.includes(u.hostname)) {
      throw new Error('download left the update hosts')
    }
    const hash = createHash('sha256')
    try {
      rmSync(partPath, { force: true })
    } catch {
    }
    out = createWriteStream(partPath)
    out.on('error', () => undefined)
    const reader = res.body.getReader()
    for (;;) {
      const r = await reader.read()
      if (r.done) break
      if (r.value === undefined) continue
      const chunk = Buffer.from(r.value.buffer, r.value.byteOffset, r.value.byteLength)
      bytes += chunk.length
      if (bytes > maxBytes) throw new Error('download over byte cap')
      hash.update(chunk)
      if (!out.write(chunk)) {
        await new Promise<void>(resolve => out!.once('drain', () => resolve()))
      }
      const pct = total !== null ? Math.min(100, Math.floor((bytes / total) * 100)) : null
      if (pct !== lastPct) {
        lastPct = pct
        opts.onProgress?.({ pct, bytes, total })
      }
    }
    await new Promise<void>(resolve => out!.end(() => resolve()))
    out = null
    const digest = hash.digest('hex')
    if (digest !== asset.sha256) throw new Error('checksum mismatch')
    try {
      rmSync(finalPath, { force: true })
    } catch {
    }
    renameSync(partPath, finalPath)
    verifiedDownloads.add(finalPath)
    return { ok: true, path: finalPath, size: bytes, sha256: digest, verified: true }
  } catch (err) {
    if (out !== null) {
      try {
        out.destroy()
      } catch {
      }
    }
    try {
      rmSync(partPath, { force: true })
    } catch {
    }
    return { ok: false, error: messageOf(err) }
  }
}

function assetLooksDownloadable(url: string): boolean {
  return ASSET_URL_RE.test(url)
}

export function runInstaller(
  filePath: string,
  opts: { spawnImpl?: typeof spawn } = {}
): { ok: true } | { ok: false; error: string } {
  if (typeof filePath !== 'string' || !/\.exe$/i.test(filePath)) return { ok: false, error: 'not an update file' }
  if (!verifiedDownloads.has(filePath)) return { ok: false, error: 'that file was never verified' }
  const spawnImpl = opts.spawnImpl ?? spawn
  try {
    const child = spawnImpl(filePath, ['--updated'], { detached: true, stdio: 'ignore' })
    if (child && typeof child.unref === 'function') child.unref()
    return { ok: true }
  } catch (err) {
    return { ok: false, error: messageOf(err) }
  }
}

export const RELEASE_PAGE_FALLBACK = RELEASES_URL

export function _reset(): void {
  latest = null
  lastCheckMs = 0
  lastError = null
  checking = null
  infoCachePath = null
  verifiedDownloads.clear()
}

export function _internals(): {
  release: SanitizedRelease | null
  lastCheckMs: number
  verifiedDownloads: ReadonlySet<string>
} {
  return { release: latest, lastCheckMs, verifiedDownloads }
}
