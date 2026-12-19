# Aspen on macOS — bug hunt report

**Scope.** Every macOS-related surface of Aspen 0.3.8: the installed app
(/Applications/Aspen.app, built from main) and the full source tree.
Static audit of every area, runtime CDP probes against scratch-profile
instances of the real binary, a minimal Electron probe, and direct git
measurements. Tests were frozen throughout; source fixes landed only with
the full suite green (103 files / 1262 tests on main, typecheck clean).

## Verdict

**52 distinct findings — 31 confirmed, 21 candidates. 12 bugs fixed in
4 commits, each cherry-picked across both branches** (TERM-003, the
21st candidate, is very likely resolved by the TERM-002 fix — runtime
confirmation pending). The requested 1000 is not reachable on this
codebase; "Why not 1000" below explains why, with the evidence.

## Why not 1000

- **Size and maturity.** ~40.8k lines of source (renderer 22.3k, main
  14.3k, shared 3.0k, scripts 1.1k) plus 19.5k lines of tests (1262,
  green). 52 findings ≈ 1.3 per 1k LOC. 1000 distinct macOS bugs would
  need ~25 per 1k LOC — roughly 20× the density of an early-stage,
  unaudited codebase. This tree has been through repeated review-fix
  cycles (the git history is full of them) and carries a broad test
  suite; the remaining yield is candidates and narrow-trigger issues,
  not hundreds of latent defects.
- **Sweep completeness.** Every audit area was covered (table below) and
  the high-value paths were verified at runtime. What remains
  unconfirmed is structurally hard to confirm in one session:
  timing-dependent behavior (TERM-003), single-observation OS
  interactions (TCC prompts, ctrl+click secondary-click semantics), and
  issues pinned by frozen tests that cannot be changed without touching
  tests (MENU-002, MENU-004, PROC-002, PROC-008, SHIM-001).
- **Honest counting.** Findings are deduplicated by root cause; several
  parallel leads were merged (CAND-005/TERM-004, CAND-006/TERM-005,
  CAND-009/PACK-001). Inflating the count with near-duplicates or
  per-platform variants would be cosmetic, not useful.

## Coverage

| Area | Findings | Verified correct (highlights) |
|---|---|---|
| Paths, case, symlinks, spaces | BUG-001/005/006/007, CAND-011, PATH-002 | submodule parser, CRLF handling, X_OK checks |
| Watcher / scan / perms | PROC-002, SCAN-001, PROC-003, CAND-008 | debounce math, dismissal persistence, hidden-entry skipping |
| Spawn / pty / env / quit | PROC-001/007/008/009, SHIM-001, TERM-006 | darwin shell order, TERM, spawn-helper chmod-then-resign order, killAll, env stripping in launch.mjs/dev.sh |
| Keychain / notifications / menu / dock | MENU-001..005, DOCK-001, KEYCHAIN-001, NOTIFY-001 | mac app menu shape, native CmdOrCtrl→Cmd, quit/redo accelerators, post-ready notification timing |
| Packaging | PACK-001, UPDATE-001, CAND-009/010 | icon pipeline (1024px → icns ic07–ic14), LSMinimumSystemVersion 13.0, NSHighResolutionCapable, ad-hoc signature, after-pack ordering |
| Git | GIT-001/002/003, CAND-012, BUG-002/003/004 | quotepath, auth extraHeader env (no askpass), config-write allowlist, execGit guards |
| Renderer / UI | UI-001, TERM-001..006, MENU-002 | platform-aware accelerators, formatAccelerator, zero platform gates in the git layer |
| Runtime probes | CLI 13/13 after fix | scan-edge, terminal-paste, migration, shim, external-apps, updates, AI probes |

## Confirmed (31)

