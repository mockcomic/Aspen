
export interface SecretLocation {
  readonly commitSha: string
  readonly path: string
  readonly lineNumber: number
}

export interface SecretScanResult {
  readonly id: string
  readonly description: string
  readonly bypassURL: string
  readonly locations: ReadonlyArray<SecretLocation>

  readonly requiresApproval: boolean
}

function locationsIn(block: string): SecretLocation[] {
  const locations: SecretLocation[] = []
  const re =
    /-\s*commit:\s*((?:[a-f0-9]{64}|[a-f0-9]{40}))[\s\S]*?\bpath:\s*(.+?):(\d+)/gi
  for (const match of block.matchAll(re)) {
    const commitSha = match[1]
    const path = match[2]?.trim()
    const lineNumber = match[3]
    if (commitSha === undefined || path === undefined || path.length === 0 || lineNumber === undefined) {
      continue
    }
    locations.push({
      commitSha,
      path,
      lineNumber: Number.parseInt(lineNumber, 10)
    })
  }
  return locations
}

function bypassIn(block: string): string | null {
  const urls = [...block.matchAll(/https:\/\/[^\s<>)]+/g)].map(match =>
    match[0].replace(/[.,]+$/, '')
  )
  return (
    urls.find(url => url.includes('/unblock-secret/')) ??
    urls.find(url => !url.includes('docs.github.com')) ??
    null
  )
}

export function extractSecretScanningResults(
  remoteMessage: string
): ReadonlyArray<SecretScanResult> {
  const text = remoteMessage.replace(/^remote:\s?/gm, '')
  const headerRe = /——\s*(?<description>[^—\n]+?)\s*—+/g
  const headers = [...text.matchAll(headerRe)]
  const secrets: SecretScanResult[] = []
  for (let i = 0; i < headers.length; i += 1) {
    const header = headers[i]
    const description = header?.groups?.description?.trim() ?? ''
    if (description.length === 0 || header === undefined) continue
    const start = (header.index ?? 0) + header[0].length
    const end = headers[i + 1]?.index ?? text.length
    const block = text.slice(start, end)
    const locations = locationsIn(block)
    const bypassURL = bypassIn(block)
    if (locations.length === 0 || bypassURL === null) continue
    secrets.push({
      id: bypassURL.split('/').pop() ?? '',
      description,
      bypassURL,
      locations,
      requiresApproval: block.includes('request an exemption')
    })
  }
  return secrets
}