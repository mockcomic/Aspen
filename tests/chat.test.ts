import { describe, expect, it } from 'vitest'
import {
  buildChatSystemPrompt,
  trimChatHistory,
  type ChatMessage,
  type RepoChatContext
} from '../src/shared/chat'

const ctx: RepoChatContext = {
  name: 'aspen',
  branch: 'feature/chat',
  ahead: 2,
  behind: 1,
  conflictCount: 0,
  changedFileCount: 5,
  head: 'abcdef1234567890abcdef1234567890abcdef12'
}

describe('buildChatSystemPrompt', () => {
  it('includes the repository context', () => {
    const prompt = buildChatSystemPrompt(ctx)
    expect(prompt).toContain('aspen')
    expect(prompt).toContain('feature/chat')
    expect(prompt).toContain('abcdef1234')
    expect(prompt).toContain('Ahead: 2, behind: 1')
    expect(prompt).toContain('Changed files: 5')
    expect(prompt).toContain('Conflicts: 0')
  })

  it('falls back to the bare prompt without a repository', () => {
    const prompt = buildChatSystemPrompt(null)
    expect(prompt).toContain('git assistant')
    expect(prompt).not.toContain('Repository:')
  })
})

describe('trimChatHistory', () => {
  const history: ChatMessage[] = Array.from({ length: 30 }, (_, i) => ({
    role: i % 2 === 0 ? 'user' : 'assistant',
    content: `m${i}`
  }))

  it('keeps everything when under the cap', () => {
    expect(trimChatHistory(history.slice(0, 10), 20)).toHaveLength(10)
  })

  it('keeps the last messages', () => {
    const trimmed = trimChatHistory(history, 20)
    expect(trimmed).toHaveLength(20)
    expect(trimmed[0]?.content).toBe('m10')
    expect(trimmed[trimmed.length - 1]?.content).toBe('m29')
  })
})