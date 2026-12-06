/**
 * Emoji database helpers (GD's lib/read-emoji.ts + emoji-autocompletion-
 * provider): the gemoji JSON rides bundled; these pure functions build the
 * shortcode map and drive `:shortcode:` completion in the commit summary.
 */

export interface EmojiEntry {
  readonly emoji: string
  readonly shortcodes: ReadonlyArray<string>
}

interface RawEmoji {
  readonly emoji?: string
  readonly aliases?: ReadonlyArray<string>
  readonly tags?: ReadonlyArray<string>
  readonly description?: string
}

/**
 * Flatten the gemoji array into {emoji, shortcodes} entries. Entries
 * without a unicode character (GitHub custom emoji like :shipit:) are
 * skipped — they have no glyph to insert.
 */
export function buildEmojiDb(
  raw: ReadonlyArray<RawEmoji | null | undefined>
): ReadonlyArray<EmojiEntry> {
  const out: EmojiEntry[] = []
  for (const entry of raw) {
    if (entry === null || typeof entry !== 'object') continue
    const emoji = typeof entry.emoji === 'string' ? entry.emoji : ''
    if (emoji.length === 0) continue
    const codes: string[] = []
    for (const alias of entry.aliases ?? []) {
      if (typeof alias === 'string' && alias.length > 0) codes.push(alias)
    }
    for (const tag of entry.tags ?? []) {
      if (typeof tag === 'string' && tag.length > 0 && !codes.includes(tag)) {
        codes.push(tag)
      }
    }
    out.push({ emoji, shortcodes: codes })
  }
  return out
}

/**
 * The shortcode being typed at the caret (`:wor` → "wor"), or null when
 * the caret is not inside a `:word` token. The closing colon is optional
 * so completion works while typing.
 */
export function emojiShortcodeAt(text: string, caret: number): string | null {
  const before = text.slice(0, Math.max(0, caret))
  const match = /:([A-Za-z0-9_+-]*):?$/.exec(before)
  return match !== null ? (match[1] ?? '').toLowerCase() : null
}

/** Matches by shortcode substring (or glyph); capped for the dropdown. */
export function filterEmojiDb(
  db: ReadonlyArray<EmojiEntry>,
  query: string,
  limit = 120
): ReadonlyArray<EmojiEntry> {
  const q = query.toLowerCase().trim()
  if (q.length === 0) return db.slice(0, limit)
  return db
    .filter(
      entry =>
        entry.shortcodes.some(code => code.includes(q)) ||
        entry.emoji.includes(q)
    )
    .slice(0, limit)
}

/** Replace the `:word` token ending at `caret` with the emoji glyph. */
export function applyEmojiShortcode(
  text: string,
  caret: number,
  emoji: string
): { text: string; caret: number } {
  const before = text.slice(0, Math.max(0, caret))
  const match = /:[A-Za-z0-9_+-]*:?$/.exec(before)
  if (match === null) return { text, caret }
  const start = caret - match[0].length
  const after = text.slice(Math.min(text.length, caret))
  return {
    text: `${before.slice(0, start)}${emoji}${after}`,
    caret: start + emoji.length
  }
}