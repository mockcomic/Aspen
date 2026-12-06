import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import { useStore, useStoreState } from '../store'
import { Dialog, Field } from './Dialog'

/**
 * GitHub Desktop's co-author input: name/email pairs that become
 * `Co-authored-by: Name <email>` trailers on the next commit.
 */
export function CoAuthorDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')

  useEffect(() => {
    if (!state.coAuthorsOpen) {
      setName('')
      setEmail('')
    }
  }, [state.coAuthorsOpen])

  if (!state.coAuthorsOpen) return null

  return (
    <Dialog
      title="Co-authors"
      onClose={() => store.setCoAuthorsOpen(false)}
      width={480}
      footer={
        <button className="btn" onClick={() => store.setCoAuthorsOpen(false)}>
          Done
        </button>
      }
    >
      <span className="field-hint">
        Each co-author is added to the commit as a{' '}
        <code>Co-authored-by: Name &lt;email&gt;</code> trailer. Duplicates
        already in the message are not added twice.
      </span>
      <div className="dialog-branch-list">
        {state.coAuthors.length === 0 && (
          <div className="popover-empty">No co-authors yet</div>
        )}
        {state.coAuthors.map((author, index) => (
          <div className="popover-item" key={`${author.email}-${index}`}>
            <span className="branch-line">
              <span className="branch-name">{author.name}</span>
              <small className="popover-path">{author.email}</small>
            </span>
            <button
              className="mini danger"
              title={`Remove ${author.name}`}
              onClick={() => store.removeCoAuthor(index)}
            >
              Remove
            </button>
          </div>
        ))}
      </div>
      <form
        className="coauthor-add"
        onSubmit={e => {
          e.preventDefault()
          store.addCoAuthor(name, email)
          setName('')
          setEmail('')
        }}
      >
        <Field label="Name">
          <input
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="Ada Lovelace"
            aria-label="Co-author name"
          />
        </Field>
        <Field label="Email">
          <input
            type="email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            placeholder="ada@example.com"
            aria-label="Co-author email"
          />
        </Field>
        <button
          className="btn"
          type="submit"
          disabled={name.trim().length === 0 || email.trim().length === 0}
        >
          Add co-author
        </button>
      </form>
    </Dialog>
  )
}