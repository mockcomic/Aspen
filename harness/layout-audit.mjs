// Layout audit for the non-dialog surfaces of the Aspen renderer, over CDP.
// Drives the live dev app (ASPEN_CDP_PORT) through a registry of app states at
// the minimum content size (960x560) and the default (1280x840) and measures:
//   - root/viewport overflow
//   - every named surface's rect vs the viewport and a usable-size floor
//   - controls escaping the viewport
//   - horizontal scrollers and clipped text without an ellipsis/tooltip
//   - context-menu boxes near window edges
// Writes .qa-work/dialog-fit/<tag>/layout-report.jsonl + PNGs of flagged states.
// Usage: node harness/layout-audit.mjs <port> <tag>
import { writeFileSync, mkdirSync } from 'node:fs'

const port = process.argv[2] ?? '9334'
const tag = process.argv[3] ?? 'run'
const OUT = `.qa-work/dialog-fit/${tag}`
mkdirSync(OUT, { recursive: true })

const VIEWPORTS = [
  { w: 960, h: 560, name: 'min-960x560' },
  { w: 1000, h: 700, name: 'narrow-1000x700' },
  { w: 1280, h: 840, name: 'default-1280x840' }
]

const sleep = ms => new Promise(r => setTimeout(r, ms))
let ws = null
let seq = 0
const pending = new Map()
const findPage = async () => {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  const page = targets.find(p => p.type === 'page' && /aspen|localhost/i.test(`${p.url} ${p.title}`))
  if (page === undefined) throw new Error('no page target')
  return page
}
const connect = async () => {
  const page = await findPage()
  const sock = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((res, rej) => {
    sock.onopen = res
    sock.onerror = () => rej(new Error('ws'))
    setTimeout(() => rej(new Error('ws open timeout')), 8000)
  })
  sock.onmessage = ev => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id)
      pending.delete(msg.id)
      msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result)
    }
  }
  // A vite restart navigates the page and orphans this socket; reject every
  // in-flight call so the state loop can reconnect instead of hanging.
  const drop = why => {
    for (const { rej } of pending.values()) rej(new Error(why))
    pending.clear()
  }
  sock.onclose = () => drop('ws closed mid-call')
  sock.onerror = () => drop('ws error mid-call')
  ws = sock
  return page
}
await connect()
const send = (method, params = {}, timeoutMs = 25000) => new Promise((res, rej) => {
  const id = ++seq
  const timer = setTimeout(() => {
    if (pending.has(id)) {
      pending.delete(id)
      rej(new Error(`cdp timeout: ${method}`))
    }
  }, timeoutMs)
  pending.set(id, {
    res: v => { clearTimeout(timer); res(v) },
    rej: v => { clearTimeout(timer); rej(v) }
  })
  ws.send(JSON.stringify({ id, method, params }))
})
const evaluate = async expression => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
  return r.result.value
}
const shot = async name => {
  const r = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.data, 'base64'))
}

const FIND_STORE = `(async () => {
  try {
    // Prefer the app's live instance (window.__aspenStore dev hook): after an
    // HMR invalidation a bare import can resolve to a fresh, un-initialised
    // store while React renders the versioned one.
    if (window.__aspenStore !== undefined) { window.__fitStore = window.__aspenStore; return 'store via __aspenStore'; }
    const mod = await import('/src/store.ts');
    window.__fitStore = mod.store;
    return 'store via /src/store.ts' + (mod.store.inited ? '' : ' (FRESH instance!)');
  } catch (e) { return 'store failed: ' + e.message; }
})()`

