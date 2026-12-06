/**
 * @mention candidates (GD's refreshMentionables + the comment-box mention
 * completion): extract the @word being typed and filter the repo's
 * mentionables against it. Pure — the candidate list comes from the
 * listMentionables channel.
 */

export function mentionCandidate(text: string, caret: number): string | null {
  const before = text.slice(0, Math.max(0, caret))
  const match = /@([A-Za-z0-9-]*)$/.exec(before)
  return match !== null ? (match[1] ?? '').toLowerCase() : null
}

export function filterMentionables(
  mentionables: ReadonlyArray<string>,
  query: string
): ReadonlyArray<string> {
  const q = query.toLowerCase()
  return mentionables.filter(login => login.toLowerCase().includes(q)).slice(0, 8)
}