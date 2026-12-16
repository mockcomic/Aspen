// Captures the app's renderer page as a PNG over CDP.
// Usage: node harness/cdp-shot.mjs <port> <out.png>
const port = process.argv[2] ?? '9222'
const outPath = process.argv[3]

const list = await (await fetch('http://127.0.0.1:' + port + '/json')).json()
const page = list.find(t => t.type === 'page' && /index\.html|aspen/i.test(t.url ?? t.title ?? ''))
if (page === undefined) {
  console.log('no page target')
  process.exit(1)
}

const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej) })

let nextId = 1
const pending = new Map()
ws.addEventListener('message', ev => {
  const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString())
  if (msg.id !== undefined && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id)
    pending.delete(msg.id)
    msg.error !== undefined ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result)
  }
})
const send = (method, params) =>
  new Promise((resolve, reject) => {
    const id = nextId++
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params: params ?? {} }))
    setTimeout(() => reject(new Error(method + ' timeout')), 15000)
  })

const result = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
const { writeFileSync } = await import('node:fs')
writeFileSync(outPath, Buffer.from(result.data, 'base64'))
console.log('saved', outPath, Buffer.from(result.data, 'base64').length, 'bytes')
ws.close()
