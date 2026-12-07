import { useEffect, useState, type JSX } from 'react'
import { useStore, useStoreState } from '../store'
import { Dialog, Field } from './Dialog'

/**
 * Repository ▸ Repository settings… — GD's ui/repository-settings:
 * display alias + folder relocation for the selected repository.
 */
export function RepositorySettingsDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()
  const repo = state.selectedRepo
  const [alias, setAlias] = useState('')
  const [newPath, setNewPath] = useState('')

  useEffect(() => {
    if (state.repoSettingsOpen) {
      setAlias(repo?.alias ?? '')
      setNewPath(repo?.path ?? '')
    }
  }, [state.repoSettingsOpen, repo])

  if (!state.repoSettingsOpen || repo === null) return null

  return (
    <Dialog
      title="Repository settings"
      onClose={() => store.setRepoSettingsOpen(false)}
      width={480}
      footer={
        <button className="btn" onClick={() => store.setRepoSettingsOpen(false)}>
          Close
        </button>
      }
    >
      <Field
        label="Display name (alias)"
        hint="Shown in the repository list instead of the folder name. Save an empty value to clear the alias."
      >
        <div className="inline-actions">
          <input
            value={alias}
            onChange={e => setAlias(e.target.value)}
            placeholder={repo.name}
            aria-label="Repository alias"
          />
          <button
            className="mini"
            disabled={state.busy !== null}
            onClick={() => void store.saveRepoAlias(alias)}
          >
            Save
          </button>
        </div>
      </Field>

      <Field label="Folder" hint="The repository's current location on disk.">
        <input value={repo.path} readOnly aria-label="Repository folder" />
      </Field>

      <Field
        label="Move folder to…"
        hint="Moves the repository folder and updates Aspen. The destination must not already exist."
      >
        <div className="inline-actions">
          <input
            value={newPath}
            onChange={e => setNewPath(e.target.value)}
            placeholder="C:\path\to\new\folder"
            aria-label="New folder path"
          />
          <button
            className="mini"
            disabled={
              state.busy !== null ||
              newPath.trim().length === 0 ||
              newPath.trim() === repo.path
            }
            onClick={() => void store.relocateTo(newPath)}
          >
            Move
          </button>
        </div>
      </Field>
    </Dialog>
  )
}

/**
 * GD's ui/hook-failed: a git hook rejected the commit; show its output.
 */
export function HookFailedDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()
  if (state.hookFailed === null) return null
  return (
    <Dialog
      title="A hook rejected the commit"
      onClose={() => store.setHookFailed(null)}
      width={560}
      footer={
        <button className="btn" onClick={() => store.setHookFailed(null)}>
          Close
        </button>
      }
    >
      <p className="muted">
        A Git hook (for example pre-commit or commit-msg) exited with an
        error, so the commit was not created. Fix the hook or the files it
        checks, then commit again.
      </p>
      <pre className="hook-failed-output">{state.hookFailed}</pre>
    </Dialog>
  )
}