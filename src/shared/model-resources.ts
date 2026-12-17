
export type ModelFormat = 'glb' | 'gltf' | 'fbx' | 'obj' | 'stl' | 'ply' | 'dae'

export interface ModelFormatInfo {
  readonly mime: string
  readonly extension: string
}

export const MODEL_FORMATS: Readonly<Record<ModelFormat, ModelFormatInfo>> = {
  glb: { mime: 'model/gltf-binary', extension: 'glb' },
  gltf: { mime: 'model/gltf+json', extension: 'gltf' },
  fbx: { mime: 'application/octet-stream', extension: 'fbx' },
  obj: { mime: 'model/obj', extension: 'obj' },
  stl: { mime: 'model/stl', extension: 'stl' },
  ply: { mime: 'model/ply', extension: 'ply' },
  dae: { mime: 'model/vnd.collada+xml', extension: 'dae' }
}

export function extensionOf(path: string): string | null {
  const dot = path.lastIndexOf('.')
  if (dot === -1 || dot === path.length - 1) return null
  const lastSep = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  if (dot < lastSep) return null
  return path.slice(dot + 1).toLowerCase()
}

export function modelFormatFor(path: string): ModelFormat | null {
  const ext = extensionOf(path)
  if (ext === null) return null
  for (const format of Object.keys(MODEL_FORMATS) as ModelFormat[]) {
    if (MODEL_FORMATS[format].extension === ext) return format
  }
  return null
}

function segmentsOf(path: string): string[] {
  return path
    .replace(/\\/g, '/')
    .split('/')
    .filter(part => part.length > 0 && part !== '.')
}

export function normalizeRepoPath(path: string): string | null {
  const parts = segmentsOf(path)
  return parts.length > 0 ? parts.join('/') : null
}

export function repoDirOf(path: string): string {
  const parts = segmentsOf(path)
  parts.pop()
  return parts.join('/')
}

export function resolveModelUri(baseDir: string, rawUri: string): string | null {
  let uri = rawUri.trim().replace(/^["']+|["']+$/g, '').replace(/\\/g, '/')
  uri = uri.replace(/^#+/, '')
  for (const cut of ['#', '?']) {
    const at = uri.indexOf(cut)
    if (at !== -1) uri = uri.slice(0, at)
  }
  if (uri === '') return null
  try {
    uri = decodeURIComponent(uri)
  } catch {
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(uri)) return null
  const parts = baseDir === '' ? [] : segmentsOf(baseDir)
  for (const part of uri.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') {
      if (parts.length === 0) return null
      parts.pop()
      continue
    }
    parts.push(part)
  }
  return parts.length > 0 ? parts.join('/') : null
}

export function modelSidecarRefs(path: string, bytes: Uint8Array): string[] {
  const format = modelFormatFor(path)
  if (format === null || format === 'stl' || format === 'ply') return []
  const baseDir = repoDirOf(normalizeRepoPath(path) ?? path)
  const raw: string[] = []

  switch (format) {
    case 'glb': {
      const json = glbJsonChunk(bytes)
      if (json !== null) raw.push(...gltfRefs(json))
      break
    }
    case 'gltf': {
      raw.push(...gltfRefs(decodeText(bytes)))
      break
    }
    case 'obj': {
      for (const value of patternRefs(
        decodeText(bytes),
        /^[ \t]*mtllib[ \t]+(.+?)[ \t]*$/gim
      )) {
        raw.push(...splitUnquoted(value))
      }
      break
    }
    case 'dae': {
      const text = decodeText(bytes)
      raw.push(...patternRefs(text, /<init_from>\s*([^<\s][^<]*?)\s*<\/init_from>/gi))
      raw.push(...patternRefs(text, /\bfilename\s*=\s*"([^"]+)"/gi))
      break
    }
    case 'fbx': {
      raw.push(...fbxRefs(bytes))
      break
    }
  }

  const refs: string[] = []
  for (const candidate of raw) {
    const resolved = resolveModelUri(baseDir, candidate)
    if (resolved !== null && resolved !== normalizeRepoPath(path)) refs.push(resolved)
  }
  return [...new Set(refs)].sort()
}

export function mtlSidecarRefs(path: string, bytes: Uint8Array): string[] {
  const text = decodeText(bytes)
  const values = patternRefs(
    text,
    /^[ \t]*(?:map_[a-z]+|bump|disp|decal|refl)[ \t]+(.+?)[ \t]*$/gim
  )
  const baseDir = repoDirOf(normalizeRepoPath(path) ?? path)
  const refs: string[] = []
  for (const value of values) {
    const tokens = splitUnquoted(value)
    const uri = tokens[tokens.length - 1] ?? ''
    const resolved = resolveModelUri(baseDir, uri)
    if (resolved !== null) refs.push(resolved)
  }
  return [...new Set(refs)].sort()
}

export function modelResourceKey(url: string): string {
  let text = url.replace(/\\/g, '/')
  for (let guard = 0; guard < 4; guard++) {
    const scheme = /^([a-z][a-z0-9+.-]*:)(\/\/)?/i.exec(text)
    if (scheme === null) break
    text = text.slice(scheme[1].length)
    if (scheme[2] === '//') {
      text = text.slice(2)
      if (scheme[1].toLowerCase() !== 'file:') {
        const slash = text.indexOf('/')
        text = slash === -1 ? '' : text.slice(slash + 1)
      }
    }
    text = text.replace(/^\/+/, '')
  }
  for (const cut of ['#', '?']) {
    const at = text.indexOf(cut)
    if (at !== -1) text = text.slice(0, at)
  }
  try {
    text = decodeURIComponent(text)
  } catch {
  }
  const parts: string[] = []
  for (const part of text.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') {
      parts.pop()
      continue
    }
    parts.push(part)
  }
  return parts.join('/')
}

export function findModelResource<T>(
  resources: ReadonlyMap<string, T>,
  requestedUrl: string
): T | undefined {
  const key = modelResourceKey(requestedUrl)
  if (key === '') return undefined
  const exact = resources.get(key)
  if (exact !== undefined) return exact

  const best: { rank: number; value: T }[] = []
  for (const [path, value] of resources) {
    let rank = -1
    if (key.endsWith('/' + path)) rank = 1
    else if (path.endsWith('/' + key)) rank = 2
    else if (path.slice(path.lastIndexOf('/') + 1) === key.slice(key.lastIndexOf('/') + 1)) rank = 3
    if (rank !== -1) best.push({ rank, value })
  }
  best.sort((a, b) => a.rank - b.rank)
  const winners = best.filter(candidate => candidate.rank === best[0]?.rank)
  return winners.length === 1 ? winners[0].value : undefined
}

function splitUnquoted(value: string): string[] {
  const out: string[] = []
  for (const match of value.matchAll(/"([^"]+)"|'([^']+)'|(\S+)/g)) {
    out.push(match[1] ?? match[2] ?? match[3])
  }
  return out
}

