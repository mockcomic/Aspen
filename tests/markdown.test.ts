import { describe, expect, it } from 'vitest'
import { renderMarkdown } from '../src/shared/markdown'

describe('renderMarkdown', () => {
  it('escapes raw HTML first (no injection)', () => {
    const html = renderMarkdown('<script>alert(1)</script> **bold**')
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('<strong>bold</strong>')
  })

  it('renders headings, lists and quotes', () => {
    const html = renderMarkdown('# Title\n\n- one\n- two\n\n> quoted')
    expect(html).toContain('<h1 class="md-heading">Title</h1>')
    expect(html).toContain('<ul><li>one</li><li>two</li></ul>')
    expect(html).toContain('<blockquote class="md-quote">quoted</blockquote>')
  })

  it('renders fenced code blocks verbatim', () => {
    const html = renderMarkdown('```\nconst a = 1 < 2;\n```')
    expect(html).toContain('<pre class="md-code"><code>')
    expect(html).toContain('const a = 1 &lt; 2;')
  })

  it('renders links and images, dropping javascript: URLs', () => {
    const html = renderMarkdown(
      '[site](https://example.com) ![img](https://x.io/a.png) [bad](javascript:alert(1))'
    )
    expect(html).toContain('<a href="https://example.com"')
    expect(html).toContain('<img class="md-img" src="https://x.io/a.png"')
    expect(html).not.toContain('javascript:')
    expect(html).toContain('bad')
  })

  it('renders bold, italic and inline code', () => {
    const html = renderMarkdown('**b** *i* `c`')
    expect(html).toContain('<strong>b</strong>')
    expect(html).toContain('<em>i</em>')
    expect(html).toContain('<code>c</code>')
  })

  it('drops protocol-relative links and leaves formatting inside code alone', () => {
    const html = renderMarkdown('[x](//evil.example/phish) `**bold** [a](https://evil.test)`')
    expect(html).not.toContain('evil.example')
    expect(html).toContain('<code>**bold** [a](https://evil.test)</code>')
    expect(html).not.toContain('<strong>bold</strong>')
  })

  it('strips a fence language tag from the code body', () => {
    const html = renderMarkdown('```js\nalert(1)\n```')
    expect(html).toContain('alert(1)')
    expect(html).not.toContain('js\nalert')
  })
})