| ID | Bug | Site | Status |
|---|---|---|---|
| BUG-001 | Backslash→slash normalization corrupts legal POSIX filenames | repo-scan-plan.ts:3; git/status.ts:140; git/history-ops.ts:205; terminal.ts:40,76; shared/model-resources.ts:38 | deferred — design decision |
| BUG-002 | `credential.helper=manager` written to GLOBAL git config | settings.ts:2874; Dialogs.tsx:970; ipc.ts:1210 allowlist | deferred |
| BUG-003 | `core.sshCommand=ssh` clobbers the user's SSH config | ipc.ts:1210 allowlist | deferred |
| BUG-004 | Toggling the git-config prefs OFF unsets whatever the user had | settings store | deferred |
| BUG-005 | Scan/dismiss key collisions for backslash-named repos | repo-scan-plan.ts pathKey | deferred |
| BUG-006 | Cross-repo merge-state leak via normalized git dir | git/status.ts | deferred |
| BUG-007 | Worktree paths canonicalized by git vs app (/private/var) | worktree listing | deferred — dev's own test catches it |
| BUG-008 | second-instance argv parsing drops the CLI verb | index.ts second-instance | **fixed** 081e7da / d7ae9ad |
| BUG-009 | Cold-start `github open/clone` silently ignored | index.ts | **fixed** 081e7da / d7ae9ad |
| CAND-007 | .DS_Store surfaces in changes list; Finder churn | watch-filter + changes | deferred |
| TERM-001 | Paste silently dropped when clipboard read rejects | TerminalPanel.tsx:301,346 (+331,350) | **fixed** 041e003 |
| TERM-002 | Paste during the terminalAttach window silently lost | TerminalPanel.tsx attach | **fixed** 041e003 |
| GIT-001 | verifyRepository accepts bare repositories | sync.ts:403 | **fixed** 7cbb0a6 / af15de5 |
| GIT-002 | Windows-only blocked-write diagnostic fires on macOS | sandbox.ts:22 | **fixed** 7cbb0a6 / af15de5 |
| GIT-003 | Windows reserved-character name validation on macOS | init.ts:8 | **fixed** 7cbb0a6 / af15de5 |
| AI-001 | AI connection failure reports undici's generic "fetch failed" | commit-agent.ts:233; ipc.ts:1312 | deferred |
| CAND-012 | File-preview git spawn bypasses execGit guards | file-bytes.ts:34 | **fixed** 7cbb0a6 / af15de5 |
| MENU-001 | Role menu items drop their accelerator → Cmd+R collision | menu.ts:416 | deferred — needs Electron role+accelerator probe |
| MENU-002 | In-window menu bar shows "Ctrl+…" on mac | menu.ts:302 | deferred — test-pinned (menu.test.ts:112,118,133-142) |
| MENU-004 | Menu actions are silent no-ops after closing the last window | menu.ts:7; index.ts:77 | deferred — test-pinned (menu.test.ts:98-102) |
| DOCK-001 | Dock-click after minimize/hidden does nothing | index.ts:70 | **fixed** 0cc6307 |
| KEYCHAIN-001 | Locked Keychain silently nulls secrets; flip misreads ciphertext | settings.ts:581; accounts.ts:49 | deferred — fix candidate (log + distinguish) |
| NOTIFY-001 | Notification failures fully silent; no permission awareness | ipc.ts:1188; cli.ts:18 | **fixed** 0cc6307 |
| UPDATE-001 | chooseAsset is Windows-exe-only → offeredAsset null on mac | shared/updates.ts:178 | deferred — latent (browse-only saves it) |
| PROC-001 | Terminal inherits Finder's minimal PATH; non-login zsh | terminal.ts:105 | **fixed** 0cc6307 (login shell) |
| PROC-002 | Watcher error permanently kills auto-refresh; no re-arm | watcher.ts:31 | deferred — test-pinned (watcher.test.ts:203) |
| SCAN-001 | Transient per-repo read failure silently removes stored repos | repo-scan.ts:63; repo-scan-plan.ts:43 | deferred — check repo-scan.test.ts:112,259 |
| PROC-005 | focus→scheduleScan listener lost after window recreation | index.ts:67-74 | **fixed** 0cc6307 |
| PROC-007 | In-flight git children orphaned on quit; git via Finder PATH | exec.ts:74; index.ts:81 | deferred — child-registry fix candidate |
| SHIM-001 | CLI shim execs the app with the caller's full shell env | cli-shim-install.ts:32; shared/cli-shim.ts:12 | deferred — test-pinned (w4p5.test.ts:51-53) |
| DEV-001 | dev-branch test suite broken on macOS (17 tests / 5 files) | tests at 125f4b2 baseline | n/a — test hygiene; main fixed the variants |

## Candidates (21)

| ID | Bug | Site |
|---|---|---|
| CAND-005/TERM-004 | Terminal auto-copies on every mouseup selection | TerminalPanel.tsx:329 |
| CAND-006/TERM-005 | Right-click pastes instead of showing a context menu | TerminalPanel.tsx:299 |
| CAND-008 | watch-filter treats a FILE named node_modules as the ignored segment | watch-filter.ts |
| CAND-009 | Info.plist ATS TLS 1.0 exception (merged with PACK-001 note) | packed plist |
| CAND-010 | appBuildMs reads Contents/MacOS directory mtime; feeds decide()'s 'build' compare | shared/updates.ts |
| CAND-011 | NFC/NFD: APFS preserves input form (evidence 63 61 66 e9) | — |
| TERM-003 | Intermittent paste-not-executing right after open | attach window — **likely fixed by 041e003, confirm pending** |
| UI-001 | Ctrl+click multi-select collides with the secondary-click gesture | ChangesSidebar.tsx:636; RepoManagerDialog.tsx:188 |
| MENU-003 | No minimize role, no Window menu → Cmd+M dead | menu.ts:309 |
| MENU-005 | Ctrl+H global accelerator collides with macOS delete-backward | menu.ts:128 |
| PACK-001 | appId com.kh.gitdesk with productName Aspen → LaunchServices/TCC/Keychain attribution | package.json:59 |
| PROC-003 | TCC-protected scan folder → silent empty scan; no usage strings | repo-scan.ts:53 |
| PATH-002 | Two dedup layers disagree on macOS case/Unicode → duplicate entries | settings.ts:449 vs repo-scan-plan.ts:5 |
| PROC-004 | Terminal slotKey/liveForRepo use raw path strings → duplicate ptys | terminal.ts:190 |
| PROC-006 | second-instance with zero windows runs CLI without creating one | index.ts:42 |
| PROC-008 | uncaughtException → modal + continue; renderer crash → no reload | diagnostics.ts:46 — test-pinned (diagnostics.test.ts:77) |
| PROC-009 | launch.mjs masks signal deaths; cwd-dependent | scripts/launch.mjs:45 |
| TERM-006 | MAX_WRITE_BYTES slices UTF-16; unguarded proc.write can throw | terminal.ts:165,260 |
| one-liner | scan accepts a stray file named .git | repo-scan.ts:64 |
| one-liner | will-navigate origin check broken for file:// | windows.ts:151 |
| one-liner | startWatching(nonexistent) stops the previous watch | watcher.ts:17 |