function glbJsonChunk(bytes: Uint8Array): string | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.byteLength < 20) return null
  if (view.getUint32(0, true) !== 0x46546c67) return null
  if (view.getUint32(4, true) !== 2) return null
  if (view.getUint32(12, true) < 12) return null
  if (view.getUint32(16, true) !== 0x4e4f534a) return null
  const start = 20
  const chunkLength = view.getUint32(12, true)
  const end = Math.min(bytes.byteLength, start + chunkLength)
  return decodeText(bytes.subarray(start, end))
}

function gltfRefs(json: string): string[] {
  let doc: unknown
  try {
    doc = JSON.parse(json)
  } catch {
    return []
  }
  const refs: string[] = []
  if (typeof doc !== 'object' || doc === null) return refs
  for (const key of ['buffers', 'images']) {
    const list = (doc as Record<string, unknown>)[key]
    if (!Array.isArray(list)) continue
    for (const item of list) {
      const uri = (item as Record<string, unknown> | null)?.uri
      if (typeof uri === 'string' && !uri.startsWith('data:')) refs.push(uri)
    }
  }
  return refs
}

function patternRefs(text: string, pattern: RegExp): string[] {
  const out: string[] = []
  for (const match of text.matchAll(pattern)) {
    if (typeof match[1] === 'string' && match[1].trim() !== '') out.push(match[1])
  }
  return out
}

function fbxRefs(bytes: Uint8Array): string[] {
  const head = decodeText(bytes.subarray(0, 4096))
  if (/FBXVersion|FBX Header:|Property: "/.test(head)) return asciiFbxRefs(decodeText(bytes))
  return binaryFbxRefs(bytes)
}

function asciiFbxRefs(text: string): string[] {
  const refs: string[] = []
  for (const line of text.split(/\r?\n/)) {
    if (!line.includes('"RelativeFilename"')) continue
    const fields = [...line.matchAll(/"((?:[^"\\]|\\.)*)"/g)]
      .map(match => unescapeFbx(match[1]))
      .filter(field => field.trim() !== '')
    let value: string | undefined
    for (let i = fields.length - 1; i >= 1; i -= 1) {
      const field = fields[i]
      if (field !== undefined && pathCandidates(field).length > 0) {
        value = field
        break
      }
    }
    if (value !== undefined) refs.push(...pathCandidates(value))
  }
  return refs
}

function binaryFbxRefs(bytes: Uint8Array): string[] {
  const refs: string[] = []
  let run = ''
  const flush = (): void => {
    if (run.length >= 4) refs.push(...pathCandidates(run))
    run = ''
  }
  for (const byte of bytes) {
    const printable = (byte >= 0x20 && byte <= 0x7e) || byte === 0x09
    if (!printable) {
      flush()
      if (refs.length > 256) break
      continue
    }
    run += String.fromCharCode(byte)
  }
  flush()
  return refs.slice(0, 32)
}

function pathCandidates(candidate: string): string[] {
  const text = candidate.trim()
  if (!/\.(png|jpg|jpeg|gif|bmp|tif|tiff|tga|ddp|exr|hdr|psd|jpeg2000)$/i.test(text)) return []
  const out = [text]
  const tail = text.slice(Math.max(text.lastIndexOf('/'), text.lastIndexOf('\\')) + 1)
  if (tail !== text && tail.includes('.')) out.push(tail)
  return out
}

function unescapeFbx(value: string): string {
  return value
    .replace(/\\x([0-9a-fA-F]{2})/g, (_m, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16))
    )
    .replace(/\\\\/g, '\\')
}

let decoder: TextDecoder | null = null

function decodeText(bytes: Uint8Array): string {
  decoder ??= new TextDecoder('utf-8')
  return decoder.decode(bytes)
}
