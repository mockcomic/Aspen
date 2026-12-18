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

## Dialog / popup fit harness

```
ASPEN_CDP_PORT=9334 node scripts/launch.mjs dev   # app opens its own debug port
node harness/dialog-fit.mjs 9334 <tag>
```

Opens every dialog in the app (55 surfaces: preferences sections, clone,
repo manager, new/publish repository, branch/tag/stash/merge/rebase, compare,
worktrees, GitHub panels, first-run, confirm, attention, auth/cert/hook
prompts…) through the live store over CDP, at the window's minimum content size
(960×560) and the default (1280×840), and measures each one: dialog outside the
viewport, horizontal scroll in head/body/foot, controls escaping the dialog's
edges, footer buttons outside the dialog, and deep clipped/overflowing content.
Writes `.qa-work/dialog-fit/<tag>/report.jsonl` plus a PNG per failing dialog.
Used for the modal-fit pass: baseline 12 issue clusters → after the fixes
(`input[type=checkbox/radio] { width: auto }`, the 2×2 `.signin-browser` grid,
`.row`/`.dialog-foot`/`.remote-filter-row` wrapping, the InfoTip bubble clamp,
the `.popover` max-height cap) only the repo-manager's by-design ellipsized
name/path cells remain (they carry full-path `title` tooltips).

Companion scratch probes (gitignored `.qa-work/`): `diag-wide.mjs` dumps every
element wider than its box, `diag-popovers.mjs` measures the floating header
menus, `diag-toast.mjs` a two-action toast, `diag-evidence.mjs` the after-fix
screenshots.

## Layout audit harness (non-dialog surfaces)

```
ASPEN_CDP_PORT=9334 node scripts/launch.mjs dev
node harness/layout-audit.mjs 9334 <tag>
```

Drives the main app — titlebar, header, desk tabs, queue column, main pane,
commit tray, terminal dock, status bar, toasts, busy overlay, init banner,
empty state, corner-clamped context menus — through 13 app states at
960×560 (minimum), 1000×700 (narrow row mode) and 1280×840 (default), and
measures per state: root/viewport overflow, named surface rects vs the
viewport and usable-size floors (main-pane slivers, collapsed panes), controls
escaping the viewport (scroll-aware: a control below the fold of a pane that
scrolls vertically is reachable), horizontal scrollers, clipped text without
an ellipsis/tooltip affordance, and context-menu boxes. Writes
`.qa-work/dialog-fit/<tag>/layout-report.jsonl` plus a PNG per flagged state.
Used for the whole-project UI audit: the pane resize clamps (store +
ResizeHandle), the ≤980px stacked-mode caps, the `:empty` queue column, the
empty-state self-scroll, the header route-readout clip, the split-diff 12px
table overflow, tray button wrapping, the commit-row hover-action overlay, the
emoji popover re-anchor, the toast-stack cap, status/terminal bar ellipses and
title tooltips on truncated names.

## Sandbox-only runners

- `run-tests.mjs` + `sandbox-patches.mjs` — run vitest inside the DSH session
  sandbox, where vite's config loader and vitest's forks pool spawn processes
  with piped stdio and the file sandbox denies them. The shims trip vite's own
  `EISDIR` escape hatch and move vitest to worker threads. Outside the sandbox,
  plain `npm test` needs none of this.