// ---------------------------------------------------------------- states
// s = window.__fitStore. Each setup returns a note; teardown restores.
const REPO_PICK = `
  if (s.state.selectedRepo === null && s.state.repositories.length > 0) {
    const pick = s.state.repositories.find(r => /BetterGitHub/i.test(r.path ?? r.name ?? '')) ?? s.state.repositories[0];
    await s.selectRepo(pick);
  }
  await new Promise(r => setTimeout(r, 900));
`
const STATES = [
  {
    name: 'review',
    setup: `${REPO_PICK} s.setView('review');`,
    teardown: `s.setView('review');`
  },
  {
    name: 'history',
    setup: `${REPO_PICK} s.setView('history'); await new Promise(r => setTimeout(r, 600));`,
    teardown: `s.setView('review');`
  },
  {
    name: 'chat',
    setup: `${REPO_PICK} s.setView('chat');`,
    teardown: `s.setView('review');`
  },
  {
    name: 'pulls',
    setup: `${REPO_PICK} s.setView('pulls'); await new Promise(r => setTimeout(r, 400));`,
    teardown: `s.setView('review');`
  },
  {
    name: 'branches',
    setup: `${REPO_PICK} s.setView('branches');`,
    teardown: `s.setView('review');`
  },
  {
    name: 'scripts',
    setup: `${REPO_PICK} s.setView('scripts'); await new Promise(r => setTimeout(r, 400));`,
    teardown: `s.setView('review');`
  },
  {
    name: 'terminal-open',
    setup: `${REPO_PICK} if (!s.state.terminals[s.state.selectedRepo.id]?.open) s.toggleTerminal(); await new Promise(r => setTimeout(r, 700));`,
    teardown: `if (s.state.terminals[s.state.selectedRepo?.id]?.open) s.toggleTerminal();`
  },
  {
    // Push every resizable pane past its static maximum through the store
    // (the path a stored preference takes): the window clamp must hold the
    // main pane and the status bar inside the viewport.
    name: 'pane-extremes',
    setup: `
      ${REPO_PICK}
      if (!s.state.terminals[s.state.selectedRepo.id]?.open) s.toggleTerminal();
      s.setQueueWidth(480);
      s.setTrayWidth(420);
      s.setTerminalHeight(600);
      await new Promise(r => setTimeout(r, 500));
    `,
    teardown: `
      s.setQueueWidth(null);
      s.setTrayWidth(null);
      s.setTerminalHeight(null);
      if (s.state.terminals[s.state.selectedRepo?.id]?.open) s.toggleTerminal();
    `
  },
  {
    name: 'busy-overlay',
    setup: `${REPO_PICK} s.update({ busy: 'checkout' }); await new Promise(r => setTimeout(r, 400));`,
    teardown: `s.update({ busy: null });`
  },
  {
    name: 'init-banner',
    setup: `${REPO_PICK} s.update({ initError: 'Aspen could not reach the git backend during startup — a long synthetic message to exercise the banner row at both sizes.' });`,
    teardown: `s.update({ initError: null });`
  },
  {
    name: 'empty-state',
    setup: `
      ${REPO_PICK}
      // init() auto-selects the last repo after loading; wait for that to
      // settle before deselecting, or the measure races the re-selection.
      for (let i = 0; i < 40 && (s.inited !== true || s.state.selectedRepo === null); i++)
        await new Promise(r => setTimeout(r, 200));
      s.update({ selectedRepo: null });
      await new Promise(r => setTimeout(r, 500));
    `,
    teardown: REPO_PICK
  },
  {
    // Context menu right-clicked near the bottom-right corner (worst clamp case).
    name: 'ctx-corner',
    setup: `
      ${REPO_PICK}
      const rows = document.querySelectorAll('.queue-col .file-row, .queue-col .commit-row, .queue-col [role="row"]');
      const row = rows[0];
      if (!row) return 'no row';
      const r = row.getBoundingClientRect();
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: window.innerWidth - 40, clientY: window.innerHeight - 40 }));
      await new Promise(res => setTimeout(res, 350));
      return 'opened';
    `,
    teardown: `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); window.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); document.body.click();`
  },
  {
    name: 'ctx-history',
    setup: `
      ${REPO_PICK} s.setView('history'); await new Promise(r => setTimeout(r, 700));
      const rows = document.querySelectorAll('.queue-col [role="row"], .queue-col .commit-row, .queue-col li');
      const row = rows[2] ?? rows[0];
      if (!row) return 'no row';
      const r = row.getBoundingClientRect();
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: Math.min(r.left + 40, window.innerWidth - 360), clientY: Math.min(r.bottom, window.innerHeight - 60) }));
      await new Promise(res => setTimeout(res, 350));
      return 'opened';
    `,
    teardown: `document.body.click(); s.setView('review');`
  }
]

