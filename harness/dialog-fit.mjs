// Dialog/popup fit harness — measures whether every button/input inside each
// modal fits its dialog and the window, at the app's minimum window size and
// its default size.
//
// Usage: node harness/dialog-fit.mjs [port] [tag]
//   port  CDP port of the running app (default 9334; launch with
//         --remote-debugging-port=9334). tag labels the screenshot dir
//         (default "before" / pass "after" for the re-measure).
//
// Screenshots of failing dialogs land in .qa-work/dialog-fit/<tag>/.
// A JSONL report of every dialog x viewport is printed to stdout.
import { mkdirSync, writeFileSync } from 'node:fs'

const port = process.argv[2] ?? '9334'
const tag = process.argv[3] ?? 'before'
const OUT = `.qa-work/dialog-fit/${tag}`
mkdirSync(OUT, { recursive: true })

const sleep = ms => new Promise(r => setTimeout(r, ms))
const CDP = `http://127.0.0.1:${port}`

// ---------------------------------------------------------------- CDP client
let targets = []
for (let i = 0; i < 120; i++) {
  try {
    targets = await (await fetch(`${CDP}/json/list`)).json()
    if (targets.some(p => p.type === 'page' && p.webSocketDebuggerUrl)) break
  } catch {
    /* app not up yet */
  }
  await sleep(500)
}
const page = targets.find(
  p => p.type === 'page' && p.webSocketDebuggerUrl && /index\.html|aspen|localhost/i.test(`${p.url ?? ''} ${p.title ?? ''}`)
)
if (!page) {
  console.log('NO PAGE TARGET:', JSON.stringify(targets.map(t => ({ type: t.type, url: t.url, title: t.title }))))
  process.exit(2)
}

const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((res, rej) => {
  ws.onopen = res
  ws.onerror = e => rej(new Error('ws: ' + (e.message ?? e.type)))
})
let seq = 0
const pending = new Map()
ws.onmessage = ev => {
  const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString())
  if (msg.id && pending.has(msg.id)) {
    const { res, rej } = pending.get(msg.id)
    pending.delete(msg.id)
    msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result)
  }
}
const send = (method, params = {}) =>
  new Promise((res, rej) => {
    const id = ++seq
    pending.set(id, { res, rej })
    ws.send(JSON.stringify({ id, method, params }))
  })
const evaluate = async expression => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) {
    throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
  }
  return r.result.value
}
const shot = async name => {
  const r = await send('Page.captureScreenshot', { format: 'png' })
  const file = `${OUT}/${name}.png`
  writeFileSync(file, Buffer.from(r.data, 'base64'))
  return file
}

// ------------------------------------------------------- store discovery
// Dev mode serves the renderer as ES modules: importing the store module by
// URL returns the very module instance the app uses, so the singleton is the
// app's own store. Fiber walk is the fallback (e.g. prod builds).
const FIND_STORE = `(async () => {
  const isStore = o => !!o && typeof o === 'object' &&
    typeof o.update === 'function' && typeof o.setCloneOpen === 'function' &&
    typeof o.selectRepo === 'function' && typeof o.setRepoDialog === 'function';
  // Prefer the app's live instance (window.__aspenStore dev hook): after an
  // HMR invalidation a bare URL import can resolve to a fresh, un-initialised
  // store while React renders the versioned one.
  if (window.__aspenStore !== undefined && isStore(window.__aspenStore)) {
    window.__fitStore = window.__aspenStore;
    return 'store via __aspenStore';
  }
  for (const url of ['/src/store.ts', '/src/renderer/src/store.ts']) {
    try {
      const mod = await import(url);
      if (isStore(mod.store)) { window.__fitStore = mod.store; return 'store via ' + url; }
    } catch (e) { /* module not served here; try next */ }
  }
  const rootEl = document.getElementById('root');
  if (!rootEl) return 'no #root';
  const ck = Object.keys(rootEl).find(k => k.startsWith('__reactContainer$'));
  const fk = Object.keys(rootEl).find(k => k.startsWith('__reactFiber$'));
  let node = (ck ? rootEl[ck] : null) ?? (fk ? rootEl[fk] : null);
  if (!node) return 'no fiber key';
  while (node.return) node = node.return;
  const seen = new Set();
  const queue = [node];
  let checked = 0;
  while (queue.length && checked < 20000) {
    const f = queue.shift();
    if (!f || seen.has(f)) continue;
    seen.add(f); checked++;
    const cands = [];
    if (f.memoizedProps) { cands.push(f.memoizedProps.value, f.memoizedProps.store); }
    let hook = f.memoizedState; let hc = 0;
    while (hook && hc < 100) { cands.push(hook.memoizedState); hook = hook.next; hc++; }
    if (f.stateNode) cands.push(f.stateNode);
    let dep = f.dependencies;
    while (dep) {
      let c = dep.firstContext; let cc = 0;
      while (c && cc < 20) { cands.push(c.memoizedValue, c.context?._currentValue); c = c.next; cc++; }
      dep = dep.parent;
    }
    for (const c of cands) if (isStore(c)) { window.__fitStore = c; return 'store via fiber walk (' + checked + ')'; }
    if (f.child) queue.push(f.child);
    if (f.sibling) queue.push(f.sibling);
  }
  return 'store not found (checked ' + checked + ' fibers)';
})()`

