/**
 * GitHub Secret Scanning push-protection parsing (GD's
 * extractSecretScanningResults in ui/dispatcher/error-handlers): when a push
 * is rejected because it contains a secret, git's remote message lists the
 * secret, its locations and a bypass URL. Pure parser — no git, no network.
 */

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
  /** The user cannot bypass themselves; GitHub asks for an exemption. */
  readonly requiresApproval: boolean
}

export function extractSecretScanningResults(
  remoteMessage: string
): ReadonlyArray<SecretScanResult> {
  const secretsRegex =
    /—— (?<description>.*?) —+[\s\S]*?locations:(?<locationsGroup>(?:\s+- commit: [a-f0-9]{40}\s+path: [\s\S]*?)+).*?(?<bypassURL>https[\s\S]*?) /g

  const matches = [...remoteMessage.matchAll(secretsRegex)]
  const secrets: SecretScanResult[] = []
  if (matches.length === 0) return secrets

  for (const match of matches) {
    const groups = match.groups
    if (groups === undefined) continue
    const { bypassURL, description, locationsGroup } = groups
    if (
      typeof bypassURL !== 'string' ||
      typeof description !== 'string' ||
      typeof locationsGroup !== 'string'
    ) {
      continue
    }

    const locationsRegex =
      /- commit: (?<commitSha>[a-f0-9]{40})\s+path: (?<path>.*?):(?<lineNumber>\d+)/g
    const locations: SecretLocation[] = []
    for (const locationMatch of locationsGroup.matchAll(locationsRegex)) {
      const g = locationMatch.groups
      if (g === undefined) continue
      const { commitSha, path, lineNumber } = g
      if (
        typeof commitSha !== 'string' ||
        typeof path !== 'string' ||
        typeof lineNumber !== 'string'
      ) {
        continue
      }
      locations.push({
        commitSha,
        path,
        lineNumber: Number.parseInt(lineNumber, 10)
      })
    }

    secrets.push({
      id: bypassURL.split('/').pop() ?? '',
      description,
      bypassURL,
      locations,
      requiresApproval: match[0].includes('request an exemption')
    })
  }
  return secrets
}