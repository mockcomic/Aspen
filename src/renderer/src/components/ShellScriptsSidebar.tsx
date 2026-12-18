import type { JSX } from 'react'
import type { ShellScript } from '../../../shared/shell-scripts'
import { useStore, useStoreState } from '../store'


function ShellScriptRow({ script }: { script: ShellScript }): JSX.Element {
  const store = useStore()
  return (
    <div className="script-row">
      {script.command !== null ? (
        <button
          className="mini run"
          title={`Run "${script.name}" — types ${script.command} into a new terminal tab`}
          onClick={() => store.runShellScript(script.path)}
        >
          ▶
        </button>
      ) : (
        <span
          className="mini run"
          title={`"${script.name}" carries characters that cannot be quoted safely into the terminal shell — run it by hand.`}
        >
          ·
        </span>
      )}
      <span className="script-info">
        <span className="script-name" title={script.path}>
          {script.name}
        </span>
        <span className="script-command" title={script.path}>
          {script.command ?? script.path}
        </span>
        {script.note !== null && <p className="script-note">{script.note}</p>}
      </span>
    </div>
  )
}

export function ShellScriptsQueue(): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  const info = state.shellScripts

  if (info === null) {
    return <div className="sidebar-message">Loading…</div>
  }
  if (info.error !== null) {
    return (
      <div className="sidebar-message error">
        <strong>Shell scripts can't be listed.</strong>
        <p>{info.error}</p>
        <p>
          <button className="mini" onClick={() => void store.refreshShellScripts()}>
            Try again
          </button>
        </p>
      </div>
    )
  }
  const needle = state.deskFilter.trim().toLowerCase()
  const shown =
    needle.length === 0
      ? info.scripts
      : info.scripts.filter(
          s =>
            s.name.toLowerCase().includes(needle) ||
            s.path.toLowerCase().includes(needle)
        )

  return (
    <div className="changes-list">
      <div className="queue-label">
        Shell scripts{' '}
        <b>
          {shown.length === info.scripts.length
            ? info.scripts.length
            : `${shown.length} of ${info.scripts.length}`}
        </b>
        <span className="script-manager" title="The terminal shell the ▶ lines are typed for">
          {info.shellLabel}
        </span>
      </div>
      {shown.length === 0 &&
        (needle.length === 0 ? (
          <div className="sidebar-message">
            <strong>No shell scripts</strong>
            <p>No .sh, .bat, or .cmd files to run.</p>
          </div>
        ) : (
          <div className="sidebar-message">
            <strong>No scripts match</strong>
            <p>Nothing matches "{state.deskFilter.trim()}".</p>
          </div>
        ))}
      {shown.map(s => (
        <ShellScriptRow key={s.path} script={s} />
      ))}
      <p className="script-hint">
        ▶ opens the script in the integrated terminal — output streams there,
        Ctrl+C stops it, and the prompt stays live after it exits.
      </p>
    </div>
  )
}

export function ShellScriptsDetail(): JSX.Element {
  const state = useStoreState()
  const info = state.shellScripts
  return (
    <div className="diff-view empty-diff">
      <h2>Shell scripts</h2>
      <p>
        {info !== null && info.scripts.length > 0 ? (
          <>
            Press <b>▶</b> next to a script to run it in the integrated
            terminal — the command is typed into a fresh tab, exactly as if you
            had. The row shows the line it types. <code>.sh</code> files run
            through <code>bash</code> — <code>./path</code> when the file is
            executable, <code>bash path</code> when it is not — and{' '}
            <code>.bat</code>/<code>.cmd</code> files run in{' '}
            <strong>{info.shellLabel}</strong>. Long-running scripts keep their
            tab streaming until you stop them with <b>Ctrl+C</b>; the shell
            prompt is still there afterwards, so <b>↑</b> + Enter starts the
            script again.
          </>
        ) : (
          <>This repository has no shell scripts to run.</>
        )}
      </p>
    </div>
  )
}