// ------------------------------------------------------- measurement
const MEASURE = `(() => {
  const overlays = [...document.querySelectorAll('.dialog-overlay')];
  if (overlays.length === 0) return { opened: false };
  const ov = overlays[overlays.length - 1];
  const dlg = ov.querySelector('.dialog');
  if (!dlg) return { opened: false };
  const dr = dlg.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight;
  const issues = [];
  const T = 1.5;
  if (dr.left < -T || dr.top < -T || dr.right > vw + T || dr.bottom > vh + T)
    issues.push('dialog-outside-viewport [' + dr.left.toFixed(0) + ',' + dr.top.toFixed(0) + ' ' + dr.width.toFixed(0) + 'x' + dr.height.toFixed(0) + ' vs ' + vw + 'x' + vh + ']');
  const parts = {
    head: dlg.querySelector('.dialog-head'),
    body: dlg.querySelector('.dialog-body'),
    foot: dlg.querySelector('.dialog-foot')
  };
  for (const [name, el] of Object.entries(parts)) {
    if (!el) continue;
    if (el.scrollWidth > el.clientWidth + 1)
      issues.push(name + '-hscroll [' + el.scrollWidth + '>' + el.clientWidth + ']');
  }
  const label = el => {
    const t = (el.innerText || el.placeholder || el.getAttribute('aria-label') || el.title || el.className || el.tagName).toString().trim().replace(/\\s+/g, ' ');
    return t.slice(0, 42);
  };
  const ctrls = dlg.querySelectorAll('button, input, select, textarea, summary, .chip-toggle');
  const bad = [];
  for (const c of ctrls) {
    const r = c.getBoundingClientRect();
    if (r.width < 1 && r.height < 1) continue;
    if (r.right > dr.right + T || r.left < dr.left - T)
      bad.push(label(c) + ' [' + r.left.toFixed(0) + '..' + r.right.toFixed(0) + ' vs dlg ' + dr.left.toFixed(0) + '..' + dr.right.toFixed(0) + ']');
  }
  if (bad.length) issues.push('controls-outside-dialog (' + bad.length + '): ' + bad.slice(0, 5).join(' | ') + (bad.length > 5 ? ' | +' + (bad.length - 5) + ' more' : ''));
  // Footer must sit inside the dialog box (not pushed out by width).
  const foot = parts.foot;
  if (foot) {
    const fr = foot.getBoundingClientRect();
    if (fr.bottom > dr.bottom + T || fr.right > dr.right + T)
      issues.push('foot-outside-dialog [' + fr.left.toFixed(0) + ',' + fr.top.toFixed(0) + ' ' + fr.width.toFixed(0) + 'x' + fr.height.toFixed(0) + ']');
  }
  // Deep horizontal overflow: any descendant whose content is wider than its
  // own box AND is itself a scroll container or would clip (overflow hidden).
  const deep = [];
  for (const el of dlg.querySelectorAll('*')) {
    if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0) {
      const cs = getComputedStyle(el);
      const clips = cs.overflowX === 'hidden' || cs.overflowX === 'clip';
      const scrolls = cs.overflowX === 'auto' || cs.overflowX === 'scroll';
      if (clips) deep.push('CLIP ' + label(el) + ' [' + el.scrollWidth + '>' + el.clientWidth + ']');
      else if (scrolls && !el.classList.contains('dialog-body') && el.closest('.dialog-body') !== null && el !== parts.body)
        deep.push('HSCROLL ' + label(el) + ' [' + el.scrollWidth + '>' + el.clientWidth + ']');
    }
  }
  if (deep.length) issues.push('deep-overflow (' + deep.length + '): ' + deep.slice(0, 5).join(' | ') + (deep.length > 5 ? ' | +' + (deep.length - 5) + ' more' : ''));
  return { opened: true, issues, dialog: { w: Math.round(dr.width), h: Math.round(dr.height), top: Math.round(dr.top) }, viewport: [vw, vh] };
})()`

