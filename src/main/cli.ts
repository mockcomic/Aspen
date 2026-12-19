import { app, Notification } from 'electron'
import { REPOS_CHANGED_CHANNEL } from '../shared/ipc'
import type { Repository } from '../shared/models'
import { logDiagnostics } from './diagnostics'
import { addRepository } from './settings'
import {
  cloneRepository,
  suggestedCloneDirectory,
  verifyRepository
} from './git/sync'
import { execGit } from './git/exec'
import { getMainWindow } from './windows'
import type { CliCommand } from './cli-parse'

export { parseCliArgs } from './cli-parse'
export type { CliCommand } from './cli-parse'

function notify(title: string, body: string): void {
  try {
    new Notification({ title, body }).show()
  } catch (err) {
    logDiagnostics(`notification failed (${title}): ${String(err)}`)
  }
}

function emitReposChanged(added: ReadonlyArray<Repository>): void {
  getMainWindow()?.webContents.send(REPOS_CHANGED_CHANNEL, {
    added,
    removed: []
  })
}

export async function handleCliCommand(cmd: CliCommand): Promise<void> {
  if (cmd.kind === 'open') {
    try {
      await verifyRepository(cmd.path)
      const repo = await addRepository(cmd.path)
      emitReposChanged([repo])
    } catch (err) {
      logDiagnostics(`cli open ${cmd.path}: ${String(err)}`)
      notify(
        'Aspen — open failed',
        err instanceof Error ? err.message : String(err)
      )
    }
    return
  }
  if (cmd.kind === 'clone') {
    const folderName = suggestedCloneDirectory(cmd.url)
    const parentDir = app.getPath('home')
    try {
      notify('Aspen', `Cloning ${cmd.url}…`)
      const destination = await cloneRepository(
        cmd.url,
        parentDir,
        folderName
      )
      if (cmd.branch !== null && cmd.branch.length > 0) {
        try {
          await execGit(['checkout', cmd.branch], {
            cwd: destination,
            timeoutMs: 60_000
          })
        } catch (err) {
          logDiagnostics(
            `cli clone checkout ${cmd.branch}: ${String(err)}`
          )
        }
      }
      const repo = await addRepository(destination)
      emitReposChanged([repo])
      notify('Aspen', `Cloned ${repo.name} into ${repo.path}.`)
    } catch (err) {
      logDiagnostics(`cli clone ${cmd.url}: ${String(err)}`)
      notify(
        'Aspen — clone failed',
        err instanceof Error ? err.message : String(err)
      )
    }
  }
}
