import { afterEach, describe, expect, it, vi } from 'vitest'

const aspen = vi.hoisted(() => ({
  platform: 'win32',
  invoke: vi.fn(),
  onMenuAction: vi.fn(),
  onRepoChanged: vi.fn(),
  onReposChanged: vi.fn(),
  onTerminalOutput: vi.fn(),
  onTerminalExit: vi.fn(),
  onUpdateState: vi.fn()
}))

vi.stubGlobal('window', { aspen })

import {
  call,
  onMenuAction,
  onRepoChanged,
  onReposChanged,
  onTerminalExit,
  onTerminalOutput,
  onUpdateState
} from '../src/renderer/src/api'
import { hostLabelOf, withHostLabel } from '../src/renderer/src/host-label'

afterEach(() => {
  aspen.invoke.mockReset()
  aspen.onMenuAction.mockReset()
  aspen.onRepoChanged.mockReset()
  aspen.onReposChanged.mockReset()
  aspen.onTerminalOutput.mockReset()
  aspen.onTerminalExit.mockReset()
  aspen.onUpdateState.mockReset()
})

describe('call', () => {
  it('unwraps a successful envelope and forwards the arguments', async () => {
    aspen.invoke.mockResolvedValue({ ok: true, data: { branch: 'main' } })
    const status = await call('getStatus', '/repo')
    expect(status).toEqual({ branch: 'main' })
    expect(aspen.invoke).toHaveBeenCalledWith('getStatus', '/repo')
  })

  it('throws the provider error on a failed envelope', async () => {
    aspen.invoke.mockResolvedValue({ ok: false, error: 'boom' })
    await expect(call('getStatus', '/repo')).rejects.toThrow('boom')
  })

  it('throws when the bridge answers with nothing', async () => {
    aspen.invoke.mockResolvedValue(null)
    await expect(call('getStatus', '/repo')).rejects.toThrow('No response from getStatus')
    aspen.invoke.mockResolvedValue(undefined)
    await expect(call('getStatus', '/repo')).rejects.toThrow('No response from getStatus')
  })

  it('passes every argument through untouched', async () => {
    aspen.invoke.mockResolvedValue({ ok: true, data: null })
    await call('getRemoteUrl', '/repo')
    expect(aspen.invoke).toHaveBeenCalledWith('getRemoteUrl', '/repo')
  })
})

describe('subscriptions', () => {
  it('forwards each subscription and hands back its unsubscribe', () => {
    const unsub = () => undefined
    aspen.onMenuAction.mockReturnValue(unsub)
    aspen.onRepoChanged.mockReturnValue(unsub)
    aspen.onReposChanged.mockReturnValue(unsub)
    aspen.onTerminalOutput.mockReturnValue(unsub)
    aspen.onTerminalExit.mockReturnValue(unsub)
    aspen.onUpdateState.mockReturnValue(unsub)
    const menuCb = () => undefined
    expect(onMenuAction(menuCb)).toBe(unsub)
    expect(aspen.onMenuAction).toHaveBeenCalledWith(menuCb)
    expect(onRepoChanged(() => undefined)).toBe(unsub)
    expect(aspen.onRepoChanged).toHaveBeenCalled()
    expect(onReposChanged(() => undefined)).toBe(unsub)
    expect(aspen.onReposChanged).toHaveBeenCalled()
    expect(onTerminalOutput(() => undefined)).toBe(unsub)
    expect(aspen.onTerminalOutput).toHaveBeenCalled()
    expect(onTerminalExit(() => undefined)).toBe(unsub)
    expect(aspen.onTerminalExit).toHaveBeenCalled()
    expect(onUpdateState(() => undefined)).toBe(unsub)
    expect(aspen.onUpdateState).toHaveBeenCalled()
  })
})

describe('host labels', () => {
  it('defaults to GitHub when the host label is unknown', () => {
    expect(hostLabelOf(null)).toBe('GitHub')
    expect(hostLabelOf('GitLab')).toBe('GitLab')
  })

  it('rewrites GitHub mentions for other hosts', () => {
    expect(withHostLabel('View on GitHub', 'GitHub')).toBe('View on GitHub')
    expect(withHostLabel('View on GitHub', 'Gitea')).toBe('View on Gitea')
    expect(withHostLabel('GitHub + GitHub', 'GitLab')).toBe('GitLab + GitLab')
  })
})