// ------------------------------------------------------- dialog registry
// open/close run in the page with `s` = store. sha1/sha2 = first two commit shas.
const D = (name, open, close, opts = {}) => ({ name, open, close, ...opts })
const U = (patch) => `s.update(${patch})`

const dialogs = [
  // --- the user-reported surface: Preferences → Accounts ---
  D('settings-accounts', `
    s.update({ showSettings: true });
    await new Promise(r => setTimeout(r, 350));
    const nav = [...document.querySelectorAll('.settings-nav button')];
    const acc = nav.find(b => /accounts/i.test(b.textContent || ''));
    if (acc) acc.click();
    await new Promise(r => setTimeout(r, 250));
  `, U(`{ showSettings: false }`), { wait: 400, shot: true }),
  // every other preferences section (nav labels: General, AI agent, Appearance, Behavior, Advanced)
  ...['General', 'AI agent', 'Appearance', 'Behavior', 'Advanced'].map(label =>
    D(`settings-${label.toLowerCase().replace(/\s+/g, '-')}`, `
      s.update({ showSettings: true });
      await new Promise(r => setTimeout(r, 350));
      const nav = [...document.querySelectorAll('.settings-nav button')];
      const btn = nav.find(b => /${label}/i.test(b.querySelector('.nav-label')?.textContent ?? ''));
      if (btn) btn.click();
      await new Promise(r => setTimeout(r, 250));
    `, U(`{ showSettings: false }`), { wait: 400, shot: true })
  ),
  // sign-in setup sub-view (GitLab has no id in the dev profile → in-place setup form, no network)
  D('settings-signin-setup', `
    s.update({ showSettings: true });
    await new Promise(r => setTimeout(r, 350));
    const nav = [...document.querySelectorAll('.settings-nav button')];
    const acc = nav.find(b => /accounts/i.test(b.textContent || ''));
    if (acc) acc.click();
    await new Promise(r => setTimeout(r, 250));
    const btn = [...document.querySelectorAll('.signin-browser button')].find(b => /gitlab/i.test(b.textContent || ''));
    if (btn) btn.click();
    await new Promise(r => setTimeout(r, 250));
  `, `s.update({ showSettings: false })`, { wait: 400, shot: true }),
  // device-code progress sub-view (injected challenge; no network)
  D('settings-signin-progress', `
    s.update({ showSettings: true });
    await new Promise(r => setTimeout(r, 350));
    const nav = [...document.querySelectorAll('.settings-nav button')];
    const acc = nav.find(b => /accounts/i.test(b.textContent || ''));
    if (acc) acc.click();
    await new Promise(r => setTimeout(r, 250));
    s.update({ signIn: { kind: 'github-device', requestId: 'fit-probe', userCode: 'ABCD-EFGH', verificationUrl: 'https://github.com/login/device', expiresAt: Date.now() + 600000, intervalMs: 5000 } });
    await new Promise(r => setTimeout(r, 250));
  `, `s.update({ showSettings: false, signIn: null })`, { wait: 400, shot: true }),

  // --- simple flag dialogs ---
  D('clone', `s.setCloneOpen(true)`, `s.setCloneOpen(false)`, { shot: true }),
  D('repo-manager', `s.setRepoManagerOpen(true)`, `s.setRepoManagerOpen(false)`, { shot: true }),
  D('new-repository', `s.setRepoDialog('new')`, `s.setRepoDialog(null)`, { shot: true }),
  D('publish-repository', `s.setRepoDialog('publish')`, `s.setRepoDialog(null)`, { shot: true }),
  D('shortcuts', U(`{ shortcutsOpen: true }`), U(`{ shortcutsOpen: false }`), { shot: true }),
  D('repo-settings', U(`{ repoSettingsOpen: true }`), U(`{ repoSettingsOpen: false }`), { shot: true, wait: 500 }),
  D('submodules', U(`{ submodulesOpen: true }`), U(`{ submodulesOpen: false }`), { shot: true }),
  D('co-authors', U(`{ coAuthorsOpen: true }`), U(`{ coAuthorsOpen: false }`), { shot: true }),
  D('open-with', U(`{ openWithOpen: true }`), U(`{ openWithOpen: false }`), { shot: true }),
  D('about', U(`{ showAbout: true }`), U(`{ showAbout: false }`), { shot: true }),
  D('new-branch', U(`{ showNewBranch: true }`), U(`{ showNewBranch: false }`), { shot: true, wait: 600 }),
  D('merge-branch', U(`{ mergeBranchOpen: true }`), U(`{ mergeBranchOpen: false }`), { shot: true, wait: 700 }),
  D('stash', U(`{ showStash: true }`), U(`{ showStash: false }`), { shot: true }),
  D('rename-branch', `s.update({ renameBranchTarget: 'main' })`, U(`{ renameBranchTarget: null }`), { shot: true }),
  D('squash-merge', U(`{ squashMergeOpen: true }`), U(`{ squashMergeOpen: false }`), { shot: true, wait: 500 }),
  D('rebase', U(`{ rebaseOpen: true }`), U(`{ rebaseOpen: false }`), { shot: true, wait: 500 }),
  D('delete-tag', U(`{ deleteTagOpen: true }`), U(`{ deleteTagOpen: false }`), { shot: true }),
  D('worktrees', U(`{ worktreesOpen: true }`), U(`{ worktreesOpen: false }`), { shot: true, wait: 700 }),
  D('compare', U(`{ compareOpen: true }`), U(`{ compareOpen: false }`), { shot: true, wait: 700 }),
  D('acknowledgements', U(`{ ackOpen: true }`), U(`{ ackOpen: false }`), { shot: true }),
  D('thank-you', U(`{ thankYouOpen: true }`), U(`{ thankYouOpen: false }`), { shot: true }),
  D('terms', U(`{ firstRun: 'terms' }`), U(`{ firstRun: null }`), { shot: true }),

  // --- GitHub data dialogs (fetch on open; no account → empty/error states) ---
  D('pull-requests', U(`{ pullRequestsOpen: true }`), U(`{ pullRequestsOpen: false }`), { shot: true, wait: 900 }),
  D('issues', U(`{ issuesOpen: true }`), U(`{ issuesOpen: false }`), { shot: true, wait: 900 }),
  D('secret-alerts', U(`{ secretAlertsOpen: true }`), U(`{ secretAlertsOpen: false }`), { shot: true, wait: 900 }),
  D('rulesets', U(`{ rulesetsOpen: true }`), U(`{ rulesetsOpen: false }`), { shot: true, wait: 900 }),
  D('checks', U(`{ checksOpen: true }`), U(`{ checksOpen: false }`), { shot: true, wait: 900 }),
  D('issue-detail', `s.update({ issueDetail: { number: 123, title: 'A fairly long issue title for layout checking — does the header row wrap nicely?', body: 'Body text with a long unbroken token: https://github.com/mockcomic/Aspen/blob/main/some/deeply/nested/path/file.ts', author: 'mockcomic', state: 'open', htmlUrl: 'https://github.com/mockcomic/Aspen/issues/123', createdAt: '2026-12-01T12:00:00Z', isPullRequest: false, comments: [{ author: 'mockcomic', body: 'A comment.', createdAt: '2026-12-02T12:00:00Z' }] } })`, U(`{ issueDetail: null }`), { shot: true }),
  D('secret-scan-push', `s.update({ secretScanPush: [{ id: 's1', description: 'GitHub Personal Access Token', bypassURL: 'https://github.com/mockcomic/Aspen/security/secrets/bypass', requiresApproval: true, locations: [{ commitSha: 'abc1234', path: 'src/secrets.ts', lineNumber: 12 }] }] })`, U(`{ secretScanPush: null }`), { shot: true }),

  // --- operation dialogs needing a commit sha ---
  D('create-tag', `s.update({ createTagSha: sha1 })`, U(`{ createTagSha: null }`), { shot: true }),
  D('reset-to-commit', `s.update({ resetToCommitSha: sha1 })`, U(`{ resetToCommitSha: null }`), { shot: true }),
  D('checkout-commit', `s.update({ checkoutCommitSha: sha1 })`, U(`{ checkoutCommitSha: null }`), { shot: true }),
  D('squash-commits', `s.update({ squashCommitsOpen: true, squashShas: [sha1, sha2] })`, `s.update({ squashCommitsOpen: false, squashShas: [] })`, { shot: true }),
  D('reorder-commits', `s.update({ reorderCommitsOpen: true, reorderShas: [sha1, sha2] })`, `s.update({ reorderCommitsOpen: false, reorderShas: [] })`, { shot: true }),

  // --- confirm / attention / ai ---
  D('confirm', `s.update({ confirm: { title: 'Discard everything?', message: 'This removes all local changes in the working tree and cannot be undone — are you sure you want to continue with this destructive operation?', confirmLabel: 'Discard changes', altLabel: 'Keep them', tone: 'danger', onConfirm: () => {}, onAlt: () => {} } })`, U(`{ confirm: null }`), { shot: true }),
  D('attention', `s.update({ attention: { kind: 'notice', id: 'push-rejected', title: 'Push rejected — the remote moved ahead', message: 'Someone else pushed commits while you were working. Pull their changes first, or the push will be rejected again.', dismissLabel: 'Dismiss', actions: [{ label: 'Pull & Push', primary: true, onClick: () => {} }, { label: 'Cancel', onClick: () => {} }] } })`, U(`{ attention: null }`), { shot: true }),
  D('ai-merge', `s.update({ aiMerge: { path: 'src/renderer/src/components/Dialogs.tsx', busy: false, error: null, questions: [{ id: 'q1', prompt: 'Keep both hunks or take the incoming change?', options: ['Keep both', 'Take incoming', 'Take mine'] }, { id: 'q2', prompt: 'Anything else about this conflict?' }] } })`, U(`{ aiMerge: null }`), { shot: true }),

  // --- git error dialogs ---
  D('git-missing', U(`{ gitMissing: true }`), U(`{ gitMissing: false }`), { shot: true }),
  D('lfs-missing', U(`{ lfsMissing: true }`), U(`{ lfsMissing: false }`), { shot: true }),
  D('copilot-app-not-found', U(`{ copilotAppNotFound: true }`), U(`{ copilotAppNotFound: true && false }`), { shot: true }),
  D('generic-auth', `s.update({ authPrompt: { repoPath: 'C:\\\\Users\\\\mockcomic\\\\Documents\\\\GitHub\\\\BetterGitHub', message: 'Git needs to authenticate with the remote. The stored credential was rejected.' } })`, U(`{ authPrompt: null }`), { shot: true }),
  D('cert-trust', `s.update({ certPrompt: { repoPath: 'C:\\\\Users\\\\mockcomic\\\\Documents\\\\GitHub\\\\BetterGitHub', message: 'The remote certificate could not be verified. Do you trust this host?' } })`, U(`{ certPrompt: null }`), { shot: true }),
  D('reflog', U(`{ reflogOpen: true }`), U(`{ reflogOpen: false }`), { shot: true, wait: 700 }),
  D('checkout-strategy', `s.update({ checkoutStrategy: { name: 'feature/some-really-long-branch-name', fromRemote: 'origin/feature/some-really-long-branch-name', refused: true, fileCount: 14 } })`, U(`{ checkoutStrategy: null }`), { shot: true }),
  D('stash-apply-blocked', `s.update({ stashApplyBlocked: { repoPath: 'C:\\\\Users\\\\mockcomic\\\\Documents\\\\GitHub\\\\BetterGitHub', verb: 'apply', index: 0, label: 'WIP on main: abc1234 some commit summary', failure: { kind: 'local-changes', paths: ['src/renderer/src/styles.css', 'src/renderer/src/components/Dialogs.tsx'], message: 'Your local changes would be overwritten.' } } })`, U(`{ stashApplyBlocked: null }`), { shot: true }),
  D('hook-failed', `s.update({ hookFailed: 'pre-commit hook failed (exit code 1) — type-check found 3 errors in src/main/settings.ts' })`, U(`{ hookFailed: null }`), { shot: true }),
  D('fork', `s.update({ showFork: true, forkPreflight: { parentFullName: 'mockcomic/Aspen', parentWebUrl: 'https://github.com/mockcomic/Aspen', accounts: [] } })`, U(`{ showFork: false, forkPreflight: null }`), { shot: true })
]