// ---------------------------------------------------------------- measure
const MEASURE = `(() => {
  const vw = window.innerWidth, vh = window.innerHeight;
  const issues = [];
  const round = v => Math.round(v);
  const label = el => {
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '';
    return el.tagName.toLowerCase() + (cls ? '.' + cls : '');
  };
  // 1. root overflow
  const de = document.documentElement;
  if (de.scrollWidth > vw + 1) issues.push('root-hscroll ' + de.scrollWidth + '>' + vw);
  if (de.scrollHeight > vh + 1) issues.push('root-vscroll ' + de.scrollHeight + '>' + vh);
  // 2. surfaces (the toast column grows upward by design; check its children)
  const surfaces = ['.titlebar', '.header', '.desk-switch', '.body', '.queue-col', '.main-pane', '.commit-tray', '.terminal-panel', '.status-bar', '.busy-overlay', '.app-banner'];
  const rects = {};
  const vScrollAncestor = (el) => {
    let node = el.parentElement;
    while (node !== null && node !== document.body) {
      const oy = getComputedStyle(node).overflowY;
      if (oy === 'auto' || oy === 'scroll') return true;
      node = node.parentElement;
    }
    return false;
  };
  for (const sel of surfaces) {
    const el = document.querySelector(sel);
    if (el === null) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 && r.height < 1) continue;
    rects[sel] = [r.left, r.top, r.width, r.height].map(round);
    // A surface sitting below the fold of a pane that scrolls vertically is
    // reachable by scrolling that pane; only horizontal escapes are hard
    // failures, and only for surfaces with no scrollable ancestor at all.
    const horiz = r.left < -1 || r.right > vw + 1;
    const vert = r.top < -1 || r.bottom > vh + 1;
    if (horiz || (vert && !vScrollAncestor(el)))
      issues.push('surface-outside ' + sel + ' ' + JSON.stringify([r.left, r.top, r.width, r.height].map(round)));
  }
  // The toast column is fixed bottom-right and scrolls itself when a burst
  // stacks past the cap: toasts below its fold are reachable by scrolling it,
  // only horizontal escapes are hard failures.
  const toastBox = document.querySelector('.toasts');
  const toastScrolls =
    toastBox !== null && toastBox.scrollHeight > toastBox.clientHeight + 2;
  for (const t of document.querySelectorAll('.toasts .toast')) {
    const r = t.getBoundingClientRect();
    const vert = r.top < -1 || r.bottom > vh + 1;
    if (r.right > vw + 1 || r.left < -1 || (vert && !toastScrolls))
      issues.push('toast-outside ' + JSON.stringify([r.left, r.top, r.width, r.height].map(round)));
  }
  const main = document.querySelector('.main-pane');
  if (main !== null) {
    const h = main.getBoundingClientRect().height;
    if (h > 0 && h < 120) issues.push('main-pane-sliver ' + round(h) + 'px');
    const w = main.getBoundingClientRect().width;
    if (w > 0 && w < 200) issues.push('main-pane-narrow ' + round(w) + 'px');
  }
  for (const sel of ['.queue-col', '.commit-tray', '.terminal-panel']) {
    const el = document.querySelector(sel);
    if (el === null || el.childElementCount === 0) continue;
    const h = el.getBoundingClientRect().height;
    if (h > 0 && h < 24) issues.push(sel + '-collapsed ' + round(h) + 'px');
  }
  // 3. controls escaping the viewport. A control scrolled out of a pane that
  //    scrolls vertically on its own is reachable by scrolling that pane; one
  //    escaping horizontally never is.
  const scrollableAncestor = (el) => {
    let node = el.parentElement;
    while (node !== null && node !== document.body) {
      const oy = getComputedStyle(node).overflowY;
      if (oy === 'auto' || oy === 'scroll') return true;
      node = node.parentElement;
    }
    return false;
  };
  const ctrls = [...document.querySelectorAll('button, input, select, textarea, [role="tab"], [role="separator"], [role="menuitem"]')];
  let esc = 0;
  const escList = [];
  for (const c of ctrls) {
    const r = c.getBoundingClientRect();
    if (r.width < 1 && r.height < 1) continue;
    const horiz = r.right > vw + 1 || r.left < -1;
    const vert = r.bottom > vh + 1 || r.top < -1;
    if (horiz || (vert && !scrollableAncestor(c))) {
      esc++;
      if (escList.length < 8) escList.push(label(c) + ' [' + round(r.left) + '..' + round(r.right) + ' x ' + round(r.top) + '..' + round(r.bottom) + '] "' + (c.textContent || c.getAttribute('aria-label') || '').trim().slice(0, 24) + '"');
    }
  }
  if (esc) issues.push(esc + ' controls outside viewport: ' + escList.join(' | '));
  // 4. horizontal scrollers (any) and clipped text without affordance
  const scrollX = [];
  const clipped = [];
  for (const el of document.querySelectorAll('.app *')) {
    const cs = getComputedStyle(el);
    const sw = el.scrollWidth, cw = el.clientWidth;
    if (cw < 2 || sw <= cw + 2) continue;
    if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') scrollX.push(label(el) + ' ' + sw + '>' + cw);
    else if (cs.overflowX === 'hidden' || cs.overflowX === 'clip') {
      if (cs.textOverflow === 'ellipsis') continue;
      const t = (el.innerText || el.value || '').trim();
      if (!t) continue;
      const affordance = el.hasAttribute('title') || el.hasAttribute('aria-label') || el.closest('[title]') !== null;
      if (!affordance && clipped.length < 24) clipped.push(label(el) + ' ' + sw + '>' + cw + ' "' + t.replace(/\\s+/g, ' ').slice(0, 32) + '"');
    }
  }
  if (scrollX.length) issues.push('hscrollers: ' + scrollX.slice(0, 10).join(' | '));
  if (clipped.length) issues.push('clipped-no-affordance: ' + clipped.join(' | '));
  // 5. context menu box
  const menu = document.querySelector('.context-menu');
  if (menu !== null) {
    const r = menu.getBoundingClientRect();
    if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1)
      issues.push('context-menu-outside ' + JSON.stringify([r.left, r.top, r.width, r.height].map(round)));
  }
  return { issues, rects };
})()`

