
export function mentionCandidate(text: string, caret: number): string | null {
  const before = text.slice(0, Math.max(0, caret))
  const match = /@([A-Za-z0-9._-]*)$/.exec(before)
  return match !== null ? (match[1] ?? '').toLowerCase() : null
}

export function filterMentionables(
  mentionables: ReadonlyArray<string>,
  query: string
): ReadonlyArray<string> {
  const q = query.toLowerCase()
  return mentionables.filter(login => login.toLowerCase().includes(q)).slice(0, 8)
}