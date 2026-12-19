import { app, clipboard, dialog, ipcMain, Notification, shell } from 'electron'
import { logFile, logDiagnostics } from './diagnostics'
import { existsSync, statSync } from 'fs'
import { readFile, writeFile } from 'fs/promises'
import { join, resolve } from 'path'
import type {
  AccountInfo,
  CreateRepoRequest,
  ExternalApp,
  ForkPreflight,
  GeneratedCommitMessage,
  GitHubTarget,
  IgnoreRequest,
  IpcResult,
  MergeExchange,
  ProviderOwner,
  RemoteRepoQuery,
  RemoteRepository,
  RepoSummaryEntry,
  Repository,
  ResetMode,
  UncommittedChangesStrategy
} from '../shared/models'
import type {
  MenuAction,
  MenuRole,
  RequestResponseChannel,
  RequestResponseChannels
} from '../shared/ipc'
import { friendlyGitError, execGit } from './git/exec'
import { safeJoin } from './git/repo-path'
import {
  getDetectedApps,
  launchDetached,
  openRepoInApp,
  resetDetectedAppsCache
} from './external-apps'
import { terminalManager, terminalStart, terminalAttach } from './terminal'
import { getPackageScripts } from './package-scripts'
import { getShellScripts } from './shell-scripts'
import { getStatus } from './git/status'
import {
  applySelectionPatch,
  getCommitFileDiff,
  getCommitFileNames,
  getDiffChecks,
  getPathsDiffText,
  getPathDiff
} from './git/diff'
import { getPreview } from './git/preview'
import {
  checkoutBranch,
  createBranch,
  deleteBranch,
  deleteRemoteBranch,
  getBranches,
  mergeBranch,
  renameBranch
} from './git/branches'
import { createTag, deleteTag, listTags } from './git/tags'
import {
  checkoutCommit,
  cherryPickCommits,
  createWorktree,
  defaultBranchName,
  deleteWorktree,
  forcePush,
  listWorktrees,
  moveWorktree,
  rebaseBranch,
  resetToCommit,
  squashMergeBranch,
  updateFromDefaultBranch
} from './git/operations'
import {
  amendCommit,
  cherryPickCommit,
  commitPaths,
  revertCommit,
  uncommitCommit,
  uncommitAllUnpushed,
  undoLastCommit
} from './git/commit'
import {
  discardPaths,
  getConflictStages,
  resolveConflict,
  stagePaths,
  unstagePaths
} from './git/staging'
import { abortOperation, continueOperation } from './git/workflow'
import {
  applyStash,
  dropStash,
  getStashDiff,
  listStashes,
  popStash,
  setStashMessage,
  stashAll,
  stashDiscardCollisions,
  stashSetAsideCollisions
} from './git/stash'
import {
  appendGitignoreRules,
  buildIgnoreRules,
  gitignoreRuleFor,
  trackedInScopeOf
} from './git/ignore'
import {
  branchUrl,
  commitUrl,
  newIssueUrl,
  toWebRepository,
  compareUrl
} from './git/github-url'
import { getLog } from './git/log'
import {
  addRemote,
  setRemoteUrl,
  cloneRepository,
  fetch,
  getConfigInfo,
  getRemoteUrl,
  pull,
  precheckPublish,
  publishRepository as publishToRemote,
  push,
  pushBranch,
  setConfigInfo,
  suggestedCloneDirectory,
  verifyRepository
} from './git/sync'
import {
  reorderCommits,
  squashCommits
} from './git/history-ops'
import { compareBranches } from './git/compare'
import {
  checkoutPullRequest,
  getCheckRuns,
  getIssueDetail,
  listIssues,
  listMentionables,
  listPullRequests,
  listRulesets,
  listSecretAlerts,
  postIssueComment
} from './github-api'
import { createLocalRepository } from './git/init'
import {
  precheckFork,
  pullRequestUrlFor,
  pushCurrentBranchToFork,
  retargetToFork
} from './git/fork'
import {
  addRepository,
  getAiConfig,
  getDiffHideWhitespace,
  getPublicSettings,
  getScanSettings,
  listRepositories,
  rememberScanDismissals,
  relocateRepository,
  removeRepositoriesByIds,
  saveSettings,
  setRepositoryAlias
} from './settings'
import { getLargeFiles } from './git/size'
import {
  credentialApproveInput,
  parseGitHost
} from '../shared/git-auth'
import { parseReflog } from '../shared/reflog'
import { checkLfs, initLfs } from './git/lfs'
import { installCliShim, uninstallCliShim } from './cli-shim-install'
import {
  getSubmoduleStatus,
  updateSubmodules
} from './git/submodule'
import { openInCopilotApp } from './copilot-app'
import {
  onScannedRemoval,
  resyncScanFolder,
  scanRepositories
} from './repo-scan'
import { parentKey, pathKey } from './repo-scan-plan'
import {
  accountAvatar,
  accountGitCredential,
  accountRepoHost,
  addAccount,
  coveringAccountForRemote,
  getAccount,
  getAccountToken,
  listAccounts,
  removeAccount as forgetAccount,
  syncAccountIdentities
} from './accounts'
import { webHostLabelFor } from './git/web-host'
import { beginSignIn, cancelSignIn, pollSignIn } from './providers/oauth'
import { clientFor, normalizeProviderApiBase } from './providers/clients'
import { ProviderHttpError } from './providers/http'
import type { AccountProvider, PullRequestInfo, RemoteRepoSort } from '../shared/models'
import { generateCommitMessage, testConnection } from './ai/commit-agent'
import {
  askMergeAgent,
  buildMergeMessages,
  describeStages,
  generateMergePromptTags,
  hasConflictMarkers,
  mergeSizeError,
  restoreEol
} from './ai/merge-agent'
import { dispatchMenuAction, getMenuBarSpec, runMenuRole } from './menu'
import { checkForUpdates, downloadApprovedUpdate, quitAndInstallUpdate } from './updates'
import { applyTheme, getMainWindow, isTrustedSender } from './windows'
import { getWatchedPath, startWatching, stopWatching } from './watcher'