// ---------------------------------------------------------------- run
// Evaluate with one reconnect: a vite restart kills the socket mid-call.
const evalResilient = async (expr, fallback) => {
  try {
    return await evaluate(expr)
  } catch (first) {
    if (/ws (closed|error)|timeout/.test(first.message)) {
      try {
        await connect()
        return await evaluate(expr)
      } catch {
        return fallback
      }
    }
    return fallback
  }
}

console.log('page: connected')
await send('Page.enable')
await send('Page.reload', { ignoreCache: true })
await sleep(2500)
console.log('store:', await evalResilient(FIND_STORE, 'store probe failed'))
// Wait for init() (which also auto-selects the last repo) to settle.
for (let i = 0; i < 60; i++) {
  const ready = await evalResilient(
    'window.__fitStore ? window.__fitStore.inited === true && window.__fitStore.state.repositories.length > 0 : false',
    false
  )
  if (ready) break
  await sleep(500)
}

const lines = []
for (const vp of VIEWPORTS) {
  await send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: 1, mobile: false })
  await sleep(400)
  for (const st of STATES) {
    const setup = await evalResilient(
      `(async () => { const s = window.__fitStore; ${st.setup} return 'ok'; })()`,
      'setup-error'
    )
    // Toasts from state churn are transient; drain them so the audit measures
    // the surfaces, not the notification backlog.
    await evalResilient(
      `(() => { const s = window.__fitStore; for (const t of s.state.toasts) s.dismissToast(t.id); return 'drained'; })()`,
      ''
    )
    await sleep(450)
    const m = await evalResilient(MEASURE, {
      issues: ['measure-error'],
      rects: {}
    })
    const name = `${st.name}--${vp.name}`
    if (m.issues.length) {
      lines.push(JSON.stringify({ state: name, viewport: vp.name, setup: String(setup).slice(0, 80), issues: m.issues }))
      console.log(`${vp.name}  ${st.name.padEnd(18)} ISSUES: ${m.issues.join(' ;; ')}`)
      await shot(name)
    } else {
      lines.push(JSON.stringify({ state: name, viewport: vp.name, setup: String(setup).slice(0, 80), issues: [] }))
      console.log(`${vp.name}  ${st.name.padEnd(18)} fit`)
    }
    await evalResilient(
      `(async () => { const s = window.__fitStore; ${st.teardown} return 'ok'; })()`,
      ''
    )
    await sleep(250)
  }
}
await send('Emulation.clearDeviceMetricsOverride')
writeFileSync(`${OUT}/layout-report.jsonl`, lines.join('\n') + '\n')
const flagged = lines.filter(l => JSON.parse(l).issues.length).length
console.log(`SUMMARY ${tag}: ${lines.length} state-viewport checks, ${flagged} with issues`)
ws.close()
process.exit(0)