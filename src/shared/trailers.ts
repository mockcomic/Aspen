import type { CoAuthor } from './models'

const CO_TRAILER = 'Co-authored-by'

const TRAILER_RE = /^co-authored-by:\s*([^<]+)<([^>]+)>\s*$/i

function authorKey(name: string, email: string): string {
  return `${name.toLowerCase()} <${email.toLowerCase()}>`
}

export function buildCoAuthorTrailers(
  coAuthors: ReadonlyArray<CoAuthor>
): string {
  const lines: string[] = []
  const seen = new Set<string>()
  for (const author of coAuthors) {
    const name = author.name.trim()
    const email = author.email.trim()
    if (name.length === 0 || email.length === 0) continue
    const key = authorKey(name, email)
    if (seen.has(key)) continue
    seen.add(key)
    lines.push(`${CO_TRAILER}: ${name} <${email}>`)
  }
  return lines.join('\n')
}

export function appendTrailers(message: string, trailerBlock: string): string {
  const block = trailerBlock.trim()
  if (block.length === 0) return message
  const body = message.replace(/\s+$/, '')
  const existing = new Set(
    parseCoAuthorTrailers(message).map(a => authorKey(a.name, a.email))
  )
  const fresh = block
    .split('\n')
    .map(l => l.trim())
    .filter(l => {
      const m = TRAILER_RE.exec(l)
      if (m === null) return true
      return !existing.has(authorKey(m[1]!.trim(), m[2]!.trim()))
    })
  if (fresh.length === 0) return body
  const prefix = body.length > 0 ? `${body}\n\n` : ''
  return `${prefix}${fresh.join('\n')}`
}

export function parseCoAuthorTrailers(message: string): CoAuthor[] {
  const authors: CoAuthor[] = []
  const seen = new Set<string>()
  for (const line of message.split('\n')) {
    const m = TRAILER_RE.exec(line.trim())
    if (m === null) continue
    const name = m[1]!.trim()
    const email = m[2]!.trim()
    const key = authorKey(name, email)
    if (seen.has(key)) continue
    seen.add(key)
    authors.push({ name, email })
  }
  return authors
}