import type { JSX, MutableRefObject } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { DiffCheck, FilePreview } from '../../../shared/models'
import { isPlainEnter } from '../keys'
import Prism from 'prismjs'
import 'prismjs/components/prism-clike'
import 'prismjs/components/prism-javascript'
import 'prismjs/components/prism-typescript'
import 'prismjs/components/prism-jsx'
import 'prismjs/components/prism-tsx'
import 'prismjs/components/prism-json'
import 'prismjs/components/prism-css'
import 'prismjs/components/prism-scss'
import 'prismjs/components/prism-python'
import 'prismjs/components/prism-bash'
import 'prismjs/components/prism-yaml'
import 'prismjs/components/prism-markdown'
import 'prismjs/components/prism-go'
import 'prismjs/components/prism-rust'
import 'prismjs/components/prism-java'
import 'prismjs/components/prism-c'
import 'prismjs/components/prism-cpp'
import 'prismjs/components/prism-csharp'
import 'prismjs/components/prism-ini'
import 'prismjs/components/prism-toml'
import type { DiffLine } from '../diff-parse'
import {
  buildSplitRows,
  countLineMatches,
  isBinaryDiff,
  markMatchesInHtml,
  parseDiff
} from '../diff-parse'
import { formatBytes } from '../format'
import { ModelPreview } from './ModelPreview'
import { ImageDiffView } from './ImageDiffView'
import {
  buildSelectionPatch,
  effectiveNewNumbers
} from '../../../shared/diff-selection'

const EXT_LANGUAGES = new Map<string, string>([
  ['ts', 'typescript'],
  ['tsx', 'tsx'],
  ['js', 'javascript'],
  ['jsx', 'jsx'],
  ['mjs', 'javascript'],
  ['cjs', 'javascript'],
  ['json', 'json'],
  ['css', 'css'],
  ['scss', 'scss'],
  ['py', 'python'],
  ['sh', 'bash'],
  ['bash', 'bash'],
  ['yml', 'yaml'],
  ['yaml', 'yaml'],
  ['md', 'markdown'],
  ['go', 'go'],
  ['rs', 'rust'],
  ['java', 'java'],
  ['c', 'c'],
  ['h', 'c'],
  ['cpp', 'cpp'],
  ['hpp', 'cpp'],
  ['cs', 'csharp'],
  ['ini', 'ini'],
  ['toml', 'toml']
])

const RENDER_LIMIT = 3000

const VIEW_KEY = 'aspen.diffView'

interface DiffViewState {
  readonly split: boolean
  readonly wrap: boolean
}

function readViewState(): DiffViewState {
  try {
    const raw = localStorage.getItem(VIEW_KEY)
    if (raw === null) return { split: false, wrap: true }
    const parsed = JSON.parse(raw) as Partial<DiffViewState>
    return {
      split: parsed.split === true,
      wrap: parsed.wrap !== false
    }
  } catch {
    return { split: false, wrap: true }
  }
}

function languageFor(path: string | null): string | null {
  if (path === null) return null
  const dot = path.lastIndexOf('.')
  if (dot === -1) return null
  return EXT_LANGUAGES.get(path.slice(dot + 1).toLowerCase()) ?? null
}

function highlightText(text: string, language: string | null): string {
  if (language !== null && Prism.languages[language] !== undefined) {
    try {
      return Prism.highlight(text, Prism.languages[language], language)
    } catch {
    }
  }
  return escapeHtml(text)
}

