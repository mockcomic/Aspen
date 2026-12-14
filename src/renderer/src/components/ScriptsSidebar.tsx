import type { JSX } from 'react'
import {
  installCommandLine,
  scriptCommandLine,
  type InstallNeed,
  type PackageScript,
  type PackageManager
} from '../../../shared/scripts'
import { useStore, useStoreState } from '../store'

/**
 * The Scripts desk: every entry of the repository root's package.json,
 * each with one ▶ Run button, above an Install row for the package manager
 * the repository actually uses. Pressing either docks the integrated
 * terminal, opens a tab labelled with the command, and *types* the line into
 * a fresh shell (store.runScript / store.installDependencies →
 * TerminalPanel) — so streaming output, colours, Ctrl+C, and the live prompt
 * after the command exits are the terminal's existing behaviour, not new
 * machinery.
 *
 * The tab itself only appears when the repository has something to say:
 * scripts to run, an install to do, or a package.json that cannot be read
 * (App.tsx's visibleDeskTabs).
 */

function ScriptRow({ script, manager }: { script: PackageScript; manager: PackageManager }): JSX.Element {
  const store = useStore()
  // A name that cannot be quoted inertly (see quoteScriptName) gets no Run
  // button: typing `manager run "<name>"` at a live shell would let $(),
  // backticks, %VARS%, ! or quotes inside the name execute, and the name is
  // data from a repository the user merely added.
  const command = scriptCommandLine({ manager }, script.name)
  return (
    <div className="script-row">
      {command !== null ? (
        <button
          className="mini run"
          title={`Run “${script.name}” — types ${command} into a new terminal tab`}
          onClick={() => store.runScript(script.name)}
        >
          ▶
        </button>
      ) : (
        <span
          className="mini run"
          title={`“${script.name}” carries characters that cannot be quoted safely into the terminal shell — run it by hand.`}
        >
          ·
        </span>
      )}
      <span className="script-info">
        <span className="script-name">{script.name}</span>
        <span className="script-command" title={script.command}>
          {script.command}
        </span>
      </span>
    </div>
  )
}

/**
 * The one row that is not a script: `<manager> install`, always offered, in
 * the same two-line idiom. It takes the desk's caution face when the
 * dependencies the manifest declares are missing or older than the manifest —
 * an advisory tint, not a gate: ▶ on a script below still runs just that
 * script, because the user knows what they asked for.
 */
function InstallRow({
  manager,
  need
}: {
  manager: PackageManager
  need: InstallNeed
}): JSX.Element {
  const store = useStore()
  const command = installCommandLine(manager)
  const note =
    need === 'missing' ? (
      <>
        Dependencies aren’t installed. Run <code>{command}</code> before the
        scripts — <b>node_modules</b> is missing.
      </>
    ) : need === 'stale' ? (
      <>
        Dependencies look out of date. package.json or its lockfile changed
        since the last install.
      </>
    ) : null
  return (
    <div className={note === null ? 'script-install' : 'script-install needed'}>
      <div className="script-install-row">
        <button
          className="mini run"
          title={`Install dependencies — types ${command} into a new terminal tab`}
          onClick={() => store.installDependencies()}
        >
          ▶
        </button>
        <span className="script-info">
          <span className="script-name">Install dependencies</span>
          <span className="script-command">{command}</span>
        </span>
      </div>
      {note !== null && <p className="script-install-note">{note}</p>}
    </div>
  )
}

export function ScriptsQueue(): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  const info = state.packageScripts

  if (info === null) {
    return <div className="sidebar-message">Loading…</div>
  }
  if (info.error !== null) {
    return (
      <div className="sidebar-message error">
        <strong>package.json can't be read.</strong>
        <p>{info.error}</p>
        <p>
          <button className="mini" onClick={() => void store.refreshPackageScripts()}>
            Try again
          </button>
        </p>
      </div>
    )
  }
  // The desk's own filter narrows the script list like it does the review
  // queue — one habit for every column on the desk. The Install row is a
  // section action rather than an entry, so it stays (like the queue label
  // and the hint below) whatever the filter says.
  const needle = state.deskFilter.trim().toLowerCase()
  const shown =
    needle.length === 0
      ? info.scripts
      : info.scripts.filter(
          s => s.name.toLowerCase().includes(needle) || s.command.toLowerCase().includes(needle)
        )

  return (
    <div className="changes-list">
      <div className="queue-label">
        Scripts <b>{shown.length === info.scripts.length ? info.scripts.length : `${shown.length} of ${info.scripts.length}`}</b>
        <span className="script-manager">{info.manager}</span>
      </div>
      <InstallRow manager={info.manager} need={info.install} />
      {shown.length === 0 &&
        (needle.length === 0 ? (
          // Reachable now that a dependency project earns the tab for its
          // Install row even with nothing in its scripts map.
          <div className="sidebar-message">
            <strong>No package scripts</strong>
            <p>package.json has no scripts to run.</p>
          </div>
        ) : (
          <div className="sidebar-message">
            <strong>No scripts match</strong>
            <p>Nothing matches "{state.deskFilter.trim()}".</p>
          </div>
        ))}
      {shown.map(s => (
        <ScriptRow key={s.name} script={s} manager={info.manager} />
      ))}
      <p className="script-hint">
        ▶ opens the script in the integrated terminal — output streams there,
        Ctrl+C stops it, and the prompt stays live after it exits.
      </p>
    </div>
  )
}

export function ScriptsDetail(): JSX.Element {
  const state = useStoreState()
  const info = state.packageScripts
  return (
    <div className="diff-view empty-diff">
      <h2>Package scripts</h2>
      <p>
        {info !== null && info.scripts.length > 0 ? (
          <>
            Press <b>▶</b> next to a script to run it in the integrated
            terminal — <code>{info.manager} run &lt;name&gt;</code> is typed
            into a fresh tab, exactly as if you had. The row above the list
            types <code>{info.manager} install</code>; it turns caution when{' '}
            <b>node_modules</b> is missing or older than the manifest, and
            stays advisory — the desk never stands between you and a script
            you pressed. Long-running scripts like a dev server keep their tab
            streaming until you stop them with Ctrl+C; the shell prompt is
            still there afterwards, so <b>↑</b> + Enter starts the script
            again.
          </>
        ) : (
          <>
            This repository has no runnable package scripts.
            {info !== null && info.scripts.length === 0 && info.install !== 'none' && (
              <>
                {' '}
                The Scripts column still offers{' '}
                <code>{installCommandLine(info.manager)}</code>, tinted caution
                until <b>node_modules</b> is as new as the manifest.
              </>
            )}
          </>
        )}
      </p>
    </div>
  )
}