// fix the copilot close (typo guard)
dialogs.find(d => d.name === 'copilot-app-not-found').close = U(`{ copilotAppNotFound: false }`)

// ------------------------------------------------------- run
console.log('page:', page.url)
// Start from a fresh renderer so HMR-stale styles can never flatter a fix.
await send('Page.enable')
await send('Page.reload', { ignoreCache: true })
await sleep(2500)
console.log('store:', await evaluate(FIND_STORE))
if (!(await evaluate('!!window.__fitStore'))) {
  console.log('FATAL: store not found')
  process.exit(1)
}

// Select a repo with history so commit-backed dialogs have data. Wait for
// init() to finish and the repo scan to fill the list first — a bare repos
// count can read 0 mid-init and the app may also auto-select one late.
for (let i = 0; i < 60; i++) {
  const ready = await evaluate(
    'window.__fitStore.inited === true && window.__fitStore.state.repositories.length > 0'
  )
  if (ready) break
  await sleep(500)
}
const repoInfo = await evaluate(`(async () => {
  const s = window.__fitStore;
  if (s.state.selectedRepo === null && s.state.repositories.length > 0) {
    const pick = s.state.repositories.find(r => /BetterGitHub/i.test(r.path ?? r.name ?? '')) ?? s.state.repositories[0];
    await s.selectRepo(pick);
  }
  return { selected: s.state.selectedRepo?.name ?? null, repos: s.state.repositories.length };
})()`)
for (let i = 0; i < 30; i++) {
  const sel = await evaluate('window.__fitStore.state.selectedRepo !== null')
  if (sel) break
  await sleep(500)
}
console.log('repo:', JSON.stringify(await evaluate(
  '({ selected: window.__fitStore.state.selectedRepo?.name ?? null, repos: window.__fitStore.state.repositories.length })'
)))
// Wait for commits to load.
for (let i = 0; i < 20; i++) {
  const n = await evaluate('window.__fitStore.state.commits.length')
  if (n > 1) break
  await sleep(400)
}
const SHAS = await evaluate(`(() => {
  const c = window.__fitStore.state.commits;
  return { sha1: c[0]?.sha ?? 'deadbeef', sha2: c[1]?.sha ?? c[0]?.sha ?? 'deadbeef' };
})()`)
console.log('commits:', JSON.stringify(SHAS))

