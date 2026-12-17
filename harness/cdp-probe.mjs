// Evaluates a JS expression against the running app's renderer page over CDP.
// Usage: node harness/cdp-probe.mjs <port> <expression>
// Connects to http://127.0.0.1:<port>/json, picks the app's page target, and
// runs Runtime.evaluate. Prints the returnByValue result as JSON.
import { readFileSync } from 'node:fs'

const port = process.argv[2] ?? '9222'
// '@file' reads the expression from a file; otherwise the raw argument.
const raw = process.argv[3] ?? ''
const expression = raw.startsWith('@') ? readFileSync(raw.slice(1), 'utf8') : raw

const list = await (await fetch('http://127.0.0.1:' + port + '/json')).json()
const page = list.find(t => t.type === 'page' && /index\.html|aspen/i.test(`${t.url ?? ''} ${t.title ?? ''}`))
if (page === undefined) {
  console.log('no page target; targets:', JSON.stringify(list.map(t => ({ type: t.type, url: t.url, title: t.title }))))
  process.exit(1)
}

const ws = new WebSocket(page.webSocketDebuggerUrl)
const done = new Promise((resolve, reject) => {
  ws.addEventListener('open', () => {
    ws.send(JSON.stringify({
      id: 1,
      method: 'Runtime.evaluate',
      params: { expression, returnByValue: true, awaitPromise: true }
    }))
  })
  ws.addEventListener('message', ev => {
    const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString())
    if (msg.id === 1) {
      if (msg.error !== undefined) reject(new Error(JSON.stringify(msg.error)))
      else resolve(msg.result)
    }
  })
  ws.addEventListener('error', ev => reject(new Error('ws error: ' + (ev.message ?? ev.type))))
  setTimeout(() => reject(new Error('timeout')), 15000)
})

try {
  const result = await done
  if (result.exceptionDetails !== undefined) {
    console.log('EXCEPTION:', JSON.stringify(result.exceptionDetails).slice(0, 600))
  } else {
    const v = result.result?.value
    console.log(typeof v === 'string' ? v : JSON.stringify(v))
  }
} catch (err) {
  console.log('PROBE FAILED:', err.message)
} finally {
  ws.close()
}
