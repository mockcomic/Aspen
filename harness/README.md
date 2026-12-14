# Context-menu placement harness

Verification tooling for the right-click menu clipping fix
(`src/renderer/src/components/ContextMenu.tsx` + `src/renderer/src/menu-placement.ts`).
The old menu clamped itself with a row-count estimate (`items * 30 + 12`) and
a 240px width; separators, headings, wrapped labels and the menu's real width
all pushed the box past the window edge, so menus right-clicked near a border
lost their last rows. The fix measures the rendered box and pins it with the
pure functions in `menu-placement.ts`.

## Computed verification (runs anywhere)

```
node harness/verify-placement.mjs
```

Simulates the old clamp and the new one against the real CSS metrics of every
menu shape in the app (the Review file menu, the commit menus, the deep Ignore
submenu) at window-edge anchors, then checks an anchor grid for invariant
violations. The new side calls the shipped `clampToViewport` / `placeSubmenu`.

## Browser harness (before / after pixels)

```
node harness/build.mjs
```

Builds two variants into `harness/out-old/` and `harness/out-new/` (gitignored):

- **old** — `ContextMenu.tsx` and `styles.css` exactly as they were at the fix's
  parent commit, frozen in `harness/old/` so the comparison stays honest after
  the tree moves on.
- **new** — the working tree's component and stylesheet.

Open either build in a browser (it must be able to spawn the browser's helper
processes — the DSH session sandbox denies them, so open the files from a
regular terminal or file manager):

- `out-new/index.html?case=bottom` — file menu right-clicked near the window
  bottom; the old build loses ~19px of its last row, the new build fits.
- `?case=right-submenu` — the Ignore panel in the band where the old 240px
  flip check kept a real 320px panel unflipped, running 37px off the right edge.
- `?case=wrapping` — long unbroken path tokens wrap inside the menu instead of
  spilling past its max-width.

Each page writes its placed boxes (rects, overflows, horizontal scroll) into
`<pre id="report">` and `document.title`.

## Installed-build check

`verify-installed-asar.mjs` reads the installed
`%LOCALAPPDATA%\Programs\gitdesk\resources\app.asar` and confirms the packaged
renderer carries the fix (measured-clamp component + overflow-wrap rule) and
the expected version. Note: launching the installed app from a DSH session
shell needs `ELECTRON_RUN_AS_NODE` removed from the environment first — the
harness host is an Electron app and its shell inherits the variable, which
makes Aspen.exe run as plain Node and quit (see scripts/launch.mjs, same
guard).

`cdp-probe.mjs <port> @file.js` evaluates a JS expression against the running
app's renderer over CDP and `cdp-shot.mjs <port> out.png` captures its
viewport — launch the app with `--remote-debugging-port=<port>` for these.
They caught the covered-menu bug: elementFromPoint probes at the menu's
overlap with the terminal panel and the main pane, where the hits used to
return `span.`/`div.diff-view` and now return `menu`/`submenu`.

## Sandbox-only runners

- `run-tests.mjs` + `sandbox-patches.mjs` — run vitest inside the DSH session
  sandbox, where vite's config loader and vitest's forks pool spawn processes
  with piped stdio and the file sandbox denies them. The shims trip vite's own
  `EISDIR` escape hatch and move vitest to worker threads. Outside the sandbox,
  plain `npm test` needs none of this.