// Dismiss any dialog already open at startup (e.g. first-run terms).
await evaluate(`(async () => {
  const s = window.__fitStore;
  s.update({ firstRun: null, confirm: null, attention: null });
})()`)
await sleep(300)

const viewports = [
  { w: 960, h: 560, label: 'min-960x560' },
  { w: 1280, h: 840, label: 'default-1280x840' }
]

const report = []
for (const vp of viewports) {
  await send('Emulation.setDeviceMetricsOverride', {
    width: vp.w, height: vp.h, deviceScaleFactor: 1, mobile: false
  })
  await sleep(300)
  for (const d of dialogs) {
    let opened = false
    let measure = null
    try {
      await evaluate(`(async () => { const s = window.__fitStore; ${d.open.replace('sha1', JSON.stringify(SHAS.sha1)).replace('sha2', JSON.stringify(SHAS.sha2))} })()`)
      await sleep(d.wait ?? 450)
      measure = await evaluate(MEASURE)
      opened = measure?.opened === true
      if (opened && d.shot && measure.issues.length > 0) {
        await shot(`${d.name}--${vp.label}`)
      }
      // clean screenshot of a passing dialog too (first viewport only, for evidence)
    } catch (err) {
      measure = { opened: false, error: String(err.message ?? err).slice(0, 200) }
    }
    const row = { dialog: d.name, viewport: vp.label, opened, issues: measure?.issues ?? [], error: measure?.error ?? null }
    report.push(row)
    console.log(`${vp.label}  ${d.name.padEnd(24)} ${opened ? (row.issues.length ? 'ISSUES: ' + row.issues.join(' ;; ') : 'fit') : row.error ? 'OPEN-ERROR: ' + row.error : 'not-opened'}`)
    try {
      await evaluate(`(async () => { const s = window.__fitStore; ${d.close} })()`)
      await sleep(120)
    } catch (err) {
      console.log(`  close failed for ${d.name}: ${err.message}`)
    }
  }
}
await send('Emulation.clearDeviceMetricsOverride')

writeFileSync(`${OUT}/report.jsonl`, report.map(r => JSON.stringify(r)).join('\n') + '\n')
const failing = report.filter(r => r.opened && r.issues.length > 0)
const notOpened = report.filter(r => !r.opened && !r.error)
console.log(`\nSUMMARY ${tag}: ${report.length} measurements, ${failing.length} with issues, ${notOpened.length} not opened`)
for (const r of notOpened) console.log('  not opened:', r.dialog, r.viewport)
ws.close()
process.exit(0)