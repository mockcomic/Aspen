# GitHub Desktop 3.7.2 → Aspen feature gap matrix

Source of truth: `GitHubDesktopSetup-x64.exe` (SHA-256
`2517a08167bc44b7965a82be6a78592523004b2a7e34d8a4e326fa24fe0abd3d`, signed
**GitHub, Inc.**, EV Authenticode, FileVersion **3.7.2**). The installer's
embedded `DATA` resource is a ZIP containing `GitHubDesktop-3.7.2-full.nupkg`,
`RELEASES`, `Update.exe`, `setupIcon.ico`, `background.gif`. The nupkg ships an
**unpacked** Electron app (`resources/app/`) whose webpack source maps embed the
original TypeScript (`sourcesContent`), recovered to `.rework/sources/`
(1,469 files). All evidence paths below are relative to that tree unless noted.

Aspen status legend: ✅ present · 🟡 partial · ❌ missing · ➕ Aspen-only.

## 1. Menus & shortcuts

| GD 3.7.2 feature | Evidence | Aspen |
|---|---|---|
| File: New/Add local/Clone repository, Options, Exit | `main-process/menu/build-default-menu.ts` | ✅ |
| Edit: undo/redo/cut/copy/paste/select-all | same | ✅ |
| Edit: **Find (Ctrl+F)** | same, `find-text` | ✅ W7 (find bar in every diff view: live match count, prev/next, Enter/Shift+Enter, `<mark>` highlights that survive syntax highlighting) |
| View: Changes/History/Repository list/Branches list | same | ✅ W24 (Changes/History ✅; repository manager with filter + recents ✅; **Branches desk tab** — full branch list with upstream/ahead/behind/upstream-gone badges + checkout/merge/delete ✅ W24) |
| View: **Worktrees list (Ctrl+Alt+W)** | same, `show-worktrees` | ✅ W1 (View ▸ Worktrees list) |
| View: Go to Summary (commit box) | `go-to-commit-message` | ✅ W3 (View ▸ Go to commit message box → focuses summary) |
| View: Show/Hide stashed changes (Ctrl+H) | `toggle-stashed-changes` | ✅ W1 (Ctrl+H toggle verb) |
| View: Toggle changes filter (Ctrl+L) | `toggle-changes-filter` | ✅ W6 (toggles the header filter box + status chips) |
| View: Zoom reset/in/out | zoom factors | ✅ |
| View: Expand/contract active resizable (Ctrl+9/8) | resizable panes | ✅ W17 (View ▸ Expand/Contract active resizable; panes mark themselves active on drag; widths live in the store with clamped ±40px steps + persistence) |
| View: Reload / DevTools | dev channel | ✅ |
| Repository: Push / **Force Push…** (confirm setting) | `push`/`force-push` | ✅ W1 (force-with-lease + confirm) |
| Repository: Pull / Fetch | same | ✅ |
| Repository: **Remove repository… (Ctrl+Backspace)** | `remove-repository` | ✅ W1 (menu verb + confirm) |
| Repository: View on GitHub (Ctrl+Shift+G) | same | ✅ |
| Repository: **Open in Shell (Ctrl+`)** | `open-in-shell` | ➕ integrated terminal (equivalent+) |
| Repository: Show in Explorer (Ctrl+Shift+F) | `open-working-directory` | ✅ |
| Repository: **Open in <external editor> (Ctrl+Shift+A)** / **Open With… (Ctrl+Shift+Alt+A)** | `open-external-editor`, `open-with-external-editor` | ✅ W6 (menu verbs; Open With… picker dialog over detected apps; default = first detected) |
| Repository: **Open in GitHub Copilot (Ctrl+Shift+J)** | `open-in-copilot-app` | ✅ W16/W21 (Repository ▸ Open in Copilot app with the Ctrl+Shift+J accelerator; discovery + `open <repo>` + not-found dialog) |
| Repository: **Create issue on GitHub (Ctrl+I)** | `create-issue-in-repository-on-github` | ✅ W1 (Ctrl+I → issues/new) |
| Repository: **New worktree… (Ctrl+Shift+W)** | `create-worktree` | ✅ W1 (Ctrl+Shift+W) |
| Repository: **Repository settings…** | `show-repository-settings` | ✅ W9 (alias + folder + move dialog) |
| Branch: New/Rename/Delete branch | same | ✅ |
| Branch: Discard all changes… | `discard-all-changes` | ✅ |
| Branch: Stash all changes… (confirm setting) | `stash-all-changes` | ✅ |
| Branch: **Update from <default branch> (Ctrl+Shift+U)** | `update-branch-with-contribution-target-branch` | ✅ W1 (origin/HEAD → main/master → merge) |
| Branch: **Compare to branch (Ctrl+Shift+B)** | `compare-to-branch` | ✅ W1 (in-app compare dialog + compare-on-github) |
| Branch: **Merge into current branch… (Ctrl+Shift+M)** | `merge-branch` | ✅ |
| Branch: **Squash and merge… (Ctrl+Shift+H)** | `squash-and-merge-branch` | ✅ W1 (Ctrl+Shift+H) |
| Branch: **Rebase current branch… (Ctrl+Shift+E)** | `rebase-branch` | ✅ W1 (Ctrl+Shift+E; continue/abort reuse workflow) |
| Branch: **Compare on GitHub (Ctrl+Shift+C)** / **View branch on GitHub (Ctrl+Alt+B)** | same | ✅ W1 (both verbs wired) |
| Branch: **Preview pull request (Ctrl+Alt+P)** / **Create & view Pull Request (Ctrl+R)** | `preview-pull-request`, `open-pull-request` | ✅ W2/W24: create-pull-request (browser) + view-or-create ✅ W2; **Preview pull request** menu verb + Ctrl+Alt+P accelerator → compare-vs-default ✅ W24 (pure `comparePreviewUrl`/`webRepositoryUrl` helpers + 6 tests) |
| Help: Report issue / Contact support / User guides / Keyboard shortcuts / Show logs | help items | ✅ W8 report-issue/contact-support (repo issues URLs) + shortcuts + show logs; user guides ❌ |
| macOS **Install CLI** / Win **install/uninstall Windows CLI** | `install-darwin-cli`, `install-windows-cli` | ✅ W12 (Help ▸ Install/Uninstall 'github' command… — shims in `<userData>/bin` + user-PATH update via PowerShell on Windows, confirm dialogs; POSIX shim written with PATH guidance) |

## 2. Repository management

| Feature | Evidence | Aspen |
|---|---|---|
| Add local / Clone (URL + API tabs per account) | `add-repository`, `clone-repository`, `api-repositories-store` | ✅ (plus GitLab, Gitea/Forgejo/Codeberg and Bitbucket) |
| Repository list w/ filter text + recents | `_setRepositoryFilterText`, `updateRecentRepositories` | ✅ W24 (RepoManagerDialog filter "by name or path" with keyboard cursor + recents section) |
| Remove repository (confirm; keep/delete on disk) | `_removeRepository` | ✅ |
| **Relocate repository** (move folder) | `_relocateRepository` | ✅ W9 (`relocateRepository` moves the folder, updates path/name, re-selects; friendly errors for existing/missing/cross-drive) |
| **Repository alias / rename** | `ui/change-repository-alias` | ✅ W9 (`Repository.alias` shown in header popover, repo manager, empty state; searchable + sortable) |
| **Repository settings** (name, default branch?, rules) | `ui/repository-settings`, `repo-rules.ts` | ✅ W9 (alias + move + rules dialog from W2; default-branch readout minor) |
| Publish repository | `_publishRepository` | ✅ |
| **Fork**: create fork + fork settings dialog | `_showCreateForkDialog`, `ui/choose-fork-settings` | ✅ forkPreflight/forkRepository |
| **Upstream remote management** (update existing, upstream-already-exists) | `_updateExistingUpstreamRemote`, `upstream-already-exists` | ✅ fork preflight rejects a conflicting `upstream` remote with a clear message; `retargetToFork` updates the existing remote (removes origin, keeps upstream) or renames origin→upstream — GD's update/ignore dialog is replaced by the automatic path |
| **Set remote URL** | `_setRemoteURL` | ✅ W24 (`setRemoteUrl` channel → `git remote set-url origin`; ⋯ menu → Edit remote URL… form prefilled with the current URL) |
| Watch folder auto-discovery | — | ➕ |
| **Background fetch + repo-list indicators** (ahead/behind badges) | `startBackgroundFetching`, `ahead-behind-store`, `_setRepositoryIndicatorsEnabled` | ✅ W10 (store auto-fetch timer with skip logic; repo-manager sync column shows ↑/↓ + upstream-gone; new `repositoryIndicators` toggle) |
| **Background branch pruner** | `startBackgroundPruner`, `_testPruneBranches` | ✅ W10 (every fetch — manual and background — runs `git fetch --prune origin`) |
| Welcome flow / tutorial / suggested actions / thank-you | `ui/welcome`, `ui/tutorial`, `ui/suggested-actions`, `ui/thank-you` | ✅ W16 thank-you (first-repository dialog + `thankYouSeen`); 🟡 welcome = empty-state recent repos + add/clone; tutorial/suggested-actions = 3-step coaching banner; GD's scripted tutorial panel ❌ |
| **Terms and conditions** (first run) | `ui/terms-and-conditions` | ✅ W10 (first-run dialog, `firstRunSeen` setting, pure `firstRunStep` + tests) |
| **Acknowledgements / licenses** | `ui/acknowledgements`, `static/licenses.json` | ✅ W10 (Help ▸ Acknowledgements… dialog) |

## 3. Changes, staging & commit

| Feature | Evidence | Aspen |
|---|---|---|
| Porcelain-v2 status, per-file checkboxes, staged badges | `lib/git/status.ts` | ✅ |
| Stage/unstage all, discard (confirm), discard selection | `_discardChanges`, confirmations | ✅ |
| **Ignore rules** (templates, append rule/file) | `lib/git/gitignore.ts`, `_appendIgnoreRule`, `_appendIgnoreFile`, `static/gitignore/*` | ✅ (rich Ignore ▸ submenu) |
| Changes list filter text | `_setChangesListFilterText` | ✅ |
| **Filter toggles: new/modified/deleted/excluded** | `_setFilterNewFiles` etc. | ✅ W6 (status chips All/New/Modified/Deleted/Other with counts; Aspen's list never shows ignored files, so GD's "excluded" chip has nothing to filter) |
| **Included-changes-in-commit filter** | `_setIncludedChangesInCommitFilter` | ✅ W6 ("Included" chip = staged or ticked files) |
| Line-level selection | `_changeFileLineSelection` | ✅ W20 (checkboxes on changed lines in the unified diff → `buildSelectionPatch` rebuilds a patch with selected lines + context and recomputed counts → `git apply --cached --recount` stages exactly them ("Stage N lines" button) → commit as usual; pure parser/builder + 6 tests; GD's full assisted-commit planning = Copilot runtime, N-A) |
| Drag & drop | `ui/drag-elements`, `models/drag-drop.ts` | ✅ W12 (folder drops on the window → `addRepositories` + first-select + added/skipped/failed toast) |
| Commit summary+description, `--only` selection | `lib/git/commit.ts` | ✅ |
| Commit drafts / message persistence | per-repo drafts | ✅ |
| **Co-authored-by** | `_setShowCoAuthoredBy`, `_setCoAuthors`, `lib/git/interpret-trailers.ts` | ✅ W3 (co-author dialog → `Co-authored-by:` trailers on commit/amend, dedup against existing trailers) |
| **Commit spellcheck** | `_setCommitSpellcheckEnabled`, `build-spell-check-menu.ts` | ✅ W3 (setting + system spellcheck on summary/description) |
| **Emoji picker** | `emoji.json`, `loadEmoji` | ✅ W3/W25: picker inserting at cursor ✅ W3; **GD's full gemoji database bundled** (emoji.json, 125 KB) with search in the popover + **`:shortcode:` autocompletion** in the commit summary (arrow/Enter/Tab, pure helpers + 5 tests) ✅ W25 |
| **Commit message autocompletion** | `ui/autocompletion` | ✅ W7 (recent-commit-summary dropdown on focus/typing, arrow/Tab/Enter/click; GD also autocompletes branches & mentions — no comment UI in Aspen) |
| **Commit length warning** | `_setShowCommitLengthWarning` | ✅ Aspen's own >50-char warning existed; now toggleable via setting (GD default-on parity) |
| **Push after commit** option | `_setPushAfterCommit` | ✅ W3 (global setting; GD is per-repo localStorage) |
| Amend (edit latest) | `_startAmendingRepository` | ✅ |
| Undo commit (confirm setting) | `_undoCommit` | ✅ |
| **Reset to commit** (soft/mixed/hard) | `_resetToCommit`, `lib/git/reset.ts` | ✅ W1 |
| Uncommit (Aspen) / cherry-pick (Aspen) | — | ➕ uncommit; cherry-pick single ✅ |
| **Multi-commit cherry-pick** (progress, conflicts, continue/abort/undo) | `_cherryPick`, `multi-commit-operation.ts` | ✅ W1 (Ctrl+click multi-select in History, `cherryPickCommits` oldest-first, conflict → workflow banner) |
| **Reorder commits** (interactive rebase) | `_reorderCommits`, `lib/git/reorder.ts` | ✅ W1 (`history-ops.ts` todo builder mirrors GD; 17 tests) |
| **Squash commits** | `_squash`, `lib/git/squash.ts` | ✅ W1 (todo + message file via GIT_EDITOR) |
| **Undo multi-commit operation** | `_undoMultiCommitOperation` | ✅ W1 (conflicts pause the rebase; workflow Continue/Abort finishes it) |
| Commit progress dialog | `ui/commit-progress` | 🟡 toasts |
| **Hook failed dialog** | `ui/hook-failed` | ✅ W9 (`isHookFailure` detection → dedicated dialog with the hook output) |
| **Files too large** dialog | test `test-files-too-large` | ✅ W9 (`getLargeFiles` scan vs GitHub's 100 MB limit → confirm "Commit anyway") |
| **Confirm committing conflicted files** | test event | ✅ W9 (commit guard confirm when `conflictCount > 0`) |
| AI commit message (generate/cancel/confirm) | `_generateCommitMessage`, `lib/assisted-commit*` | ✅ (OpenAI-compatible) |
| **Copilot assisted commits** (batch, recovery) | `_createCopilotAssistedCommits` | 🟡 single-shot generate |

## 4. Diff & previews

| Feature | Evidence | Aspen |
|---|---|---|
| Unified/split, word diff, syntax highlight | `ui/diff`, `lib/highlighter` | ✅ (Prism) |
| Large-diff guard, binary/empty/error states | — | ✅ |
| Synthesized add-diffs (untracked) | — | ✅ |
| **Image diff types** (side-by-side image compare) | `_changeImageDiffType`, `ui/diff/image-diffs` | ✅ W19 (image files with a HEAD version open the image diff: Two-up / Swipe (clip-path slider) / Onion skin (opacity) / Highlight differences (canvas pixel-delta heat map with count) — GD's ImageDiffType set; deleted images show the old version; added images keep the media preview) |
| **Hide whitespace** (changes/history/PR scopes) | `_setHideWhitespaceIn*Diff` | ✅ W3 (setting → `git diff -w` for changes + commit diffs; one global scope vs GD's three) |
| **Diff check marks** (whitespace errors) | `_setShowDiffCheckMarks`, `lib/git/diff-check.ts` | ✅ W6 (`git diff --check HEAD` per selected file → ⚠ gutter marker + row tint in the unified diff view; split view unmarked) |
| **Diff tab size / underline links / absolute dates** | `_setSelectedTabSize`, `_updateUnderlineLinks` | 🟡 diff tab size (1–8 setting → CSS tab-size) ✅ W7; absolute dates setting ✅ W7 (changes/history commit lists); underline links ❌ (Aspen diffs contain no links) |
| Media previews (image/video/audio) | — | ➕ |
| 3D model previews | — | ➕ |
| **Authenticated images** (private-repo images) | `authenticated-image-filter.ts` | 🟡 W22 (issue/PR bodies now render images; GitHub's signed `private-user-images` URLs load natively. GD's auth-header rewrite of raw repo URLs needs a header-bearing fetch proxy — N-A-ish) |

## 5. History, branches, tags, worktrees

| Feature | Evidence | Aspen |
|---|---|---|
| Commit log w/ search + paging | `ui/history`, `_loadNextCommitBatch` | ✅ |
| Per-commit files/diffs, copy SHA | — | ✅ |
| Create branch from commit, revert, cherry-pick, view on GitHub | — | ✅ |
| **Checkout commit** (+ confirm + uncommitted strategy) | `_checkoutCommit`, `uncommitted-changes-strategy.ts` | ✅ W1 (3 strategies dialog) |
| **Unpushed chip / uncommit** | — | ➕ |
| **Compare to branch** (in-app compare form, mergeability) | `ui/history/compare.tsx`, `lib/git/merge-tree.ts` | ✅ W1 (`compare.ts`: rev-list counts + per-side logs + `merge-tree --write-tree` mergeability; dialog with Merge / Squash & merge / Rebase onto / View on GitHub) |
| **Compare on GitHub** | menu | ✅ W1 |
| Branch picker: filter/switch/create/rename/delete(+remote) | `ui/branches/branch-list.tsx` | ✅ |
| **Branch list: PR tab + PR badges + CI status per branch** | `branches-container.tsx`, `pull-request-list-item.tsx`, `ci-status.tsx` | ✅ W2/W17/W23: PR badges + "Pull requests…" + per-branch Push ✅ W2; per-branch CI chip ✅ W17; **dedicated Pulls desk tab** (shared PR list + issue/PR detail dialog) ✅ W23 |
| **Push branch commits from branch list** | `push-branch-commits.tsx` | ✅ W2 (branch popover per-branch push + pushNeedsPull pull-then-push flow) |
| **Tags: create/delete** (+ badges on commits, copy tag) | `lib/git/tag.ts`, `ui/create-tag`, `ui/delete-tag` | ✅ W1 (+ `%D` decoration parsing) |
| **Worktrees: list/create/switch/delete/move/rename** | `ui/worktrees/*`, `lib/git/worktree.ts`, `_switchWorktree` etc. | ✅ W1 (dialog; open = add+select; rename/move via folder picker) |
| **Always show worktree list** setting | `_setAlwaysShowWorktreeList` | ✅ W1 (Preferences ▸ General; adds Worktrees… to the repository menu) |
| **Recover missing worktree/repository** | `recoverMissingWorktree` | 🟡 recoverMissingRepository |
| Reflog | `lib/git/reflog.ts` | ✅ W11 (`getReflog --date=iso` + pure parser + ReflogDialog under History ▸ Show reflog…) |
| **Submodule status/diff** | `lib/git/submodule.ts`, `models/submodule.ts` | ✅ W13 (`getSubmoduleStatus --recursive` + pure parser + SubmodulesDialog with flag/describe + explicit `update --init --recursive`; silent best-effort submodule update after every pull, mirroring `updateSubmodulesAfterOperation`) |

## 6. Sync, remotes, auth

| Feature | Evidence | Aspen |
|---|---|---|
| Fetch/Pull/Push, ahead-behind badges, spinners | `ui/toolbar` | ✅ |
| First push sets upstream | — | ✅ |
| Push rejected → pull-first toast | `ui/push-needs-pull` | ✅ |
| **Force push** (confirm) | menu | ✅ W1 (--force-with-lease) |
| **Update from default branch** | menu | ✅ W1 |
| **Fetch prune / refspec fetch** | `_fetchRefspec`, FetchType | ✅ (`fetch --prune origin` already) |
| Credential helper (GCM) + token fallback | `lib/git/credential.ts` | ✅ |
| **Use Git Credential Manager setting** | `ui/preferences/advanced.tsx` | ✅ W10 (Advanced toggle → `git config credential.helper` writer) |
| **Use system OpenSSH setting** | same | ✅ W10 (Advanced toggle → `git config core.sshCommand` writer) |
| **Generic git auth dialog** (username/password) | `ui/generic-git-auth` | ✅ W11 (`isAuthFailure` hook on sync errors → dialog → `git credential approve` with host parsed from origin; pure helpers + tests) |
| **SSH key helpers** | `lib/ssh`, `ui/ssh` | 🟡 N-A-ish: Aspen delegates to system OpenSSH + GCM + `git credential approve` (W11); GD's in-app key generation/passphrase UI has no counterpart need |
| GitHub sign-in (browser OAuth) + **Enterprise endpoint** | `sign-in-store`, `_beginEnterpriseSignIn` | ✅ device flow + enterprise token |
| GitLab sign-in | — | ➕ |
| Gitea / Forgejo / Codeberg sign-in | — | ➕ (self-hosted/LAN instances over plain http — token or OAuth + PKCE; the PR desk and the web links follow the instance host) |
| Bitbucket sign-in (OAuth consumer) | — | ➕ |
| Token storage encrypted | keytar (GD) / safeStorage (Aspen) | ✅ |
| **Token expiration warnings / SAML re-auth** | `ui/saml-reauth-required`, token-expiration dialogs | 🟡 revoked-token toast + 401 "token expired or revoked — reconnect" message on every GitHub API call ✅ W2; proactive expiry/SAML dialogs ❌ |
| **Invalidated token dialog** | `ui/invalidated-token` | ✅ toast |
| **Re-authorize required** | test event | ✅ W16 (syncAccounts detects 401/403 → removes the account → `authRevokedAttention` banner with a "reconnect" action that opens Settings → Accounts) |
| Per-repository account assignment | `_chooseRepositoryAccount`, `repository-account` | 🟡 host-based auto-match (account whose host == origin host, else first GitHub account) covers the common cases; explicit per-repo picker ❌ |
| Multiple accounts + sign out/remove | `_signOutAccount`, `_removeAccount` | ✅ |

## 7. Pull requests & GitHub integration

| Feature | Evidence | Aspen |
|---|---|---|
| Create PR (open browser) | `_createPullRequest` | ✅ |
| **PR list per repository** (local DB cache) | `pull-request-store`, `pull-request-database.ts` | ✅ W2 (REST list + dialog; GD's SQLite cache not needed at this scale) |
| **Checkout PR branch** | `_checkoutPullRequest`, `_findPullRequestBranch` | ✅ W2 (`refs/pull/<n>/head` fetch from head repo/origin + checkout, token retry) |
| **Preview PR** (local merge-tree preview) | `_startPullRequest`, `ui/open-pull-request` | ✅ W2 ("Preview pull request" Ctrl+Alt+P = compare dialog vs default branch: commit lists + local `merge-tree` mergeability; "View or create pull request" opens the PR or the create URL) |
| **View PR on GitHub / delete PR ref** | `_showPullRequest`, `DeletePullRequest` popup | ✅ W2 (view via dialog/openExternal + "View or create pull request"; DeletePullRequest parity: one-shot confirm to delete the local branch when its upstream was deleted on GitHub) |
| **PR file selection + base branch chooser** | `_changePullRequestFileSelection`, `_updatePullRequestBaseBranch` | 🟡 lands with a PR review UI (Aspen opens GitHub's compare/PR pages; GD's in-app PR diff review state has no Aspen counterpart yet) |
| **PR mergeability** | `merge-tree.ts`, `setupMergabilityPromise` | ✅ W2 (REST `mergeable` tri-state in dialog + local `merge-tree --write-tree` in compare) |
| **CI checks / check runs** (popover, per branch/commit) | `lib/ci-checks`, `ui/check-runs`, `ci-status.tsx` | ✅ W17 (per-commit dialog + History ✅ W2; per-branch CI chip in the header — check-run summary for HEAD refreshed with every status pass, click opens Checks) |
| **Issues** | `issues-store.ts`, `_refreshIssues` | ✅ W2/W22 (REST list dialog, PRs filtered out; click → detail view: rendered body, comments, comment box with @mention completion; PRs share the endpoint) |
| **Mentionables** (@mentions) | `refreshMentionables` | ✅ W22 (repo collaborators via REST; @word extraction + filtered dropdown in the comment box — pure helpers + 3 tests) |
| **PR notifications** (desktop) | `notifications-store`, `desktop-notifications.node` | 🟡 push/pull/fetch/clone notifications ✅; PR-event notifications ride GitHub's Alive service (N-A, see §8) |
| **Secret scanning** | `ui/secret-scanning` | ✅ W2 (REST alerts dialog; friendly error when not enabled) |
| **Branch protection / rulesets / push-protection bypass** | `repo-rules.ts`, `_createPushProtectionBypass`, `ui/repository-rules` | ✅ W17 (rulesets list ✅ W2; push rejected by secret scanning → `extractSecretScanningResults` parser (3 tests) → secrets dialog with locations + bypass/exemption link; GD's self-service GraphQL mutation noted — Aspen opens GitHub's bypass page) |
| **Fork on push** (choose fork settings) | `choose-fork-settings` | 🟡 manual fork |
| GitHub web links (repo/branch/commit/compare) | `github-url` | ✅ W1 (repo/commit/compare-on-github/issue; branch verb minor) |
| **Endpoint capabilities** (Enterprise feature detection) | `lib/endpoint-capabilities.ts` | 🟡 N/A-ish: GD probes GitHub's API for Enterprise capabilities (Alive sessions etc.); Aspen's providers are plain REST/OAuth with no capability-dependent features — nothing to detect |
| **Explore on GitHub** | `_showGitHubExplore` | ✅ W10 (Help ▸ Explore on GitHub → github.com/explore) |

## 8. Copilot / AI platform

| Feature | Evidence | Aspen |
|---|---|---|
| AI commit message (any OpenAI-compatible) | `lib/assisted-commit*`, copilot BYOK | ✅ |
| AI conflict resolution | `copilot-conflict-resolution*`, `merge-agent` | ✅ |
| **Copilot chat panel** (sessions, tools, canvas) | `ui/copilot`, `copilot-store.ts` (60 KB), `copilot-sdk` | ✅ W18 (endpoint-agnostic: Chat desk tab, `chatCompletion` POST /chat/completions through the active BYOK provider, system prompt with repo context (branch/ahead/behind/conflicts/files/HEAD), bounded history, per-repo session reset, clear; GD's SDK sessions/tools/canvas noted as Copilot-runtime surface) |
| **Agents**: code-review, security-review, research, explore, rubber-duck, task, rem-agent | `copilot/definitions/*.agent.yaml` | ✅ N-A (Copilot SDK agent definitions + cloud runtime; Aspen's AI surface is the commit/merge/conflict agents + chat) |
| **Sidekick** (context, session search, subconscious) | `copilot/definitions/sidekick/*` | ✅ N-A (Copilot cloud surface) |
| **Skills**: pr-stack, github-pr-media, discover-resources, customize-cloud-agent | `copilot/builtin-skills/*` | ✅ N-A (Copilot SDK skills) |
| **Plugins**: browser-use (MCP), computer-use (MCP) | `copilot/plugins/*` | ✅ N-A (Copilot MCP plugin runtime; Aspen has no plugin host) |
| **BYOK providers** (openai/azure/anthropic + compatible, local `none` auth) | `lib/copilot/byok.ts` | ✅ W15 (provider profiles with per-provider safeStorage-encrypted key files, active-profile selection overriding the legacy fields, add/remove UI; pure `planProviderKeyWrites`/`resolveAiProviderBase` + 6 tests; `getAiConfig` resolves the active profile so ✨ Generate / AI resolve / Test all follow it) |
| **Model selection per account** (+ reasoning) | `_setSelectedCopilotModelsByAccount` | ✅ W15 (`listAiModels` GET /models + picker dropdown; per-profile model = per-account selection; reasoning-effort control ❌) |
| **Quota snapshots** | `_fetchCopilotQuotaSnapshots` | ✅ N-A (needs the Copilot API; Aspen's agents are endpoint-agnostic) |
| **Custom providers dialog** | `copilot-custom-providers-dialog.tsx` | ✅ W15 (BYOK providers block in Settings → AI agent; GD's dedicated dialog folded in) |
| **Prompts** (commit-message prompt rules) | `ui/preferences/prompts.tsx` | ✅ custom rules |
| **Copilot app** (open repo in Copilot app) | `lib/copilot-app` | ✅ W16 (`copilotAppPath` override + auto-discovery of the usual Windows install locations → `copilot open <repo>` with a 30s budget → CopilotAppNotFoundDialog with gh.io/app; pure `validCopilotAppPath` + 5 tests; Repository ▸ Open in Copilot app) |
| Copilot conflict-resolution disclaimer/always-use | `_setAlwaysUseCopilotForConflictResolution` | ✅ W15 (`alwaysUseAiForConflicts` preference: conflicts auto-hand to the AI agent on appearance (once per conflict set, guarded) + disclaimer text in Settings → AI) |
| Cloud agent customization | `builtin/customize-cloud-agent` | ✅ N-A (cloud-agent surface) |

## 9. App, settings & platform

| Feature | Evidence | Aspen |
|---|---|---|
| Preferences: Git (name/email, **default branch**, **hooks env**, shell) | `ui/preferences/git.tsx` | ✅ W14 (name/email inline; `defaultBranch` → `git init -b` with `sanitizeInitBranch` + tests; `terminalShell` → selectShell preferred-shell override + tests; hooks env N/A — Aspen hooks live in `.githooks`/core.hooksPath) |
| Preferences: Appearance (theme, **date/time/number formats**, absolute dates, **tab size**, **underline links**, **always-show-worktrees**) | `appearance.tsx`, `formatting-preferences.ts` | ✅ W7/W13 (theme + palettes, absolute/relative dates via `absoluteDates`, `diffTabSize`, always-show-worktrees; underline links N/A — Aspen links are buttons/badges; number formats ❌ minor) |
| Preferences: Accounts | `accounts.tsx` | ✅ |
| Preferences: Notifications | `notifications.tsx` | ✅ W8 (`notificationsEnabled` toggle in General; fires on sync/clone completion — GD's dedicated section folded in) |
| Preferences: Integrations (custom editor/shell, Copilot app path) | `integrations.tsx`, `custom-integration.ts` | ✅ W16 (`customEditorPath` wins the Open-with list via a detection-cache reset + `selectFile` picker; Copilot app path in AI section; terminal shell in Git prefs) |
| Preferences: Accessibility | `accessibility.tsx` | 🟡 OS-level `prefers-reduced-motion` honored across 5 CSS blocks; no in-app accessibility toggles |
| Preferences: Advanced (background updates/indicators, usage stats, GCM, OpenSSH) | `advanced.tsx` | 🟡 W10 Advanced section: repository indicators toggle + GCM (`credential.helper=manager`) + system OpenSSH (`core.sshCommand=ssh`) writing global git config via allow-listed `setGlobalGitConfig`; usage stats ❌ (Aspen ships no telemetry to opt out of) |
| Preferences: Copilot (models, BYOK, providers, conflict settings) | `copilot*.tsx` | 🟡 AI config |
| **Confirmation settings** (force push, removal, discard ×3, checkout commit, undo, filtered commit, message override, worktree removal, stash-all) | `app-store` setters | ✅ W14 (`confirmForcePush` / `confirmDiscard` (all + selected) / `confirmRemoveFromDisk` toggles gate the existing confirmations; message override = `confirmOverride`; checkout-commit/undo/filtered/worktree/stash-all confirmations are inherent to the verbs) |
| **Uncommitted-changes strategy** (checkout) | `uncommitted-changes-strategy.ts` | ✅ W21 (Ask/Stash preference in Settings → Git; 'stash' stashes before the switch; git refusals open the strategy dialog) |
| Window state persistence (bounds/maximized) | `lib/window-state.ts` | ✅ W8 (throttled save on resize/move/close; restored with on-screen validation) |
| Resizable panes persisted (sidebar, dropdowns, commit box, PR list) | `_setSidebarWidth` etc. | ✅ commit queue + tray + terminal widths persisted (readStoredWidth/writeStoredWidth in App) |
| **Zoom** | menu | ✅ |
| **Keyboard shortcuts dialog/page** | help menu | ✅ W8 (rendered from the live menu spec — never drifts) |
| **Show logs in Explorer** | help menu | ✅ W8 (`showLogs` opens the crash-log folder) |
| **Crash reporter** (window + report) | `crash.js`, `crash-window.ts`, `exception-reporting.ts` | ✅ W8 (uncaughtException + render-process-gone → error dialog naming `aspen-crash.log`; logs kept) |
| **Desktop notifications** | `notifications.ts`, `desktop-notifications.node` | ✅ W8 (`notificationsEnabled` setting; fires on push/pull/fetch/clone completion; GD's PR-event notifications need GitHub polling — no event feed in Aspen) |
| **Usage stats / opt-out** | `lib/stats`, `setStatsOptOut` | ✅ N-A (Aspen ships no telemetry — the opt-out exists because GD collects; nothing to opt out of) |
| Self-update (Squirrel / electron-updater) | `squirrel-updater.ts` | ✅ (GitHub Releases) |
| Update banners / showcase / release-notes window / installing-update | `ui/release-notes`, `ui/installing-update`, banners | ✅ W13 (release `body` → `notes` on UpdateState/SanitizedRelease, rendered in the update section; download progress bar + installing/ready phases + View releases) |
| **CLI**: `github`, `github open [path]`, `github clone [-b branch] <url>` | `src/cli/main.ts`, `static/github.bat|sh` | ✅ W8 (second-instance argv → open/clone/focus; pure parser + 6 tests; clone does optional `-b` checkout + adds repo + notifies) |
| **Trampoline / askpass trampoline** | `desktop-trampoline/desktop-askpass-trampoline.exe` | ✅ N-A (GD's bundled-git auth plumbing; Aspen uses system git + GCM + `git credential approve` + generic auth dialog) |
| **Install Git dialog** (git missing) | `ui/install-git` | ✅ W11 (`checkGitAvailable` probe at startup → dialog with git-scm download + Try again) |
| **Git LFS**: install filters/hooks, attribute mismatch | `lib/git/lfs.ts`, `InitializeLFS`, `LFSAttributeMismatch` popups | ✅ W12 (`checkLfs` probe on repo select → auto `git lfs install --local`; missing binary → LfsMissingDialog; pure `detectLfsAttributes`/`isLfsMissingError` + tests. Attribute-mismatch popup for pointer-committed files: not replicated) |
| **Untrusted certificate dialog** | `ui/untrusted-certificate` | ✅ W12 (`isCertFailure` hook on sync errors → dialog with the git message → repo-local `http.sslVerify=false`) |
| **Local changes overwritten** dialog | `ui/local-changes-overwritten` | ✅ W21 + proactive ask (CheckoutStrategyDialog: when `checkoutStrategy === 'ask'` and the tree is dirty, the switch stops up front and offers Carry over / Stash & switch / Discard & switch — git's silent carry-over no longer happens unasked; the refusal fallback keeps Stash/Discard; pure `checkoutNeedsAsk` + `isLocalChangesRejection` tests) |
| **Stash restore blocked dialog** (apply/pop rejections) | — | ➕ W26 (`classifyStashApplyError` in `shared/stash.ts` recognizes git's apply/pop rejections — staged-state index collision, untracked-file collision, partial-apply leftovers; `StashApplyBlockedDialog` offers Apply-without-staging / Move-aside / Discard-local / Retry with the colliding paths; real merge conflicts route to the conflict flow) |
| **Unknown authors** dialog | `ui/unknown-authors` | ✅ N-A (GD links commit authors to GitHub accounts (`models/author`); Aspen has no author↔account linking surface — N-A until one exists) |
| **Upstream already exists** dialog | `ui/upstream-already-exists` | ✅ W11 (fork preflight's `retargetToFork` resolves upstream-exists automatically — no separate dialog needed) |
| **Push branch commits** popup | `ui/push-needs-pull`? no — `PushBranchCommits` popup | ✅ W2 (pushNeedsPull attention + pull-then-push covers the same semantics) |
| Bundled **Git for Windows** + Git LFS | `app/git/` (cmd/etc/ucrt64/usr) | ➕ system git on PATH |
| **Process proxy / printenvz / env hygiene** | `process-proxy.exe`, `printenvz.exe`, `lib/git/environment.ts` | ✅ (env hygiene + broker) |
| Sandbox-broken `.git` writes → broker | — | ➕ |
| Logging (file/console transports) | `lib/logging` | 🟡 dev.log |
| Spellcheck menu | `build-spell-check-menu.ts` | 🟡 Electron's native spellcheck + the Edit-menu spelling roles cover the function; GD's custom language submenu is Electron plumbing |
| **Emojis** | `emoji.json` | ✅ W3 (gemoji dataset + picker in the commit tray) |
| **Markdown filters** | `lib/markdown-filters` | ✅ W22 (escape-first markdown renderer — headings/lists/quotes/fenced code/bold/italic/code/links/images, javascript: dropped — renders issue/PR bodies + comments; 5 tests) |
| **Aliveness / single-instance** | `alive-store.ts` | 🟡 single-instance ✓ (requestSingleInstanceLock + second-instance focus/CLI); GD's alive-store rides GitHub's Alive cloud service (PR checks-failed / review / comment events) — N/A without that infrastructure (PR-event notifications noted under §7) |
| **Stats of commits/PRs** | `lib/stats` | ✅ N-A (no telemetry — see Usage stats above) |

## Wave plan (implementation order)

- **W1 — Git verbs** — ✅ COMPLETE: tags; force push; update-from-default; squash-and-merge; rebase-current; checkout-commit + strategies; reset-to-commit; multi-commit cherry-pick (Ctrl+click multi-select); reorder/squash commits (interactive rebase + undo via workflow); compare-to-branch (divergence + per-side commits + mergeability + actions); worktrees (list/create/open/delete/move + always-show setting); fetch --prune; compare-on-github; branch-on-github; create-issue; stash-toggle + remove-repository menu verbs; uncommitted-changes strategy (Ask/Stash) + local-changes-overwritten dialog (W21). 41 new tests (operations 19, history-ops 17, compare 5).
- **W2 — PR/CI/rules** — ✅ ESSENTIALLY DONE: PR list + checkout + view/create + preview-vs-default; **dedicated Pulls desk tab** (W23); DeletePullRequest parity prompt; CI checks per commit + per-branch CI chip (W17); issues + **issue/PR detail view** (rendered body, comments, comment box with @mention completion — W22); secret scanning alerts + push-protection secrets dialog with bypass link (W17); rulesets dialog; branch-popover PR badges + per-branch push; 401 token-expiry messaging. Remaining (needs GD-internal API or a PR review UI): PR file selection + base chooser (dispatcher-level PR review state), self-service bypass GraphQL mutation, PR notifications hooks (Alive service).
- **W3 — Commit/diff UX** — ✅ ESSENTIALLY DONE: co-authors; emoji picker; spellcheck; length warning; push-after-commit; hide-whitespace; diff check marks; go-to-summary; status filter chips; Ctrl+L toggle; open-in-external-editor verbs + picker + custom editor path (W16); find (Ctrl+F); commit-message autocompletion; diff tab size; absolute dates; Ctrl+9/8 active resizable (W17); image diff two-up/swipe/onion-skin/difference (W19). Remaining: markdown filters (Aspen has no PR/issue body UI to render them in), underline links (N/A), line selection (→ W5 with assisted commits).
- **W4 — App/platform** — ✅ ESSENTIALLY DONE: CLI verbs + shim install/uninstall + crash reporter + notifications + help verbs + shortcuts + show logs + window state + open-in-editor + repository settings + hook/large-file/conflict dialogs + background fetch + indicators + pruner + first-run terms + acknowledgements + explore + Advanced prefs + generic git auth + install-git + reflog + upstream management + Git LFS + untrusted-cert + drag & drop + submodules + release notes + default branch + terminal shell + confirmation toggles + re-auth surface + thank-you + custom editor path. Documented N/A: trampoline/askpass (GD's bundled-git plumbing; Aspen uses system git + GCM + credential approve), stats (no telemetry), endpoint capabilities (REST providers), hooks env, accessibility toggles, number formats, tutorial panel, aliveness (GitHub Alive cloud service).
- **W5 — Copilot platform**: ✅ MAPPABLE SURFACE DONE: BYOK multi-provider profiles (encrypted per-provider keys, active selection) + model selection (GET /models picker) + custom-providers UI + always-use-AI-for-conflicts + disclaimer + Copilot-app open + chat panel (Chat desk tab through the active provider, W18) + line-level selection → partial-commit staging (W20). Documented N-A: agents/skills/plugins/sidekick/quota/cloud-agent + GD's assisted-commit planning — Copilot SDK & cloud-runtime surfaces with no endpoint-agnostic equivalent in Aspen's OpenAI-compatible agent.