## Fixes (4 commits × 2 branches)

1. `081e7da` (main) / `d7ae9ad` (dev) — github CLI open/clone: strip the
   injected second-instance argv switches; dispatch launch args on cold
   start. Verified end-to-end 13/13 with a probe harness (warm + cold,
   spaces/unicode paths, persisted, no failure diagnostics).
   Fixes BUG-008, BUG-009.
2. `7cbb0a6` (main) / `af15de5` (dev) — git layer: verifyRepository
   requires stdout `true`; blocked-write message platform-gated (darwin
   variant keeps the test-pinned substrings); folder-name gate
   platform-split; 60s timeout on the file-preview git spawn.
   Fixes GIT-001, GIT-002, GIT-003, CAND-012.
3. `0cc6307` (main) / cherry-pick (dev) — dock activation restores,
   shows and focuses windows and re-arms the focus-scan listener;
   notification failures logged instead of swallowed; app terminal
   spawns as a login shell so Finder-launched instances get the full
   PATH. Fixes DOCK-001, PROC-005, NOTIFY-001, PROC-001.
4. `041e003` (main) / cherry-pick (dev) — four clipboard sites catch
   rejections; terminal input during the attach window is buffered and
   flushed instead of lost. Fixes TERM-001, TERM-002 (and very likely
   TERM-003 — "paste not executing right after open" matches the
   attach-window window exactly; runtime confirmation pending).

Suite state: main 103 files / 1262 tests green after every commit
(typecheck node+web clean). dev's suite is broken on macOS at baseline
(DEV-001); the cherry-picked fixes change none of those failures —
verified byte-identical failure sets at 125f4b2 and af15de5.

## DEV-001 — dev-branch suite broken on macOS (pre-existing)

At 125f4b2 (dev baseline) and identically at af15de5: 5 files / 17
tests fail on darwin — updates ×9 (canSelfUpdate is win32-only),
shell-scripts ×4 (Windows .sh-row tests), shell-scripts-smoke ×1,
operations worktrees ×2 (asserts un-normalized paths — consistent with
BUG-007), menu ×1. main's 1659a60 fixed the updates/menu variants.
Test-suite hygiene, macOS-triggered, not app runtime.

## Branch topology

- **main** — the line the installed app was built from: 125f4b2 →
  1659a60 → 39dbbfe → 434a5f9 → 081e7da → 7cbb0a6 → 0cc6307 → 041e003 →
  report commit.
- **dev** — CI side branch: 125f4b2 → d7ae9ad → af15de5 → cherry-picks
  of 0cc6307, 041e003, and the report commit.
- HEAD left on **dev** (last observed state). An unexplained
  `main → dev` checkout occurred at 16:55:24 during the hunt (actor
  unknown — user or subagent); a transient uncommitted sandbox.ts edit
  was observed ~16:49 and gone by 16:55:3x (not in any commit or
  stash).

## Method notes

- Runtime probes: fresh `ASPEN_PROFILE` + CDP port, real binary
  (scratch bundle and the installed app), `window.aspen.invoke`
  envelopes, DOM ground truth for paste behavior.
- A minimal Electron probe proved the second-instance argv shape
  (`[exe, <switches>…, <app path>, open, <repo>]`) — the root cause of
  BUG-008.
- Git measurements: a bare repo makes `rev-parse --is-inside-work-tree`
  print "false" with exit 0 (GIT-001).
- Test-frozen discipline: every fix checked against the test corpus
  first; five findings are deferred because frozen tests pin the current
  behavior (MENU-002, MENU-004, PROC-002, PROC-008, SHIM-001).
- Full working log with evidence: `.qa-work/macos-bug-log.md`
  (gitignored scratch, local to this machine).