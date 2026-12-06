/**
 * Aspen's markdown renderer (GD's lib/markdown-filters, minimal surface):
 * renders issue/PR/comment bodies to HTML. Escapes first, then applies a
 * conservative markdown subset — headings, lists, quotes, fenced code,
 * bold/italic/code spans, links and images. URL schemes outside
 * http(s)/relative/mailto are dropped (no javascript:).
 */

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function safeUrl(url: string): string | null {
  const trimmed = url.trim()
  if (trimmed.length === 0) return null
  if (/^(https?:\/\/|\/|#|mailto:)/i.test(trimmed)) return trimmed
  // Any other scheme (javascript:, data:, …) is dropped.
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return null
  return trimmed
}

function inlineSpans(escaped: string): string {
  let out = escaped
  out = out.replace(
    /!\[([^\]]*)\]\(([^)\s]+)\)/g,
    (_m, alt: string, url: string) => {
      const safe = safeUrl(url)
      return safe === null
        ? alt
        : `<img class="md-img" src="${safe}" alt="${alt}" loading="lazy" />`
    }
  )
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, text: string, url: string) => {
    const safe = safeUrl(url)
    return safe === null
      ? text
      : `<a href="${safe}" rel="nofollow noopener noreferrer" target="_blank">${text}</a>`
  })
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>')
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  out = out.replace(/(^|[^\w*])\*([^*\n]+)\*(?=[^\w*]|$)/g, '$1<em>$2</em>')
  return out
}

function renderParagraphBlock(block: string[]): string {
  return `<p>${block.map(inlineSpans).join('<br />')}</p>`
}

function renderBlocks(text: string): string {
  const lines = text.split('\n')
  const out: string[] = []
  let listItems: string[] = []
  let paragraph: string[] = []

  const flushList = (): void => {
    if (listItems.length === 0) return
    out.push(`<ul>${listItems.map(item => `<li>${inlineSpans(item)}</li>`).join('')}</ul>`)
    listItems = []
  }
  const flushParagraph = (): void => {
    if (paragraph.length === 0) return
    out.push(renderParagraphBlock(paragraph))
    paragraph = []
  }

  for (const raw of lines) {
    const line = raw.trimEnd()
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading !== null) {
      flushList()
      flushParagraph()
      const level = (heading[1] ?? '#').length
      out.push(`<h${level} class="md-heading">${inlineSpans(escapeHtml(heading[2] ?? ''))}</h${level}>`)
      continue
    }
    const quote = /^>\s?(.*)$/.exec(line)
    if (quote !== null) {
      flushList()
      flushParagraph()
      out.push(`<blockquote class="md-quote">${inlineSpans(escapeHtml(quote[1] ?? ''))}</blockquote>`)
      continue
    }
    const item = /^\s*[-*]\s+(.*)$/.exec(line) ?? /^\s*\d+[.)]\s+(.*)$/.exec(line)
    if (item !== null) {
      flushParagraph()
      listItems.push(escapeHtml(item[1] ?? ''))
      continue
    }
    if (line.trim().length === 0) {
      flushList()
      flushParagraph()
      continue
    }
    flushList()
    paragraph.push(escapeHtml(line))
  }
  flushList()
  flushParagraph()
  return out.join('\n')
}

export function renderMarkdown(text: string): string {
  const parts = text.split('```')
  let html = ''
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i] ?? ''
    if (i % 2 === 1) {
      const code = part.replace(/^\n/, '').replace(/\n$/, '')
      html += `<pre class="md-code"><code>${escapeHtml(code)}</code></pre>\n`
      continue
    }
    html += renderBlocks(part)
  }
  return html
}