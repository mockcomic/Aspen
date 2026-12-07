/**
 * Aspen's chat panel (GD's Copilot chat, endpoint-agnostic): message shape,
 * the system prompt with repository context, and history trimming. Pure —
 * the transport lives in the chatCompletion channel.
 */

export interface ChatMessage {
  readonly role: 'user' | 'assistant'
  readonly content: string
}

export interface RepoChatContext {
  readonly name: string
  readonly branch: string
  readonly ahead: number
  readonly behind: number
  readonly conflictCount: number
  readonly changedFileCount: number
  readonly head: string
}

export function buildChatSystemPrompt(
  ctx: RepoChatContext | null
): string {
  const base =
    'You are Aspen\'s built-in git assistant inside a desktop Git client. ' +
    'Answer concisely and practically about git, the current repository, and ' +
    'the user\'s workflow. When suggesting commands, use plain git commands ' +
    'the user can run. Never invent repository state; when you need facts ' +
    'you do not have, say so.'
  if (ctx === null) return base
  return (
    base +
    `\n\nCurrent repository context:\n` +
    `- Repository: ${ctx.name}\n` +
    `- Branch: ${ctx.branch} (HEAD ${ctx.head.slice(0, 10)})\n` +
    `- Ahead: ${ctx.ahead}, behind: ${ctx.behind}\n` +
    `- Changed files: ${ctx.changedFileCount}\n` +
    `- Conflicts: ${ctx.conflictCount}`
  )
}

/** Keep the conversation bounded: the last `max` messages, user/assistant alike. */
export function trimChatHistory(
  history: ReadonlyArray<ChatMessage>,
  max: number
): ReadonlyArray<ChatMessage> {
  if (history.length <= max) return history
  return history.slice(history.length - max)
}