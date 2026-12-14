import { contextBridge, ipcRenderer } from 'electron'
import type { RequestResponseChannel } from '../shared/ipc'
import type { UpdateState } from '../shared/updates'
import {
  MENU_ACTION_CHANNEL,
  REPO_CHANGED_CHANNEL,
  REPOS_CHANGED_CHANNEL,
  TERMINAL_EXIT_CHANNEL,
  TERMINAL_OUTPUT_CHANNEL,
  UPDATE_STATE_CHANNEL,
  type MenuAction
} from '../shared/ipc'
import type { RepoScanOutcome } from '../shared/models'

const api = {
  platform: process.platform,
  invoke: (
    channel: RequestResponseChannel,
    ...args: ReadonlyArray<unknown>
  ): Promise<unknown> => ipcRenderer.invoke(channel, ...args),
  onMenuAction: (callback: (action: MenuAction) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, action: MenuAction) =>
      callback(action)
    ipcRenderer.on(MENU_ACTION_CHANNEL, listener)
    return () => {
      ipcRenderer.removeListener(MENU_ACTION_CHANNEL, listener)
    }
  },
  onRepoChanged: (callback: (repoPath: string) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, repoPath: string) =>
      callback(repoPath)
    ipcRenderer.on(REPO_CHANGED_CHANNEL, listener)
    return () => {
      ipcRenderer.removeListener(REPO_CHANGED_CHANNEL, listener)
    }
  },
  onReposChanged: (
    callback: (outcome: RepoScanOutcome) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      outcome: RepoScanOutcome
    ) => callback(outcome)
    ipcRenderer.on(REPOS_CHANGED_CHANNEL, listener)
    return () => {
      ipcRenderer.removeListener(REPOS_CHANGED_CHANNEL, listener)
    }
  },
  onTerminalOutput: (
    callback: (id: string, data: string) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      id: string,
      data: string
    ) => callback(id, data)
    ipcRenderer.on(TERMINAL_OUTPUT_CHANNEL, listener)
    return () => {
      ipcRenderer.removeListener(TERMINAL_OUTPUT_CHANNEL, listener)
    }
  },
  onTerminalExit: (
    callback: (id: string, exitCode: number) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      id: string,
      exitCode: number
    ) => callback(id, exitCode)
    ipcRenderer.on(TERMINAL_EXIT_CHANNEL, listener)
    return () => {
      ipcRenderer.removeListener(TERMINAL_EXIT_CHANNEL, listener)
    }
  },
  onUpdateState: (callback: (state: UpdateState) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: UpdateState) =>
      callback(state)
    ipcRenderer.on(UPDATE_STATE_CHANNEL, listener)
    return () => {
      ipcRenderer.removeListener(UPDATE_STATE_CHANNEL, listener)
    }
  }
}

contextBridge.exposeInMainWorld('aspen', api)

export type AspenApi = typeof api
