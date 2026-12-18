import { describe, expect, it } from 'vitest'
import {
  formatAccelerator,
  quitAccelerator,
  redoAccelerator
} from '../src/shared/accelerators'

describe('formatAccelerator', () => {
  it('shows Ctrl on Windows and Cmd on macOS', () => {
    expect(formatAccelerator('CmdOrCtrl+Shift+G', 'win32')).toBe('Ctrl+Shift+G')
    expect(formatAccelerator('CmdOrCtrl+Shift+G', 'darwin')).toBe('Cmd+Shift+G')
    expect(formatAccelerator('CommandOrControl+R', 'linux')).toBe('Ctrl+R')
  })
})

describe('platform menu keys', () => {
  it('quits with the key the platform actually uses', () => {
    expect(quitAccelerator('win32')).toBe('Alt+F4')
    expect(quitAccelerator('darwin')).toBe('Cmd+Q')
    expect(quitAccelerator('linux')).toBe('Ctrl+Q')
  })

  it('redoes with Shift+Cmd+Z on macOS', () => {
    expect(redoAccelerator('darwin')).toBe('Shift+Cmd+Z')
    expect(redoAccelerator('win32')).toBe('CmdOrCtrl+Y')
  })
})