function highlight(line: DiffLine, language: string | null): string {
  const highlightable =
    line.kind === 'add' || line.kind === 'del' || line.kind === 'ctx'
  if (line.segments !== undefined && line.segments.length > 0) {
    return line.segments
      .map(s => {
        const html = highlightText(s.text, highlightable ? language : null)
        return s.changed
          ? `<span class="word-${line.kind === 'add' ? 'ins' : 'del'}">${html}</span>`
          : html
      })
      .join('')
  }
  if (highlightable) return highlightText(line.text, language)
  return escapeHtml(line.text)
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

export function DiffView({
  diff,
  title,
  emptyTitle,
  emptyHint,
  error,
  preview,
  oldPreview,
  checks,
  findSignal,
  tabSize,
  onRetry,
  onOpenFile,
  onStageSelected
}: {
  diff: string | null
  title: string | null
  emptyTitle: string
  emptyHint: string
  error?: string | null
  preview?: FilePreview | null
  oldPreview?: FilePreview | null
  checks?: ReadonlyArray<DiffCheck>
  findSignal?: number
  tabSize?: number
  onRetry?: () => void
  onOpenFile?: () => void

  onStageSelected?: (patch: string) => void
}): JSX.Element {
  const language = useMemo(() => languageFor(title), [title])
  const lines = useMemo(() => (diff !== null && diff !== '…' ? parseDiff(diff) : []), [diff])
  const checkByNewNo = useMemo(() => {
    const map = new Map<number, DiffCheck>()
    for (const check of checks ?? []) map.set(check.line, check)
    return map
  }, [checks])

  const [selectedLines, setSelectedLines] = useState<ReadonlySet<number>>(
    new Set()
  )
  const effNumbers = useMemo(() => effectiveNewNumbers(lines), [lines])
  useEffect(() => {
    setSelectedLines(new Set())
  }, [lines])
  const toggleLine = (eff: number): void => {
    setSelectedLines(prev => {
      const next = new Set(prev)
      if (next.has(eff)) next.delete(eff)
      else next.add(eff)
      return next
    })
  }
  const stageSelection = (): void => {
    if (selectedLines.size === 0 || onStageSelected === undefined) return
    const patch = buildSelectionPatch(lines, selectedLines)
    if (patch !== null) onStageSelected(patch)
  }
  const [findOpen, setFindOpen] = useState(false)
  const [findQuery, setFindQuery] = useState('')
  const [findIndex, setFindIndex] = useState(0)
  const findInputRef = useRef<HTMLInputElement>(null)
  const rowRefs = useRef<Array<HTMLTableRowElement | null>>([])

  useEffect(() => {
    if (findSignal !== undefined && findSignal > 0) {
      setFindOpen(true)
      requestAnimationFrame(() => {
        findInputRef.current?.focus()
        findInputRef.current?.select()
      })
    }
  }, [findSignal])

  useEffect(() => {
    setFindIndex(0)
  }, [findQuery, diff, title])

  const matches = useMemo(() => {
    if (findQuery.trim().length === 0) return [] as ReadonlyArray<number>
    const out: number[] = []
    lines.forEach((line, i) => {
      const n = countLineMatches(line.text, findQuery)
      for (let k = 0; k < n; k++) out.push(i)
    })
    return out
  }, [lines, findQuery])

  function gotoMatch(delta: number): void {
    if (matches.length === 0) return
    const next = (findIndex + delta + matches.length) % matches.length
    setFindIndex(next)
    rowRefs.current[matches[next]]?.scrollIntoView({ block: 'center' })
  }
  const [view, setView] = useState<DiffViewState>(readViewState)
  const [showAll, setShowAll] = useState(false)
  const [modelAsText, setModelAsText] = useState(false)

  useEffect(() => {
    setShowAll(false)
    setModelAsText(false)
  }, [diff, title])

  if (diff === '…') {
    return <div className="diff-view empty-diff">Loading diff…</div>
  }

  if (error !== undefined && error !== null) {
    return (
      <div className="diff-view empty-diff">
        <h2>This diff could not be read</h2>
        <p className="diff-error">{error}</p>
        {onRetry !== undefined && (
          <p>
            <button className="btn" onClick={onRetry}>
              Try again
            </button>
          </p>
        )}
      </div>
    )
  }

  if (diff === null || diff.trim().length === 0) {
    return (
      <div className="diff-view empty-diff">
        <h2>{emptyTitle}</h2>
        <p>{emptyHint}</p>
      </div>
    )
  }

  const isModel = preview?.kind === 'model'

  const hasTextChanges = lines.some(
    l => l.kind === 'add' || l.kind === 'del' || l.kind === 'ctx'
  )
  if (isBinaryDiff(diff) && !hasTextChanges) {
    if (preview !== undefined && preview !== null) {
      if (
        preview.kind === 'image' &&
        oldPreview !== undefined &&
        oldPreview !== null &&
        oldPreview.kind === 'image' &&
        oldPreview.data !== undefined &&
        preview.data !== undefined
      ) {
        return (
          <ImageDiffView
            old={oldPreview}
            next={preview}
            title={title}
            onOpenFile={onOpenFile}
          />
        )
      }
      return <MediaPreview preview={preview} title={title} onOpenFile={onOpenFile} />
    }
    if (
      oldPreview !== undefined &&
      oldPreview !== null &&
      oldPreview.kind === 'image' &&
      oldPreview.data !== undefined
    ) {

      return <MediaPreview preview={oldPreview} title={title} onOpenFile={onOpenFile} />
    }
    return (
      <div className="diff-view empty-diff">
        <h2>Binary file</h2>
        <p>{title}</p>
        <p className="muted">Git reports this as a binary change, so there is no text diff to show.</p>
      </div>
    )
  }

  const truncated = !showAll && lines.length > RENDER_LIMIT
  const visible = truncated ? lines.slice(0, RENDER_LIMIT) : lines

  if (isModel === true && preview !== undefined && preview !== null && modelAsText === false) {
    return (
      <MediaPreview
        preview={preview}
        title={title}
        onOpenFile={onOpenFile}
        onShowText={() => setModelAsText(true)}
      />
    )
  }

  return (
    <div
      className={`diff-view${view.wrap ? '' : ' nowrap'}`}
      style={tabSize !== undefined ? { tabSize } : undefined}
    >
      {title !== null && (
        <div className="diff-title">
          <span className="diff-title-path">{title}</span>
          <span className="diff-title-actions">
            {isModel === true && (
              <button className="mini" onClick={() => setModelAsText(false)} title="Show the 3D model">
                3D view
              </button>
            )}
            <button
              className="mini"
              title="Show changes side by side"
              onClick={() => updateView(setView, view, { split: !view.split })}
            >
              {view.split ? 'Unified' : 'Split'}
            </button>
            <button
              className="mini"
              title="Wrap long lines"
              onClick={() => updateView(setView, view, { wrap: !view.wrap })}
            >
              {view.wrap ? 'No wrap' : 'Wrap'}
            </button>
            {onStageSelected !== undefined && selectedLines.size > 0 && (
              <button
                className="mini"
                onClick={stageSelection}
                title="Stage exactly the selected lines (git apply --cached --recount), then commit as usual"
              >
                Stage {selectedLines.size} line{selectedLines.size === 1 ? '' : 's'}
              </button>
            )}
            {onOpenFile !== undefined && (
              <button className="mini" onClick={onOpenFile} title="Open in default program">
                Open
              </button>
            )}
          </span>
        </div>
      )}
      {findOpen && (
        <div className="diff-find">
          <input
            ref={findInputRef}
            className="diff-find-input"
            type="search"
            placeholder="Find in diff"
            aria-label="Find in diff"
            value={findQuery}
            onChange={e => setFindQuery(e.target.value)}
            onKeyDown={e => {
              if (isPlainEnter(e)) {
                e.preventDefault()
                gotoMatch(e.shiftKey ? -1 : 1)
              } else if (e.key === 'Escape') {
                setFindOpen(false)
              }
            }}
          />
          <span className="diff-find-count">
            {findQuery.trim().length === 0
              ? ''
              : matches.length === 0
                ? '0/0'
                : `${findIndex + 1}/${matches.length}`}
          </span>
          <button
            className="mini"
            title="Previous match (Shift+Enter)"
            onClick={() => gotoMatch(-1)}
          >
            ↑
          </button>
          <button
            className="mini"
            title="Next match (Enter)"
            onClick={() => gotoMatch(1)}
          >
            ↓
          </button>
          <button
            className="mini"
            title="Close find (Esc)"
            onClick={() => setFindOpen(false)}
          >
            ✕
          </button>
        </div>
      )}
      {view.split ? (
        <SplitTable
          lines={visible}
          language={language}
          checkByNewNo={checkByNewNo}
          findQuery={findQuery}
          rowRefs={rowRefs}
          effNumbers={effNumbers}
          selectedLines={selectedLines}
          onToggle={toggleLine}
        />
      ) : (
        <table className="diff-table">
          <tbody>
            {visible.map((line, i) => {
              const check =
                line.newNo !== undefined && line.newNo !== null
                  ? checkByNewNo.get(line.newNo)
                  : undefined
              return (
                <tr
                  key={i}
                  ref={el => {
                    rowRefs.current[i] = el
                  }}
                  className={`diff-line ${line.kind}${check !== undefined ? ' has-check' : ''}`}
                >
                  <td className="lineno">{line.oldNo ?? ''}</td>
                  <td className="lineno">{line.newNo ?? ''}</td>
                  <td className="sign">{signFor(line.kind)}</td>
                  <td className="select-mark">
                    {(line.kind === 'add' || line.kind === 'del') &&
                      effNumbers[i] !== null && (
                        <input
                          type="checkbox"
                          checked={selectedLines.has(effNumbers[i] as number)}
                          onChange={() => toggleLine(effNumbers[i] as number)}
                          aria-label={`Select line ${effNumbers[i] as number}`}
                        />
                      )}
                  </td>
                  <td
                    className="content"
                    dangerouslySetInnerHTML={{
                      __html: markMatchesInHtml(
                        highlight(line, language),
                        findQuery
                      )
                    }}
                  />
                  <td className="check-mark">
                    {check !== undefined ? (
                      <span title={check.message} aria-label={check.message}>
                        ⚠
                      </span>
                    ) : (
                      ''
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {truncated && (
        <div className="diff-truncated">
          Showing {RENDER_LIMIT} of {lines.length} lines —{' '}
          <button className="mini" onClick={() => setShowAll(true)}>
            Show all
          </button>
        </div>
      )}
    </div>
  )
}

function updateView(
  setter: (v: DiffViewState) => void,
  current: DiffViewState,
  patch: Partial<DiffViewState>
): void {
  const next = { ...current, ...patch }
  setter(next)
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify(next))
  } catch {
  }
}

const KIND_LABELS: Record<FilePreview['kind'], string> = {
  image: 'Image',
  video: 'Video',
  audio: 'Audio',
  model: 'Model'
}

function MediaPreview({
  preview,
  title,
  onOpenFile,
  onShowText
}: {
  preview: FilePreview
  title: string | null
  onOpenFile?: () => void
  onShowText?: () => void
}): JSX.Element {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setUrl(null)
    setFailed(false)
    if (preview.data === undefined || preview.kind === 'model') return
    const objectUrl = URL.createObjectURL(new Blob([preview.data], { type: preview.mime }))
    setUrl(objectUrl)
    return () => {
      URL.revokeObjectURL(objectUrl)
    }
  }, [preview])

  return (
    <div className="diff-view media-preview-view">
      {title !== null && (
        <div className="diff-title">
          <span className="diff-title-path">{title}</span>
          <span className="diff-title-actions">
            {onShowText !== undefined && (
              <button className="mini" onClick={onShowText} title="Show the line diff instead">
                Text diff
              </button>
            )}
            {onOpenFile !== undefined && (
              <button className="mini" onClick={onOpenFile} title="Open in default program">
                Open
              </button>
            )}
          </span>
        </div>
      )}
      <div className="media-preview">
        {preview.data === undefined ? (
          <p className="muted">
            {KIND_LABELS[preview.kind]} is {formatBytes(preview.byteLength)} — too large to
            preview here.
          </p>
        ) : preview.kind === 'model' ? (
          <ModelPreview preview={preview} path={title} />
        ) : failed ? (
          <p className="muted">
            This {preview.kind} could not be played here — Aspen's viewer only ships the
            codecs Chromium itself has.
          </p>
        ) : url === null ? (
          <p className="muted">Loading preview…</p>
        ) : (
          <>
            {preview.kind === 'image' && (
              <img src={url} alt={title ?? 'Image preview'} onError={() => setFailed(true)} />
            )}
            {preview.kind === 'video' && (
              <video src={url} controls onError={() => setFailed(true)} />
            )}
            {preview.kind === 'audio' && (
              <audio src={url} controls onError={() => setFailed(true)} />
            )}
            <p className="media-caption muted">
              {KIND_LABELS[preview.kind]} · {formatBytes(preview.byteLength)}
            </p>
          </>
        )}
      </div>
    </div>
  )
}

function SplitTable({
  lines,
  language,
  checkByNewNo,
  findQuery,
  rowRefs,
  effNumbers,
  selectedLines,
  onToggle
}: {
  lines: ReadonlyArray<DiffLine>
  language: string | null
  checkByNewNo: Map<number, DiffCheck>
  findQuery: string
  rowRefs: MutableRefObject<Array<HTMLTableRowElement | null>>
  effNumbers: ReadonlyArray<number | null>
  selectedLines: ReadonlySet<number>
  onToggle: (eff: number) => void
}): JSX.Element {
  const rows = useMemo(() => buildSplitRows(lines), [lines])
  const indexOf = useMemo(() => {
    const map = new Map<DiffLine, number>()
    lines.forEach((line, i) => map.set(line, i))
    return map
  }, [lines])
  const selectBox = (line: DiffLine | undefined): JSX.Element | null => {
    if (line === undefined || (line.kind !== 'add' && line.kind !== 'del')) return null
    const index = indexOf.get(line)
    const eff = index === undefined ? null : effNumbers[index]
    if (eff === null || eff === undefined) return null
    return (
      <input
        type="checkbox"
        checked={selectedLines.has(eff)}
        onChange={() => onToggle(eff)}
        aria-label={`Select line ${eff}`}
      />
    )
  }
  return (
    <table className="diff-table split">
      <tbody>
        {rows.map((row, i) => {
          const rightCheck =
            row.right !== undefined &&
            row.right.newNo !== undefined &&
            row.right.newNo !== null
              ? checkByNewNo.get(row.right.newNo)
              : undefined
          return row.hunk !== undefined ? (
            <tr key={i} className="diff-line hunk">
              <td className="lineno" />
              <td className="sign">@</td>
              <td className="content" colSpan={7}>
                {escapeHtml(row.hunk)}
              </td>
            </tr>
          ) : (
            <tr
              key={i}
              ref={el => {
                const left = row.left !== undefined ? indexOf.get(row.left) : undefined
                const right = row.right !== undefined ? indexOf.get(row.right) : undefined
                if (left !== undefined) rowRefs.current[left] = el
                if (right !== undefined && right !== left) rowRefs.current[right] = el
              }}
              className={`diff-line split-row${rightCheck !== undefined ? ' has-check' : ''}`}
            >
              <td className="lineno">{row.left?.oldNo ?? ''}</td>
              <td className="select-mark">{selectBox(row.left)}</td>
              <td
                className={`content side left${
                  row.left !== undefined ? ` ${row.left.kind}` : ' empty'
                }`}
                dangerouslySetInnerHTML={{
                  __html:
                    row.left !== undefined
                      ? markMatchesInHtml(
                          highlight(row.left, language),
                          findQuery
                        )
                      : ''
                }}
              />
              <td className="lineno">{row.right?.newNo ?? ''}</td>
              <td className="select-mark">{selectBox(row.right)}</td>
              <td
                className={`content side right${
                  row.right !== undefined ? ` ${row.right.kind}` : ' empty'
                }`}
                dangerouslySetInnerHTML={{
                  __html:
                    row.right !== undefined
                      ? markMatchesInHtml(
                          highlight(row.right, language),
                          findQuery
                        )
                      : ''
                }}
              />
              <td className="check-mark">
                {rightCheck !== undefined ? (
                  <span
                    title={rightCheck.message}
                    aria-label={rightCheck.message}
                  >
                    ⚠
                  </span>
                ) : (
                  ''
                )}
              </td>
            </tr>
          )
          })}
      </tbody>
    </table>
  )
}

function signFor(kind: DiffLine['kind']): string {
  switch (kind) {
    case 'add':
      return '+'
    case 'del':
      return '-'
    case 'hunk':
      return '@'
    default:
      return ''
  }
}
