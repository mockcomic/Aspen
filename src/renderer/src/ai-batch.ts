
export interface AiBatchOutcome {
  readonly path: string
  readonly kind: 'resolved' | 'asked' | 'failed'
  readonly detail: string
}

export interface AiBatchState {
  readonly total: number
  readonly current: string
  readonly outcomes: ReadonlyArray<AiBatchOutcome>
}

export type AiBatchTone = 'info' | 'error' | 'success'

export interface AiBatchReport {
  readonly tone: AiBatchTone
  readonly message: string
  readonly resolved: number
  readonly left: number
}

export function summarizeAiBatch(
  outcomes: ReadonlyArray<AiBatchOutcome>,
  total: number,
  mode: 'finished' | 'stopped' = 'finished'
): AiBatchReport {
  const resolved = outcomes.filter(o => o.kind === 'resolved').length
  const asked = outcomes.filter(o => o.kind === 'asked').length
  const failed = outcomes.find(o => o.kind === 'failed')
  const left = Math.max(0, total - resolved)

  if (mode === 'stopped') {
    return {
      tone: 'info',
      resolved,
      left,
      message:
        resolved === 0
          ? 'Stopped before the AI merge agent finished any conflict.'
          : `Stopped — AI merged ${resolved} of ${total} conflicts.`
    }
  }

  if (left === 0) {
    return {
      tone: 'success',
      resolved,
      left,
      message:
        total === 1
          ? 'AI merged the conflict.'
          : `AI merged all ${total} conflicts.`
    }
  }

  if (resolved === 0) {
    if (outcomes.length > 0 && asked === outcomes.length && failed === undefined) {
      return {
        tone: 'error',
        resolved,
        left,
        message: total === 1
          ? 'The AI merge agent would not guess this one — ask it file by file and it can ask you back.'
          : `The AI merge agent would not guess on any of the ${total} conflicts — ask it file by file and it can ask you back.`
      }
    }
    return {
      tone: 'error',
      resolved,
      left,
      message: `The AI merge agent merged none of the ${total} conflicts — ${failed?.detail ?? 'the agent answered nothing usable.'}`
    }
  }

  return {
    tone: 'info',
    resolved,
    left,
    message: `AI merged ${resolved} of ${total} conflicts — ${left} still ${left === 1 ? 'needs' : 'need'} you.`
  }
}
