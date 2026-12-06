import { useState, type JSX } from 'react'
import { useStore, useStoreState } from '../store'

/**
 * Aspen's chat panel (GD's Copilot chat, endpoint-agnostic): talks to the
 * configured OpenAI-compatible endpoint with repository context.
 */
export function ChatView(): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  const [draft, setDraft] = useState('')

  const settings = state.settings
  const model = settings?.ai.model ?? ''
  const selectedId = settings?.ai.selectedProviderId ?? null
  const providerLabel =
    selectedId !== null
      ? (settings?.ai.providers.find(p => p.id === selectedId)?.label ??
        'provider')
      : 'legacy endpoint'

  const send = (): void => {
    if (draft.trim().length === 0 || state.chatBusy) return
    void store.chatSend(draft)
    setDraft('')
  }

  return (
    <div className="chat-view">
      <div className="chat-head">
        <span className="chat-endpoint muted">
          {model.length > 0 ? model : 'No model configured'} · {providerLabel}
        </span>
        <button
          className="mini"
          onClick={() => store.clearChat()}
          disabled={state.chatMessages.length === 0}
        >
          Clear
        </button>
      </div>
      <div className="chat-messages" role="log" aria-label="Chat messages">
        {state.chatMessages.length === 0 && (
          <div className="chat-empty muted">
            Ask about the repository, a conflict, or a git workflow. The
            assistant sees the branch and status context and answers through
            your configured AI endpoint (Preferences → AI agent).
          </div>
        )}
        {state.chatMessages.map((m, i) => (
          <div className={`chat-msg ${m.role}`} key={i}>
            <span className="chat-role">{m.role === 'user' ? 'You' : 'Aspen'}</span>
            <div className="chat-content">{m.content}</div>
          </div>
        ))}
        {state.chatBusy && (
          <div className="chat-msg assistant">
            <span className="chat-role">Aspen</span>
            <div className="chat-content muted">Thinking…</div>
          </div>
        )}
      </div>
      <div className="chat-input">
        <textarea
          rows={2}
          placeholder="Ask Aspen about this repository… (Enter sends, Shift+Enter newline)"
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              send()
            }
          }}
          aria-label="Chat message"
        />
        <button
          className="btn primary"
          disabled={state.chatBusy || draft.trim().length === 0}
          onClick={send}
        >
          Send
        </button>
      </div>
    </div>
  )
}