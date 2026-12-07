import { describe, expect, it } from 'vitest'
import {
  extractSecretScanningResults
} from '../src/shared/secret-scan'

const SHA = 'a'.repeat(40)

const REMOTE_MESSAGE = [
  'remote: ————',
  '—— GitHub Access Token ————————',
  'locations:',
  `  - commit: ${SHA} path: config/app.ts:12`,
  '  - commit: ' + 'b'.repeat(40) + ' path: .env:3',
  'Some trailing note',
  'https://github.com/o/r/security/secret-scanning/unblock-secret/123 ',
  ''
].join('\n')

describe('extractSecretScanningResults', () => {
  it('parses description, locations and bypass URL', () => {
    const secrets = extractSecretScanningResults(REMOTE_MESSAGE)
    expect(secrets).toHaveLength(1)
    const secret = secrets[0]
    expect(secret?.description).toBe('GitHub Access Token')
    expect(secret?.bypassURL).toBe(
      'https://github.com/o/r/security/secret-scanning/unblock-secret/123'
    )
    expect(secret?.id).toBe('123')
    expect(secret?.requiresApproval).toBe(false)
    expect(secret?.locations).toEqual([
      { commitSha: SHA, path: 'config/app.ts', lineNumber: 12 },
      { commitSha: 'b'.repeat(40), path: '.env', lineNumber: 3 }
    ])
  })

  it('flags exemption-required messages', () => {
    const message = REMOTE_MESSAGE.replace(
      'Some trailing note',
      'request an exemption from an organization owner'
    )
    const secrets = extractSecretScanningResults(message)
    expect(secrets[0]?.requiresApproval).toBe(true)
  })

  it('returns nothing for ordinary push rejections', () => {
    expect(
      extractSecretScanningResults(
        '! [remote rejected] main -> main (failed to push some refs)'
      )
    ).toEqual([])
    expect(extractSecretScanningResults('')).toEqual([])
  })
})