import { describe, expect, it } from 'vitest'
import {
  detectLfsAttributes,
  isLfsMissingError
} from '../src/shared/git-lfs'
import { isCertFailure } from '../src/shared/git-auth'
import { shimBatchContent, shimShContent } from '../src/shared/cli-shim'

describe('detectLfsAttributes', () => {
  it('finds the lfs filter in .gitattributes', () => {
    expect(detectLfsAttributes('*.png filter=lfs diff=lfs merge=lfs -text')).toBe(
      true
    )
    expect(detectLfsAttributes('*.zip filter=lfs')).toBe(true)
    expect(detectLfsAttributes('*.txt text eol=lf')).toBe(false)
    expect(detectLfsAttributes('')).toBe(false)
  })
})

describe('isLfsMissingError', () => {
  it('matches git-lfs missing-binary errors', () => {
    expect(
      isLfsMissingError("git: 'lfs' is not a git command. See 'git --help'.")
    ).toBe(true)
    expect(isLfsMissingError('git-lfs was not found on PATH')).toBe(true)
    expect(isLfsMissingError('lfs: command not found')).toBe(true)
    expect(isLfsMissingError('error: failed to push some refs')).toBe(false)
  })
})

describe('isCertFailure', () => {
  it('matches TLS certificate rejections', () => {
    expect(
      isCertFailure(
        'fatal: unable to access https://git.example.com/x/: SSL certificate problem: self-signed certificate'
      )
    ).toBe(true)
    expect(isCertFailure('server certificate verification failed')).toBe(true)
    expect(isCertFailure('Authentication failed')).toBe(false)
    expect(isCertFailure('CONFLICT (content)')).toBe(false)
  })
})

describe('cli shims', () => {
  it('builds the Windows batch shim', () => {
    expect(shimBatchContent('C:\\Apps\\Aspen\\Aspen.exe')).toBe(
      '@echo off\r\nstart "" "C:\\Apps\\Aspen\\Aspen.exe" %*\r\n'
    )
  })

  it('builds the POSIX sh shim', () => {
    expect(shimShContent('/usr/bin/aspen')).toBe(
      '#!/bin/sh\nexec "/usr/bin/aspen" "$@"\n'
    )
  })
})