type Handlers = {
  [K in RequestResponseChannel]: (
    ...args: Parameters<RequestResponseChannels[K]>
  ) => Promise<Awaited<ReturnType<RequestResponseChannels[K]>>>
}

const generationControllers = new Map<string, AbortController>()

function beginGeneration(repoPath: string): AbortController {
  generationControllers.get(repoPath)?.abort()
  const controller = new AbortController()
  generationControllers.set(repoPath, controller)
  return controller
}

function endGeneration(repoPath: string, controller: AbortController): void {
  if (generationControllers.get(repoPath) === controller) {
    generationControllers.delete(repoPath)
  }
}

function isGenerationAbort(err: unknown, controller: AbortController): boolean {
  return (
    controller.signal.aborted ||
    (err instanceof Error && err.name === 'AbortError')
  )
}

async function requireAiConfig(): Promise<{
  baseUrl: string
  model: string
  customInstructions: string
  apiKey: string
}> {
  const cfg = await getAiConfig()
  if (cfg.apiKey === null || cfg.apiKey.length === 0) {
    throw new Error(
      'No API key configured. Open Preferences → AI agent and add one.'
    )
  }
  if (cfg.model.trim().length === 0) {
    throw new Error('No model configured. Open Preferences → AI agent.')
  }
  const { apiKey } = cfg
  return { ...cfg, apiKey }
}

async function runMessageGeneration(
  diff: string,
  cfg: { baseUrl: string; model: string; customInstructions: string; apiKey: string },
  controller: AbortController
): Promise<GeneratedCommitMessage> {
  return generateCommitMessage({
    diff,
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    apiKey: cfg.apiKey,
    customInstructions: cfg.customInstructions,
    signal: controller.signal
  })
}

const mergeControllers = new Map<string, AbortController>()

onScannedRemoval(removed => {
  for (const repo of removed) {
    generationControllers.get(repo.path)?.abort()
    generationControllers.delete(repo.path)
  }
})

async function openUrl(url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url)) {
    throw new Error(`Refusing to open a non-http(s) URL: ${url}`)
  }
  await shell.openExternal(url)
}

async function requireAccount(accountId: string): Promise<AccountInfo> {
  const account = await getAccount(accountId)
  if (account === null) {
    throw new Error('That account is no longer signed in — sign in again.')
  }
  return account
}

async function withAccountToken<T>(
  account: AccountInfo,
  run: (token: string) => Promise<T>
): Promise<T> {
  const token = await getAccountToken(account)
  if (token === null) {
    throw new Error(
      `Aspen could not read ${account.login}'s stored token — sign in again.`
    )
  }
  try {
    return await run(token)
  } catch (err) {
    if (
      err instanceof ProviderHttpError &&
      err.status === 401 &&
      account.authKind === 'oauth'
    ) {
      const fresh = await getAccountToken(account, { forceRefresh: true })
      if (fresh !== null && fresh !== token) return run(fresh)
    }
    throw err
  }
}

function validateCreateRepoRequest(request: CreateRepoRequest): void {
  if (request.name.trim().length === 0) {
    throw new Error('Enter a repository name.')
  }
  if (request.owner.trim().length === 0) {
    throw new Error('Choose the account or organization to publish into.')
  }
}

async function resolveWebRepo(repoPath: string) {
  const repo = toWebRepository(await getRemoteUrl(repoPath))
  if (repo === null) {
    throw new Error(
      'No browsable URL for this repository — the origin remote is missing or not an http/ssh URL.'
    )
  }
  return repo
}

async function readMissingStages(
  repoPath: string,
  path: string,
  stages: ReadonlySet<number>,
  workingContent: string
): Promise<string> {
  const blocks: string[] = []
  for (const [n, label] of [
    [2, 'our side'],
    [3, 'their incoming side']
  ] as const) {
    if (!stages.has(n)) continue
    let text: string
    try {
      text = (
        await execGit(['show', `:${n}:${path}`], {
          cwd: repoPath,
          timeoutMs: 10_000
        })
      ).stdout
    } catch {
      continue
    }
    if (workingContent.replace(/\r\n/g, '\n').includes(text)) continue
    if (text.includes('\u0000')) {
      throw new Error(
        `The ${label} version is binary — the AI merge agent only merges text. Resolve it by hand.`
      )
    }
    const tooBig = mergeSizeError(text)
    if (tooBig !== null) {
      throw new Error(
        `The ${label} version is too large for the AI merge agent. Resolve it by hand.`
      )
    }
    const tag = Math.random().toString(36).slice(2, 10)
    blocks.push(
      `\nContent missing from the working file — ${label}:\n<stage-${tag}>\n${text}\n</stage-${tag}>`
    )
  }
  return blocks.join('\n')
}

