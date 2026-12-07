import { describe, expect, it } from 'vitest'
import {
  planProviderKeyWrites,
  resolveAiProviderBase,
  type AiProviderRecord
} from '../src/shared/ai-providers'

const existing: AiProviderRecord[] = [
  { id: 'a', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o' },
  { id: 'b', label: 'Local', baseUrl: 'http://localhost:11434/v1', model: 'llama3' }
]

describe('planProviderKeyWrites', () => {
  it('stores new records and writes fresh keys', () => {
    const plan = planProviderKeyWrites([], [
      { id: 'a', label: 'OpenAI', baseUrl: 'https://x/v1', model: 'm', key: 'sk-1' }
    ])
    expect(plan.records).toEqual([
      { id: 'a', label: 'OpenAI', baseUrl: 'https://x/v1', model: 'm' }
    ])
    expect(plan.keyWrites).toEqual([{ id: 'a', key: 'sk-1' }])
    expect(plan.keyRemovals).toEqual([])
  })

  it('keeps existing keys when the patch carries none', () => {
    const plan = planProviderKeyWrites(existing, [
      { id: 'a', label: 'OpenAI 2', baseUrl: existing[0]?.baseUrl ?? '', model: 'm2' }
    ])
    expect(plan.keyWrites).toEqual([])
    expect(plan.keyRemovals).toEqual(['b'])
    expect(plan.records).toHaveLength(1)
    expect(plan.records[0]?.label).toBe('OpenAI 2')
  })

  it('removes keys for blanked keys and dropped providers', () => {
    const plan = planProviderKeyWrites(existing, [
      { id: 'a', label: 'A', baseUrl: 'u', model: 'm', key: '   ' },
      { id: 'b', label: 'B', baseUrl: 'u', model: 'm', key: null }
    ])
    expect([...plan.keyRemovals].sort()).toEqual(['a', 'b'])
    expect(plan.keyWrites).toEqual([])
  })

  it('dedupes ids and skips blank ones', () => {
    const plan = planProviderKeyWrites([], [
      { id: 'a', label: 'A', baseUrl: 'u', model: 'm' },
      { id: 'a', label: 'A dup', baseUrl: 'u', model: 'm' },
      { id: '  ', label: 'Blank', baseUrl: 'u', model: 'm' }
    ])
    expect(plan.records).toHaveLength(1)
    expect(plan.records[0]?.label).toBe('A')
  })
})

describe('resolveAiProviderBase', () => {
  it('resolves the selected provider', () => {
    expect(resolveAiProviderBase(existing, 'b')?.model).toBe('llama3')
  })

  it('returns null for legacy mode or unknown ids', () => {
    expect(resolveAiProviderBase(existing, null)).toBeNull()
    expect(resolveAiProviderBase(existing, '')).toBeNull()
    expect(resolveAiProviderBase(existing, 'zzz')).toBeNull()
  })
})