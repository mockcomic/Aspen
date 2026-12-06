import { describe, expect, it } from 'vitest'
import {
  COPILOT_APP_MARKETING_URL,
  validCopilotAppPath
} from '../src/shared/copilot-app'

describe('validCopilotAppPath', () => {
  it('accepts absolute Windows .exe paths', () => {
    expect(
      validCopilotAppPath('C:\\Program Files\\GitHub Copilot\\app.exe', 'win32')
    ).toBe(true)
    expect(
      validCopilotAppPath('c:/users/x/app.exe', 'win32')
    ).toBe(true)
  })

  it('requires .exe on Windows', () => {
    expect(validCopilotAppPath('C:\\apps\\app', 'win32')).toBe(false)
    expect(validCopilotAppPath('C:\\apps\\app.EXE', 'win32')).toBe(true)
  })

  it('accepts absolute POSIX paths elsewhere', () => {
    expect(validCopilotAppPath('/usr/local/bin/copilot', 'darwin')).toBe(true)
    expect(validCopilotAppPath('copilot', 'darwin')).toBe(false)
    expect(validCopilotAppPath('./copilot', 'linux')).toBe(false)
  })

  it('rejects empty, NUL and relative paths', () => {
    expect(validCopilotAppPath('', 'win32')).toBe(false)
    expect(validCopilotAppPath('   ', 'win32')).toBe(false)
    expect(validCopilotAppPath('C:\\a\0b.exe', 'win32')).toBe(false)
  })
})

describe('COPILOT_APP_MARKETING_URL', () => {
  it('is the gh.io app page', () => {
    expect(COPILOT_APP_MARKETING_URL).toContain('https://gh.io/app')
  })
})