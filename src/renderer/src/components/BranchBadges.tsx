import type { JSX } from 'react'
import type { BranchInfo } from '../../../shared/models'
import { divergenceSentence } from '../divergence'


export function DivergenceChips({
  ahead,
  behind,
  reference,
  quiet = false
}: {
  readonly ahead: number | undefined
  readonly behind: number | undefined
  readonly reference?: string
  readonly quiet?: boolean
}): JSX.Element | null {
  if (ahead === undefined || behind === undefined) return null
  if (ahead <= 0 && behind <= 0) return null
  const title = `${divergenceSentence(ahead, behind)}${
    reference === undefined ? '' : ` to ${reference}`
  }`
  const suffix = quiet ? ' quiet' : ''
  return (
    <>
      {behind > 0 && (
        <span aria-hidden="true" className={`badge div behind${suffix}`} title={title}>
          ↓{behind}
        </span>
      )}
      {ahead > 0 && (
        <span aria-hidden="true" className={`badge div ahead${suffix}`} title={title}>
          ↑{ahead}
        </span>
      )}
    </>
  )
}

export function UpstreamGoneChip({
  upstream
}: {
  readonly upstream: string
}): JSX.Element {
  return (
    <span
      aria-hidden="true"
      className="badge div gone"
      title={`The upstream branch ${upstream} no longer exists on the remote — pushing republishes it`}
    >
      deleted
    </span>
  )
}

export function BranchDivergence({
  branch,
  current
}: {
  branch: BranchInfo
  current: string
}): JSX.Element | null {
  const vsCurrent = (
    <DivergenceChips
      ahead={branch.ahead}
      behind={branch.behind}
      reference={`"${current}"`}
    />
  )
  const vsUpstream =
    branch.remote === undefined && branch.upstream !== undefined ? (
      branch.upstreamGone === true ? (
        <UpstreamGoneChip upstream={branch.upstream} />
      ) : (
        <DivergenceChips
          ahead={branch.upstreamAhead}
          behind={branch.upstreamBehind}
          reference={branch.upstream}
          quiet
        />
      )
    ) : null

  if (vsCurrent === null && vsUpstream === null) return null
  return (
    <>
      {vsCurrent}
      {vsUpstream}
    </>
  )
}