const handlers: Handlers = {
  async listRepositories() {
    return listRepositories()
  },
  async addRepository(path: string) {
    await verifyRepository(path)
    return addRepository(path)
  },
  async selectDirectories() {
    const parent = getMainWindow() ?? undefined
    const result = await dialog.showOpenDialog(parent!, {
      properties: ['openDirectory', 'createDirectory', 'multiSelections']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths
  },
  async addRepositories(paths) {
    const added: Repository[] = []
    const skipped: Repository[] = []
    const failed: { path: string; error: string }[] = []
    for (const path of paths) {
      const existing = (await listRepositories()).find(
        r => r.path === join(path)
      )
      if (existing !== undefined) {
        skipped.push({ id: existing.id, path: existing.path, name: existing.name })
        continue
      }
      try {
        await verifyRepository(path)
        added.push(await addRepository(path))
      } catch (err) {
        failed.push({ path, error: friendlyGitError(err) })
      }
    }
    return { added, skipped, failed }
  },
  async scanRepositories() {
    return scanRepositories()
  },
  async getRepoSummaries(paths) {
    const entries: RepoSummaryEntry[] = []
    let next = 0
    const worker = async (): Promise<void> => {
      while (next < paths.length) {
        const path = paths[next++]
        try {
          const [status, log] = await Promise.all([
            getStatus(path),
            getLog(path, { maxCount: 1 }).catch(() => [])
          ])
          entries.push({
            path,
            summary: {
              branch: status.branch,
              dirty: status.files.length,
              conflicts: status.conflictCount,
              ahead: status.ahead,
              behind: status.behind,
              hasUpstream: status.upstream !== undefined,
              upstream: status.upstream,
              upstreamGone: status.upstreamGone === true,
              lastCommitAt: log[0]?.date ?? null,
              unreadable: false
            }
          })
        } catch {
          entries.push({
            path,
            summary: {
              branch: null,
              dirty: 0,
              conflicts: 0,
              ahead: 0,
              behind: 0,
              hasUpstream: false,
              lastCommitAt: null,
              unreadable: true
            }
          })
        }
      }
    }
    const width = Math.max(1, Math.min(4, paths.length))
    await Promise.all(Array.from({ length: width }, () => worker()))
    return entries
  },
  async removeRepositories(ids, deleteFromDisk) {
    const removed = await removeRepositoriesByIds(ids)
    const trashFailed: { path: string; error: string }[] = []
    if (deleteFromDisk) {
      for (const repo of removed) {
        if (!existsSync(repo.path)) continue
        try {
          await shell.trashItem(repo.path)
        } catch (err) {
          trashFailed.push({
            path: repo.path,
            error: err instanceof Error ? err.message : String(err)
          })
        }
      }
    }
    const { folder } = await getScanSettings()
    if (folder.length > 0) {
      const folderKey = pathKey(folder)
      const underWatch = removed
        .filter(r => existsSync(r.path))
        .map(r => resolve(r.path))
        .filter(p => parentKey(pathKey(p)) === folderKey)
      if (underWatch.length > 0) await rememberScanDismissals(underWatch)
    }
    const watched = getWatchedPath()
    if (
      watched !== null &&
      removed.some(r => resolve(r.path) === watched)
    ) {
      stopWatching()
    }
    for (const repo of removed) {
      generationControllers.get(repo.path)?.abort()
      generationControllers.delete(repo.path)
    }
    return { removed: removed.length, trashFailed }
  },
  async getSettings() {
    return getPublicSettings()
  },
  async saveSettings(patch) {
    const settings = await saveSettings(patch)
    if (patch.scanFolder !== undefined) {
      await resyncScanFolder()
    }
    if (patch.customEditorPath !== undefined) {
      resetDetectedAppsCache()
    }
    applyTheme(settings.theme)
    return settings
  },
  async selectDirectory() {
    const parent = getMainWindow() ?? undefined
    const result = await dialog.showOpenDialog(parent!, {
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  },
  async selectFile() {
    const parent = getMainWindow() ?? undefined
    const result = await dialog.showOpenDialog(parent!, {
      title: 'Choose an executable',
      properties: ['openFile']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  },
  async testAiConnection(config?: { baseUrl: string; model: string; apiKey?: string }) {
    const cfg =
      config !== undefined
        ? {
            ...(await getAiConfig()),
            baseUrl: config.baseUrl,
            model: config.model,
            apiKey: config.apiKey?.length ? config.apiKey : (await getAiConfig()).apiKey
          }
        : await getAiConfig()
    return testConnection(cfg.baseUrl, cfg.apiKey ?? '', cfg.model)
  },
  async suggestCloneFolder(url: string) {
    return suggestedCloneDirectory(url)
  },

  async checkForUpdates() {
    return checkForUpdates(true)
  },
  async downloadUpdate() {
    await downloadApprovedUpdate()
  },
  async quitAndInstallUpdate() {
    quitAndInstallUpdate()
  },
  async getAppVersion() {
    return app.getVersion()
  },

  async listAccounts() {
    return listAccounts()
  },
  async signInWithToken(provider: AccountProvider, token: string, apiBase?: string) {
    const trimmed = token.trim()
    if (trimmed.length === 0) {
      throw new Error(
        provider === 'gitea'
          ? 'Paste a token — Gitea needs the `read:repository` and `write:repository` scopes, or Aspen cannot publish repositories with it.'
          : provider === 'bitbucket'
            ? 'Paste a token — Bitbucket needs an app password with repository read/write, or Aspen cannot publish repositories with it.'
            : 'Paste a token — GitHub needs the `repo` scope and GitLab the `api` scope, or Aspen cannot publish repositories with it.'
      )
    }
    const base = normalizeProviderApiBase(provider, apiBase)
    const client = clientFor(provider)
    const identity = await client.validate(base, trimmed, 'pat')
    return addAccount({
      provider,
      apiBase: base,
      authKind: 'pat',
      identity,
      credential: { token: trimmed, refreshToken: null, expiresAt: null }
    })
  },
  async beginSignIn(provider: AccountProvider, apiBase?: string) {
    return beginSignIn(provider, apiBase)
  },
  async pollSignIn(requestId: string) {
    return pollSignIn(requestId)
  },
  async cancelSignIn(requestId: string) {
    cancelSignIn(requestId)
  },
  async removeAccount(id: string) {
    await forgetAccount(id)
  },
  async syncAccounts() {
    return syncAccountIdentities()
  },
  async accountAvatar(accountId: string) {
    const account = await getAccount(accountId)
    if (account === null) return null
    return accountAvatar(account)
  },
  async listRemoteRepositories(accountId: string, query?: RemoteRepoQuery) {
    const account = await getAccount(accountId)
    if (account === null) {
      throw new Error('That account is no longer signed in — sign in again.')
    }
    const client = clientFor(account.provider)
    const request = {
      search: query?.search?.trim() ?? '',
      cursor: query?.cursor ?? null,
      perPage: query?.perPage ?? 50,
      sort: query?.sort as RemoteRepoSort | undefined
    }
    const token = await getAccountToken(account)
    if (token === null) {
      throw new Error(`Aspen could not read ${account.login}'s stored token — sign in again.`)
    }
    try {
      return await client.listRepos(account.apiBase, account, token, account.authKind, request)
    } catch (err) {
      if (
        err instanceof ProviderHttpError &&
        err.status === 401 &&
        account.authKind === 'oauth'
      ) {
        const fresh = await getAccountToken(account, { forceRefresh: true })
        if (fresh !== null && fresh !== token) {
          return client.listRepos(account.apiBase, account, fresh, account.authKind, request)
        }
      }
      throw err
    }
  },

  async listAccountOwners(accountId: string): Promise<ProviderOwner[]> {
    const account = await requireAccount(accountId)
    const client = clientFor(account.provider)
    return withAccountToken(account, token =>
      client.listOwners(account.apiBase, account, token, account.authKind)
    )
  },
  async createRemoteRepository(accountId: string, request: CreateRepoRequest) {
    const account = await requireAccount(accountId)
    validateCreateRepoRequest(request)
    const client = clientFor(account.provider)
    return withAccountToken(account, token =>
      client.createRepo(account.apiBase, account, token, account.authKind, {
        ...request,
        name: request.name.trim(),
        owner: request.owner.trim()
      })
    )
  },
  async publishRepository(
    repoPath: string,
    accountId: string,
    request: CreateRepoRequest
  ): Promise<RemoteRepository> {
    const account = await requireAccount(accountId)
    validateCreateRepoRequest(request)
    await precheckPublish(repoPath)
    const client = clientFor(account.provider)
    const created = await withAccountToken(account, token =>
      client.createRepo(account.apiBase, account, token, account.authKind, {
        ...request,
        name: request.name.trim(),
        owner: request.owner.trim()
      })
    )
    const credential = await accountGitCredential(account)
    await publishToRemote(repoPath, created.cloneUrl, credential)
    return created
  },
  async forkPreflight(repoPath: string): Promise<ForkPreflight> {
    const parent = await precheckFork(repoPath)
    const accounts = (await listAccounts()).filter(
      a => a.provider !== 'gitlab' && accountRepoHost(a) === parent.web.host
    )
    if (accounts.length === 0) {
      throw new Error(
        `No signed-in account serves ${parent.web.host} — sign in first, then fork.`
      )
    }
    return {
      parentFullName: parent.fullName,
      parentWebUrl: parent.web.webUrl,
      accounts
    }
  },
  async forkRepository(
    repoPath: string,
    accountId: string
  ): Promise<RemoteRepository> {
    const account = await requireAccount(accountId)
    const parent = await precheckFork(repoPath)
    if (
      account.provider !== 'gitlab' &&
      accountRepoHost(account) !== parent.web.host
    ) {
      throw new Error(
        `${account.login} is a ${accountRepoHost(account)} account — ` +
          `this repository's origin is on ${parent.web.host}.`
      )
    }
    const client = clientFor(account.provider)
    const fork = await withAccountToken(account, token =>
      client.forkRepo(
        account.apiBase,
        account,
        token,
        account.authKind,
        parent.fullName
      )
    )
    await retargetToFork(repoPath, fork)
    const credential = await accountGitCredential(account)
    await pushCurrentBranchToFork(repoPath, fork.cloneUrl, credential)
    return fork
  },
  async createPullRequest(repoPath: string): Promise<void> {
    await openUrl(await pullRequestUrlFor(repoPath))
  },
  async createLocalRepository(parentDir: string, name: string, addReadme: boolean) {
    return createLocalRepository(parentDir, name, addReadme)
  },

  async startWatching(repoPath: string) {
    startWatching(repoPath)
  },
  async stopWatching() {
    stopWatching()
  },

  async getStatus(repoPath: string) {
    return getStatus(repoPath)
  },
  async stagePaths(repoPath: string, paths: ReadonlyArray<string>) {
    await stagePaths(repoPath, paths)
  },
  async unstagePaths(repoPath: string, paths: ReadonlyArray<string>) {
    await unstagePaths(repoPath, paths)
  },
  async discardPaths(repoPath: string, paths: ReadonlyArray<string>) {
    await discardPaths(repoPath, paths)
  },
  async resolveConflict(
    repoPath: string,
    path: string,
    side: 'ours' | 'theirs' | 'resolved'
  ) {
    await resolveConflict(repoPath, path, side)
  },
  async addToGitignore(repoPath: string, path: string, request: IgnoreRequest) {
    let rules: string[]
    let trackedPaths: string[]
    if (request.mode === 'allUntracked') {
      const status = await getStatus(repoPath)
      const untracked = status.files.filter(f => f.untracked)
      if (untracked.length === 0) {
        throw new Error('There are no untracked files to ignore.')
      }
      rules = untracked.map(f => {
        let isDirectory = false
        try {
          isDirectory = statSync(safeJoin(repoPath, f.path)).isDirectory()
        } catch {
          isDirectory = false
        }
        return gitignoreRuleFor(f.path, isDirectory)
      })
      trackedPaths = status.files.filter(f => !f.untracked).map(f => f.path)
    } else {
      const target = safeJoin(repoPath, path)
      let isDirectory = false
      try {
        isDirectory = statSync(target).isDirectory()
      } catch {
        isDirectory = false
      }
      rules = buildIgnoreRules(path, isDirectory, request)
      if (rules.length === 0) {
        throw new Error(`Nothing to ignore for ${path} with that scope.`)
      }
      const status = await getStatus(repoPath)
      trackedPaths = status.files.filter(f => !f.untracked).map(f => f.path)
      if (
        request.mode === 'file' &&
        trackedPaths.some(f => f === path)
      ) {
        throw new Error(
          `${path} is already tracked. Discard or unstage it first, then ignore it again.`
        )
      }
    }
    const appended = await appendGitignoreRules(repoPath, rules)
    return {
      appended,
      trackedInScope: trackedInScopeOf(rules, trackedPaths)
    }
  },

  async getPathDiff(repoPath: string, path: string, oldPath?: string) {
    const hide = await getDiffHideWhitespace()
    return getPathDiff(repoPath, path, oldPath, hide)
  },
  async getCommitFileDiff(repoPath: string, sha: string, path: string) {
    const hide = await getDiffHideWhitespace()
    return getCommitFileDiff(repoPath, sha, path, hide)
  },
  async getDiffChecks(repoPath: string, path?: string) {
    return getDiffChecks(repoPath, path)
  },
  async getPreview(repoPath: string, path: string, sha?: string) {
    return getPreview(repoPath, path, sha)
  },
  async getCommitFiles(repoPath: string, sha: string) {
    const files = await getCommitFileNames(repoPath, sha)
    return files.map(f => ({
      path: f.path,
      oldPath: f.oldPath,
      indexCode: f.code[0] ?? '.',
      worktreeCode: '.',
      kind:
        f.code[0] === 'A'
          ? ('new' as const)
          : f.code[0] === 'D'
            ? ('deleted' as const)
            : f.code[0] === 'R'
              ? ('renamed' as const)
              : f.code[0] === 'C'
                ? ('copied' as const)
                : f.code[0] === 'T'
                  ? ('type-changed' as const)
                  : ('modified' as const),
      staged: true,
      hasWorktreeChanges: false,
      untracked: false
    }))
  },

  async commitPaths(
    repoPath: string,
    summary: string,
    description: string,
    selectedPaths: ReadonlyArray<string>,
    stagedPaths?: ReadonlyArray<string>
  ) {
    return commitPaths(
      repoPath,
      summary,
      description,
      selectedPaths,
      stagedPaths ?? []
    )
  },
  async amendCommit(
    repoPath: string,
    summary: string,
    description: string,
    paths: ReadonlyArray<string>,
    expectedSha?: string
  ) {
    return amendCommit(repoPath, summary, description, paths, expectedSha)
  },
  async undoLastCommit(repoPath: string, expectedSha: string) {
    await undoLastCommit(repoPath, expectedSha)
  },
  async uncommitCommit(repoPath: string, sha: string) {
    await uncommitCommit(repoPath, sha)
  },
  async uncommitAllUnpushed(repoPath: string, expectedSha: string) {
    return uncommitAllUnpushed(repoPath, expectedSha)
  },
  async revertCommit(repoPath: string, sha: string) {
    await revertCommit(repoPath, sha)
  },
  async cherryPickCommit(repoPath: string, sha: string) {
    const status = await getStatus(repoPath)
    if (status.files.length > 0) {
      throw new Error(
        'Commit or stash your local changes before cherry-picking another commit.'
      )
    }
    await cherryPickCommit(repoPath, sha)
  },

  async continueOperation(repoPath, kind) {
    await continueOperation(repoPath, kind)
  },
  async abortOperation(repoPath, kind) {
    await abortOperation(repoPath, kind)
  },

  async listStashes(repoPath: string) {
    return listStashes(repoPath)
  },
  async stashAll(repoPath: string, message?: string) {
    await stashAll(repoPath, message)
  },
  async applyStash(repoPath: string, index: number, withIndex?: boolean) {
    return applyStash(repoPath, index, { withIndex })
  },
  async popStash(repoPath: string, index: number, withIndex?: boolean) {
    return popStash(repoPath, index, { withIndex })
  },
  async dropStash(repoPath: string, index: number) {
    await dropStash(repoPath, index)
  },
  async stashSetAsideCollisions(
    repoPath: string,
    paths: ReadonlyArray<string>
  ) {
    return stashSetAsideCollisions(repoPath, paths)
  },
  async stashDiscardCollisions(
    repoPath: string,
    paths: ReadonlyArray<string>
  ) {
    await stashDiscardCollisions(repoPath, paths)
  },
  async getStashDiff(repoPath: string, index: number) {
    return getStashDiff(repoPath, index)
  },

  async getBranches(repoPath: string) {
    return getBranches(repoPath)
  },
  async checkoutBranch(repoPath: string, name: string, fromRemote?: string, force?: boolean) {
    await checkoutBranch(repoPath, name, fromRemote, force === true)
  },
  async mergeBranch(repoPath: string, name: string, fromRemote?: string) {
    return mergeBranch(repoPath, name, fromRemote)
  },
  async createBranch(repoPath: string, name: string, startPoint?: string) {
    await createBranch(repoPath, name, startPoint)
  },
  async deleteBranch(repoPath: string, name: string, force: boolean) {
    await deleteBranch(repoPath, name, force)
  },
  async renameBranch(repoPath: string, oldName: string, newName: string) {
    await renameBranch(repoPath, oldName, newName)
  },
  async deleteRemoteBranch(repoPath: string, remote: string, name: string) {
    await deleteRemoteBranch(repoPath, remote, name)
  },

  async getTags(repoPath: string) {
    return listTags(repoPath)
  },
  async createTag(repoPath: string, name: string, sha: string) {
    await createTag(repoPath, name, sha)
  },
  async deleteTag(repoPath: string, name: string) {
    await deleteTag(repoPath, name)
  },

  async forcePush(repoPath: string) {
    return forcePush(repoPath)
  },
  async updateFromDefaultBranch(repoPath: string) {
    return updateFromDefaultBranch(repoPath)
  },
  async squashMergeBranch(repoPath: string, name: string, fromRemote?: string) {
    return squashMergeBranch(repoPath, name, fromRemote)
  },
  async rebaseBranch(repoPath: string, name: string, fromRemote?: string) {
    return rebaseBranch(repoPath, name, fromRemote)
  },

  async checkoutCommit(
    repoPath: string,
    sha: string,
    strategy: UncommittedChangesStrategy
  ) {
    return checkoutCommit(repoPath, sha, strategy)
  },
  async resetToCommit(repoPath: string, sha: string, mode: ResetMode) {
    await resetToCommit(repoPath, sha, mode)
  },
  async cherryPickCommits(repoPath: string, shas: ReadonlyArray<string>) {
    return cherryPickCommits(repoPath, shas)
  },

  async reorderCommits(
    repoPath: string,
    toMoveShas: ReadonlyArray<string>,
    beforeCommitSha: string | null
  ) {
    return reorderCommits(repoPath, toMoveShas, beforeCommitSha)
  },
  async squashCommits(
    repoPath: string,
    toSquashShas: ReadonlyArray<string>,
    squashOntoSha: string,
    commitMessage: string
  ) {
    return squashCommits(repoPath, toSquashShas, squashOntoSha, commitMessage)
  },
  async compareBranches(repoPath: string, base: string) {
    return compareBranches(repoPath, base)
  },
  async listPullRequests(repoPath: string) {
    return listPullRequests(repoPath)
  },
  async checkoutPullRequest(repoPath: string, pr: PullRequestInfo) {
    return checkoutPullRequest(repoPath, pr)
  },
  async getCheckRuns(repoPath: string, ref: string) {
    return getCheckRuns(repoPath, ref)
  },
  async listIssues(repoPath: string) {
    return listIssues(repoPath)
  },
  async getIssueDetail(repoPath: string, number: number) {
    return getIssueDetail(repoPath, number)
  },
  async postIssueComment(repoPath: string, number: number, body: string) {
    return postIssueComment(repoPath, number, body)
  },
  async listMentionables(repoPath: string) {
    return listMentionables(repoPath)
  },
  async listSecretAlerts(repoPath: string) {
    return listSecretAlerts(repoPath)
  },
  async getDefaultBranch(repoPath: string) {
    return defaultBranchName(repoPath)
  },
  async pushBranch(repoPath: string, branch: string) {
    return pushBranch(repoPath, branch)
  },
  async listRulesets(repoPath: string) {
    return listRulesets(repoPath)
  },

  async listWorktrees(repoPath: string) {
    return listWorktrees(repoPath)
  },
  async createWorktree(
    repoPath: string,
    path: string,
    branch?: string,
    newBranch?: string,
    startPoint?: string
  ) {
    return createWorktree(repoPath, path, branch, newBranch, startPoint)
  },
  async deleteWorktree(repoPath: string, path: string, force?: boolean) {
    await deleteWorktree(repoPath, path, force)
  },
  async moveWorktree(repoPath: string, path: string, newPath: string) {
    await moveWorktree(repoPath, path, newPath)
  },

  async getLog(repoPath: string, query) {
    return getLog(repoPath, query)
  },

  async fetch(repoPath: string) {
    return fetch(repoPath)
  },
  async push(repoPath: string) {
    return push(repoPath)
  },
  async pull(repoPath: string) {
    return pull(repoPath)
  },
  async getRemoteUrl(repoPath: string) {
    return getRemoteUrl(repoPath)
  },
  async webHostLabel(repoPath: string) {
    return webHostLabelFor(repoPath)
  },
  async addRemote(repoPath: string, url: string) {
    await addRemote(repoPath, url)
  },
  async setRemoteUrl(repoPath: string, url: string) {
    await setRemoteUrl(repoPath, url)
  },
  async getConfigInfo(repoPath: string) {
    return getConfigInfo(repoPath)
  },
  async setConfigInfo(repoPath: string, name: string, email: string) {
    await setConfigInfo(repoPath, name, email)
  },
  async cloneRepository(url: string, parentDir: string, folderName: string) {
    const destination = await cloneRepository(url, parentDir, folderName)
    return addRepository(destination)
  },
  async viewOnGitHub(repoPath: string, target: GitHubTarget) {
    const repo = await resolveWebRepo(repoPath)
    switch (target.kind) {
      case 'repo':
        await openUrl(repo.webUrl)
        return
      case 'commit':
        await openUrl(commitUrl(repo, target.sha))
        return
      case 'branch':
        await openUrl(branchUrl(repo, target.branch))
        return
      case 'compare':
        await openUrl(compareUrl(repo, target.base, target.branch))
        return
      case 'issue': {
        const originUrl = await getRemoteUrl(repoPath)
        const account = await coveringAccountForRemote(originUrl)
        const provider = account?.provider
        const url =
          provider === 'gitea'
            ? `${repo.webUrl}/issues`
            : provider === 'gitlab'
              ? `${repo.webUrl}/-/issues/new`
              : newIssueUrl(repo)
        await openUrl(url)
        return
      }
    }
  },

  async revealInFolder(repoPath: string, path: string) {
    const target = safeJoin(repoPath, path)
    if (!existsSync(target)) {
      throw new Error(`${path} does not exist on disk any more.`)
    }
    if (process.platform === 'win32') {
      try {
        await launchDetached('explorer.exe', [`/select,${target}`])
        return
      } catch {
        shell.showItemInFolder(target)
        return
      }
    }
    shell.showItemInFolder(target)
  },
  async openFile(repoPath: string, path: string) {
    const target = safeJoin(repoPath, path)
    if (!existsSync(target)) {
      throw new Error(`${path} does not exist on disk any more.`)
    }
    const failure = await shell.openPath(target)
    if (failure.length === 0) return
    try {
      await launchDetached('rundll32.exe', ['shell32.dll,OpenAs_RunDLL', target])
    } catch {
      throw new Error(
        `Could not open ${path}: ${failure}. Windows has no app associated with this file type.`
      )
    }
  },
  async openExternal(url: string) {
    await openUrl(url)
  },
  async writeClipboard(text: string) {
    clipboard.writeText(text)
  },
  async listExternalApps(refresh?: boolean) {
    const detected = await getDetectedApps(refresh === true)
    const apps: ExternalApp[] = detected.map(d => d.app)
    return apps
  },
  async openInExternalApp(repoPath: string, appId: string) {
    await openRepoInApp(repoPath, appId)
  },

  async showNotification(title: string, body: string) {
    try {
      new Notification({ title, body }).show()
    } catch (err) {
      logDiagnostics(`notification failed (${title}): ${String(err)}`)
    }
  },
  async showLogs() {
    await shell.openPath(logFile())
  },

  async setRepositoryAlias(id: string, alias: string) {
    return setRepositoryAlias(id, alias)
  },
  async relocateRepository(id: string, newPath: string) {
    return relocateRepository(id, newPath)
  },
  async getLargeFiles(repoPath: string) {
    return getLargeFiles(repoPath)
  },
  async setGlobalGitConfig(key: string, value: string | null) {

    const allowed = new Set(['credential.helper', 'core.sshCommand'])
    if (!allowed.has(key)) {
      throw new Error(`Unsupported git config key: ${key}`)
    }
    if (value === null) {
      try {
        await execGit(['config', '--global', '--unset', key], {
          cwd: app.getPath('home'),
          timeoutMs: 10_000
        })
      } catch {

      }
      return
    }
    await execGit(['config', '--global', key, value], {
      cwd: app.getPath('home'),
      timeoutMs: 10_000
    })
  },

  async checkGitAvailable() {
    try {
      const r = await execGit(['--version'], {
        cwd: app.getPath('home'),
        timeoutMs: 10_000
      })
      const match = r.stdout.match(/git version ([^\s]+)/)
      return { available: true, version: match?.[1] ?? null }
    } catch {
      return { available: false, version: null }
    }
  },
  async approveGitCredential(
    repoPath: string,
    username: string,
    password: string
  ) {
    const remoteUrl = await getRemoteUrl(repoPath)
    const host = remoteUrl !== null ? parseGitHost(remoteUrl) : null
    if (host === null) {
      throw new Error(
        'Could not determine the host from the origin remote — add an origin first.'
      )
    }
    await execGit(['credential', 'approve'], {
      cwd: repoPath,
      timeoutMs: 20_000,
      input: credentialApproveInput(host, username, password)
    })
  },
  async getReflog(repoPath: string, maxCount?: number) {
    const n = Math.min(200, Math.max(1, maxCount ?? 50))
    const r = await execGit(['reflog', '--date=iso', 'HEAD', '-n', String(n)], {
      cwd: repoPath,
      timeoutMs: 30_000,
      successExitCodes: new Set([0, 1])
    })
    const out = r.stdout
    const err = r.stderr
    const text =
      err.length === 0 || out.endsWith('\n') || out.length === 0
        ? out + err
        : `${out}\n${err}`
    return parseReflog(text)
  },

  async checkLfs(repoPath: string) {
    return checkLfs(repoPath)
  },
  async initLfs(repoPath: string) {
    return initLfs(repoPath)
  },
  async trustGitCertificate(repoPath: string) {

    await execGit(['config', '--local', 'http.sslVerify', 'false'], {
      cwd: repoPath,
      timeoutMs: 10_000
    })
  },
  async installCliShim() {
    return installCliShim()
  },
  async uninstallCliShim() {
    return uninstallCliShim()
  },

  async getSubmoduleStatus(repoPath: string) {
    return getSubmoduleStatus(repoPath)
  },
  async updateSubmodules(repoPath: string) {
    return updateSubmodules(repoPath)
  },

  async listAiModels() {
    const cfg = await getAiConfig()
    if (cfg.apiKey === null || cfg.apiKey.length === 0) {
      throw new Error(
        'No API key configured. Open Preferences → AI agent and add one.'
      )
    }
    const base = cfg.baseUrl.replace(/\/+$/, '')
    const res = await globalThis.fetch(`${base}/models`, {
      headers: { Authorization: `Bearer ${cfg.apiKey}` }
    })
    if (!res.ok) {
      throw new Error(`The endpoint listed models with HTTP ${res.status}.`)
    }
    const json = (await res.json()) as { data?: unknown }
    const data = Array.isArray(json.data) ? json.data : []
    const ids: string[] = []
    for (const item of data) {
      const id =
        item !== null && typeof item === 'object'
          ? (item as { id?: unknown }).id
          : undefined
      if (typeof id === 'string' && id.length > 0) ids.push(id)
      if (ids.length >= 200) break
    }
    return ids
  },

  async openInCopilotApp(repoPath: string) {
    return openInCopilotApp(repoPath)
  },

  async applySelectionPatch(repoPath: string, patch: string) {
    return applySelectionPatch(repoPath, patch)
  },

  async chatCompletion(messages: ReadonlyArray<{ role: string; content: string }>) {
    const cfg = await getAiConfig()
    if (cfg.apiKey === null || cfg.apiKey.length === 0) {
      throw new Error(
        'No API key configured. Open Preferences → AI agent and add one.'
      )
    }
    if (cfg.model.trim().length === 0) {
      throw new Error('No model configured. Open Preferences → AI agent.')
    }
    const base = cfg.baseUrl.replace(/\/+$/, '')
    const res = await globalThis.fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ model: cfg.model, messages })
    })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      const oneLine = body.replace(/\s+/g, ' ').trim()
      throw new Error(
        `The chat endpoint answered with HTTP ${res.status}${
          oneLine.length > 0
            ? `: ${oneLine.length > 300 ? oneLine.slice(0, 300) + '…' : oneLine}`
            : '.'
        }`
      )
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>
    }
    const content = json.choices?.[0]?.message?.content
    if (typeof content !== 'string' || content.length === 0) {
      throw new Error('The chat endpoint returned an empty reply.')
    }
    return content
  },

  async getPackageScripts(repoPath: string) {
    return getPackageScripts(repoPath)
  },

  async getShellScripts(repoPath: string) {
    return getShellScripts(repoPath)
  },

  async terminalStart(repoPath: string, cols: number, rows: number) {
    return terminalStart(repoPath, cols, rows)
  },
  async terminalAttach(repoPath: string, cols: number, rows: number, slot: number) {
    return terminalAttach(repoPath, cols, rows, slot)
  },
  async terminalWrite(id: string, data: string) {
    terminalManager.write(id, data)
  },
  async terminalResize(id: string, cols: number, rows: number) {
    terminalManager.resize(id, cols, rows)
  },
  async terminalKill(id: string) {
    terminalManager.kill(id)
  },

  async getMenuBar() {
    return getMenuBarSpec()
  },
  async triggerMenuAction(action: MenuAction) {
    dispatchMenuAction(action)
  },
  async runMenuRole(role: MenuRole) {
    runMenuRole(role)
  },

  async generateCommitMessage(
    repoPath: string,
    paths: ReadonlyArray<string>
  ) {
    const controller = beginGeneration(repoPath)
    try {
      const cfg = await requireAiConfig()
      if (controller.signal.aborted) throw new Error('cancelled')

      const status = await getStatus(repoPath, controller.signal)
      const statusByPath = new Map(
        status.files.map(f => [f.path, { untracked: f.untracked, oldPath: f.oldPath }])
      )
      const diff = await getPathsDiffText(
        repoPath,
        paths,
        statusByPath,
        false,
        controller.signal
      )
      if (controller.signal.aborted) throw new Error('cancelled')
      if (diff.trim().length === 0) {
        throw new Error('There are no changes in the selected files to describe.')
      }

      return await runMessageGeneration(diff, cfg, controller)
    } catch (err) {
      if (isGenerationAbort(err, controller)) throw new Error('cancelled')
      throw err
    } finally {
      endGeneration(repoPath, controller)
    }
  },
  async summarizeStash(repoPath: string, index: number) {
    const controller = beginGeneration(repoPath)
    try {
      const cfg = await requireAiConfig()
      if (controller.signal.aborted) throw new Error('cancelled')
      const diff = await getStashDiff(repoPath, index, controller.signal)
      if (controller.signal.aborted) throw new Error('cancelled')
      return await runMessageGeneration(diff, cfg, controller)
    } catch (err) {
      if (isGenerationAbort(err, controller)) throw new Error('cancelled')
      throw err
    } finally {
      endGeneration(repoPath, controller)
    }
  },
  async setStashMessage(
    repoPath: string,
    index: number,
    title: string,
    description: string,
    branch?: string
  ) {
    await setStashMessage(repoPath, index, title, description, branch)
  },
  async cancelGenerateCommitMessage(repoPath: string) {
    generationControllers.get(repoPath)?.abort()
    generationControllers.delete(repoPath)
  },

  async aiResolveConflict(
    repoPath: string,
    path: string,
    exchanges: ReadonlyArray<MergeExchange>,
    forceResolve?: boolean
  ) {
    const cfg = await getAiConfig()
    if (cfg.apiKey === null || cfg.apiKey.length === 0) {
      throw new Error(
        'No API key configured. Open Preferences → AI agent and add one.'
      )
    }

    const stages = await getConflictStages(repoPath, path)
    if (stages.size === 0) {
      throw new Error(`"${path}" is not conflicted anymore.`)
    }

    const filePath = safeJoin(repoPath, path)
    let content: string
    try {
      content = await readFile(filePath, 'utf8')
    } catch {
      content = ''
    }
    const tooBig = mergeSizeError(content)
    if (tooBig !== null) throw new Error(tooBig)

    const stageBlocks = await readMissingStages(repoPath, path, stages, content)

    const controller = new AbortController()
    const key = `${repoPath}\n${path}`
    mergeControllers.get(key)?.abort()
    mergeControllers.set(key, controller)

    try {
      const decision = await askMergeAgent({
        messages: buildMergeMessages({
          path,
          content,
          stageDescription: describeStages(stages),
          stageBlocks,
          exchanges,
          forceResolve: forceResolve === true,
          tags: generateMergePromptTags()
        }),
        baseUrl: cfg.baseUrl,
        model: cfg.model,
        apiKey: cfg.apiKey,
        signal: controller.signal
      })

      if (decision.kind === 'ask') {
        return { kind: 'ask' as const, questions: decision.questions }
      }

      if (hasConflictMarkers(decision.content)) {
        throw new Error(
          'The proposed resolution still contains conflict markers — nothing was changed. Answer its questions or resolve by hand.'
        )
      }
      await writeFile(filePath, restoreEol(decision.content, content), 'utf8')
      await resolveConflict(repoPath, path, 'resolved')
      return {
        kind: 'resolved' as const,
        summary:
          decision.summary.length > 0
            ? decision.summary
            : 'The AI agent merged the conflict.'
      }
    } catch (err) {
      if (
        err instanceof Error &&
        (err.name === 'AbortError' || controller.signal.aborted)
      ) {
        throw new Error('cancelled')
      }
      throw err
    } finally {
      if (mergeControllers.get(key) === controller) {
        mergeControllers.delete(key)
      }
    }
  },
  async cancelAiResolve(repoPath: string, path: string) {
    const key = `${repoPath}\n${path}`
    mergeControllers.get(key)?.abort()
    mergeControllers.delete(key)
  }
}

export function registerIpc(): void {
  for (const channel of Object.keys(handlers) as RequestResponseChannel[]) {
    ipcMain.handle(
      channel,
      async (event, ...args): Promise<IpcResult<unknown>> => {
        if (!isTrustedSender(event.sender.id)) {
          return { ok: false, error: `Untrusted IPC sender for ${channel}` }
        }
        try {
          const fn = handlers[channel] as (...a: unknown[]) => Promise<unknown>
          const data = await fn(...args)
          return { ok: true, data }
        } catch (err) {
          return { ok: false, error: friendlyGitError(err) }
        }
      }
    )
  }
}
