import { randomUUID } from 'crypto'
import { existsSync, renameSync } from 'fs'
import { mkdir, readFile, writeFile } from 'fs/promises'
import { basename, join } from 'path'
import { app, safeStorage } from 'electron'
import type { ThemeId } from '../shared/themes'
import { isThemeId } from '../shared/themes'
import type { AutoFetchMinutes } from '../shared/auto-fetch'
import type { CheckoutStrategy } from '../shared/checkout'
import {
  DEFAULT_AUTO_FETCH_MINUTES,
  isAutoFetchMinutes,
  sanitizeAutoFetchMinutes
} from '../shared/auto-fetch'
import { pathKey } from './repo-scan-plan'
import type {
  ManagedRepository,
  PublicSettings,
  Repository,
  SettingsPatch
} from '../shared/models'
import {
  DEFAULT_GITHUB_CLIENT_ID,
  DEFAULT_GITLAB_CLIENT_ID,
  DEFAULT_GITEA_CLIENT_ID,
  DEFAULT_BITBUCKET_CLIENT_ID,
  DEFAULT_BITBUCKET_CLIENT_SECRET
} from './providers/config'
import {
  planProviderKeyWrites,
  resolveAiProviderBase,
  type AiProviderRecord
} from '../shared/ai-providers'

interface StoredSettings {
  repositories: Repository[]
  ai: {
    baseUrl: string
    model: string
    customInstructions: string
    providers: AiProviderRecord[]
    selectedProviderId: string | null
  }
  accounts: {
    githubClientId: string
    gitlabClientId: string
    giteaClientId: string
    bitbucketClientId: string
    bitbucketClientSecret: string
  }
  confirmOverrideWithGeneratedMessage: boolean
  autoRefresh: boolean
  autoFetchMinutes: AutoFetchMinutes
  theme: ThemeId
  scanFolder: string
  scanDismissed: string[]
  hintsEnabled: boolean
  autoUpdateChecks: boolean
  alwaysShowWorktrees: boolean
  pushAfterCommit: boolean
  showCommitLengthWarning: boolean
  commitSpellcheck: boolean
  hideWhitespaceInDiff: boolean
  diffTabSize: number
  absoluteDates: boolean
  notificationsEnabled: boolean
  repositoryIndicators: boolean
  useGitCredentialManager: boolean
  useSystemOpenSsh: boolean
  firstRunSeen: boolean
  confirmForcePush: boolean
  confirmDiscard: boolean
  confirmRemoveFromDisk: boolean
  defaultBranch: string
  terminalShell: string
  alwaysUseAiForConflicts: boolean
  copilotAppPath: string
  customEditorPath: string
  thankYouSeen: boolean
  checkoutStrategy: CheckoutStrategy
}

const DEFAULTS: StoredSettings = {
  repositories: [],
  ai: {
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    customInstructions: '',
    providers: [],
    selectedProviderId: null
  },
  accounts: {
    githubClientId: DEFAULT_GITHUB_CLIENT_ID,
    gitlabClientId: DEFAULT_GITLAB_CLIENT_ID,
    giteaClientId: DEFAULT_GITEA_CLIENT_ID,
    bitbucketClientId: DEFAULT_BITBUCKET_CLIENT_ID,
    bitbucketClientSecret: DEFAULT_BITBUCKET_CLIENT_SECRET
  },
  confirmOverrideWithGeneratedMessage: true,
  autoRefresh: true,
  autoFetchMinutes: DEFAULT_AUTO_FETCH_MINUTES,
  theme: 'light',
  hintsEnabled: true,
  autoUpdateChecks: true,
  alwaysShowWorktrees: false,
  pushAfterCommit: false,
  showCommitLengthWarning: true,
  commitSpellcheck: true,
  hideWhitespaceInDiff: false,
  diffTabSize: 4,
  absoluteDates: false,
  notificationsEnabled: true,
  repositoryIndicators: true,
  useGitCredentialManager: true,
  useSystemOpenSsh: true,
  firstRunSeen: false,
  confirmForcePush: true,
  confirmDiscard: true,
  confirmRemoveFromDisk: true,
  defaultBranch: 'main',
  terminalShell: '',
  alwaysUseAiForConflicts: false,
  copilotAppPath: '',
  customEditorPath: '',
  thankYouSeen: false,
  checkoutStrategy: 'ask',
  scanFolder: '',
  scanDismissed: []
}

let cached: StoredSettings | null = null

function settingsPath(): string {
  return join(app.getPath('userData'), 'aspen-settings.json')
}

function apiKeyPath(): string {
  return join(app.getPath('userData'), 'ai-api-key.bin')
}

function aiProviderKeyPath(id: string): string {
  const safe = id.replace(/[^A-Za-z0-9._-]/g, '-')
  return join(app.getPath('userData'), `ai-provider-${safe}.bin`)
}

async function load(): Promise<StoredSettings> {
  if (cached !== null) return cached
  try {
    if (existsSync(settingsPath())) {
      const raw = await readFile(settingsPath(), 'utf8')
      const parsed = JSON.parse(raw) as Partial<StoredSettings>
      cached = {
        ...DEFAULTS,
        ...parsed,
        ai: { ...DEFAULTS.ai, ...(parsed.ai ?? {}) },
        accounts: { ...DEFAULTS.accounts, ...(parsed.accounts ?? {}) },
        repositories: Array.isArray(parsed.repositories)
          ? parsed.repositories
          : [],
        scanDismissed: Array.isArray(parsed.scanDismissed)
          ? parsed.scanDismissed.filter(x => typeof x === 'string')
          : []
      }
      if (!isThemeId(cached.theme)) cached.theme = DEFAULTS.theme
      cached.autoFetchMinutes = sanitizeAutoFetchMinutes(
        cached.autoFetchMinutes
      )
      if (!Array.isArray(cached.ai.providers)) cached.ai.providers = []
      if (typeof cached.alwaysUseAiForConflicts !== 'boolean') {
        cached.alwaysUseAiForConflicts = false
      }
      if (
        cached.checkoutStrategy !== 'stash' &&
        cached.checkoutStrategy !== 'carry'
      ) {
        cached.checkoutStrategy = 'ask'
      }
      return cached
    }
  } catch (err) {
    console.error('Failed to read settings, using defaults:', err)
  }
  cached = {
    ...DEFAULTS,
    ai: { ...DEFAULTS.ai },
    accounts: { ...DEFAULTS.accounts },
    repositories: []
  }
  return cached
}

async function persist(): Promise<void> {
  if (cached === null) return
  await mkdir(app.getPath('userData'), { recursive: true })
  await writeFile(settingsPath(), JSON.stringify(cached, null, 2), 'utf8')
}

export async function getPublicSettings(): Promise<PublicSettings> {
  const s = await load()
  const ids = effectiveClientIds(s)
  return {
    ai: {
      baseUrl: s.ai.baseUrl,
      model: s.ai.model,
      customInstructions: s.ai.customInstructions,
      hasApiKey: (await readApiKey()) !== null,
      providers: await Promise.all(
        s.ai.providers.map(async p => ({
          id: p.id,
          label: p.label,
          baseUrl: p.baseUrl,
          model: p.model,
          hasKey: (await readSecretFile(aiProviderKeyPath(p.id))) !== null
        }))
      ),
      selectedProviderId: s.ai.selectedProviderId
    },
    accounts: {
      hasGitHubClientId: ids.github.length > 0,
      hasGitLabClientId: ids.gitlab.length > 0,
      hasGiteaClientId: ids.gitea.length > 0,
      hasBitbucketClientId: ids.bitbucket.length > 0,
      hasBitbucketClientSecret: s.accounts.bitbucketClientSecret.trim().length > 0
    },
    confirmOverrideWithGeneratedMessage: s.confirmOverrideWithGeneratedMessage,
    autoRefresh: s.autoRefresh,
    autoFetchMinutes: s.autoFetchMinutes,
    theme: s.theme,
    hintsEnabled: s.hintsEnabled,
    autoUpdateChecks: s.autoUpdateChecks,
    alwaysShowWorktrees: s.alwaysShowWorktrees,
    pushAfterCommit: s.pushAfterCommit,
    showCommitLengthWarning: s.showCommitLengthWarning,
    commitSpellcheck: s.commitSpellcheck,
    hideWhitespaceInDiff: s.hideWhitespaceInDiff,
    diffTabSize: s.diffTabSize,
    absoluteDates: s.absoluteDates,
    notificationsEnabled: s.notificationsEnabled,
    repositoryIndicators: s.repositoryIndicators,
    useGitCredentialManager: s.useGitCredentialManager,
    useSystemOpenSsh: s.useSystemOpenSsh,
    firstRunSeen: s.firstRunSeen,
    confirmForcePush: s.confirmForcePush,
    confirmDiscard: s.confirmDiscard,
    confirmRemoveFromDisk: s.confirmRemoveFromDisk,
    defaultBranch: s.defaultBranch,
    terminalShell: s.terminalShell,
    alwaysUseAiForConflicts: s.alwaysUseAiForConflicts,
    copilotAppPath: s.copilotAppPath,
    customEditorPath: s.customEditorPath,
    thankYouSeen: s.thankYouSeen,
    checkoutStrategy: s.checkoutStrategy,
    scanFolder: s.scanFolder
  }
}

export async function getAccountsConfig(): Promise<{
  githubClientId: string
  gitlabClientId: string
  giteaClientId: string
  bitbucketClientId: string
  bitbucketClientSecret: string
}> {
  const s = await load()
  const ids = effectiveClientIds(s)
  return {
    githubClientId: ids.github,
    gitlabClientId: ids.gitlab,
    giteaClientId: ids.gitea,
    bitbucketClientId: ids.bitbucket,
    bitbucketClientSecret: s.accounts.bitbucketClientSecret.trim()
  }
}

function effectiveClientIds(s: StoredSettings): {
  github: string
  gitlab: string
  gitea: string
  bitbucket: string
} {
  return {
    github: s.accounts.githubClientId.trim() || DEFAULT_GITHUB_CLIENT_ID,
    gitlab: s.accounts.gitlabClientId.trim() || DEFAULT_GITLAB_CLIENT_ID,
    gitea: s.accounts.giteaClientId.trim() || DEFAULT_GITEA_CLIENT_ID,
    bitbucket: s.accounts.bitbucketClientId.trim() || DEFAULT_BITBUCKET_CLIENT_ID
  }
}

export async function saveSettings(patch: SettingsPatch): Promise<PublicSettings> {
  const s = await load()
  if (patch.ai !== undefined) {
    if (patch.ai.baseUrl !== undefined) s.ai.baseUrl = normalizeBaseUrl(patch.ai.baseUrl)
    if (patch.ai.model !== undefined) s.ai.model = patch.ai.model.trim()
    if (patch.ai.customInstructions !== undefined) {
      s.ai.customInstructions = patch.ai.customInstructions
    }
    if (patch.ai.apiKey !== undefined) {
      await writeApiKey(patch.ai.apiKey)
    }
    if (patch.ai.providers !== undefined) {
      const plan = planProviderKeyWrites(s.ai.providers, patch.ai.providers)
      for (const write of plan.keyWrites) {
        await writeSecretFile(aiProviderKeyPath(write.id), write.key)
      }
      for (const removal of plan.keyRemovals) {
        await writeSecretFile(aiProviderKeyPath(removal), '').catch(
          () => undefined
        )
      }
      s.ai.providers = plan.records
      if (
        s.ai.selectedProviderId !== null &&
        !plan.records.some(p => p.id === s.ai.selectedProviderId)
      ) {
        s.ai.selectedProviderId = null
      }
    }
    if (patch.ai.selectedProviderId !== undefined) {
      s.ai.selectedProviderId = patch.ai.selectedProviderId
    }
  }
  if (patch.accounts !== undefined) {
    if (patch.accounts.githubClientId !== undefined) {
      s.accounts.githubClientId = patch.accounts.githubClientId.trim()
    }
    if (patch.accounts.gitlabClientId !== undefined) {
      s.accounts.gitlabClientId = patch.accounts.gitlabClientId.trim()
    }
    if (patch.accounts.giteaClientId !== undefined) {
      s.accounts.giteaClientId = patch.accounts.giteaClientId.trim()
    }
    if (patch.accounts.bitbucketClientId !== undefined) {
      s.accounts.bitbucketClientId = patch.accounts.bitbucketClientId.trim()
    }
    if (patch.accounts.bitbucketClientSecret !== undefined) {
      s.accounts.bitbucketClientSecret = patch.accounts.bitbucketClientSecret.trim()
    }
  }
  if (patch.confirmOverrideWithGeneratedMessage !== undefined) {
    s.confirmOverrideWithGeneratedMessage =
      patch.confirmOverrideWithGeneratedMessage
  }
  if (patch.autoRefresh !== undefined) s.autoRefresh = patch.autoRefresh
  if (isAutoFetchMinutes(patch.autoFetchMinutes)) {
    s.autoFetchMinutes = patch.autoFetchMinutes
  }
  if (patch.scanFolder !== undefined) {
    const trimmed = patch.scanFolder.trim()
    s.scanFolder = trimmed.length === 0 ? '' : join(trimmed)
  }
  if (patch.hintsEnabled !== undefined) s.hintsEnabled = patch.hintsEnabled
  if (patch.alwaysShowWorktrees !== undefined) {
    s.alwaysShowWorktrees = patch.alwaysShowWorktrees
  }
  if (patch.pushAfterCommit !== undefined) {
    s.pushAfterCommit = patch.pushAfterCommit
  }
  if (patch.showCommitLengthWarning !== undefined) {
    s.showCommitLengthWarning = patch.showCommitLengthWarning
  }
  if (patch.commitSpellcheck !== undefined) {
    s.commitSpellcheck = patch.commitSpellcheck
  }
  if (patch.hideWhitespaceInDiff !== undefined) {
    s.hideWhitespaceInDiff = patch.hideWhitespaceInDiff
  }
  if (patch.diffTabSize !== undefined) {
    s.diffTabSize = Math.min(8, Math.max(1, Math.round(patch.diffTabSize)))
  }
  if (patch.absoluteDates !== undefined) {
    s.absoluteDates = patch.absoluteDates
  }
  if (patch.notificationsEnabled !== undefined) {
    s.notificationsEnabled = patch.notificationsEnabled
  }
  if (patch.repositoryIndicators !== undefined) {
    s.repositoryIndicators = patch.repositoryIndicators
  }
  if (patch.useGitCredentialManager !== undefined) {
    s.useGitCredentialManager = patch.useGitCredentialManager
  }
  if (patch.useSystemOpenSsh !== undefined) {
    s.useSystemOpenSsh = patch.useSystemOpenSsh
  }
  if (patch.firstRunSeen !== undefined) {
    s.firstRunSeen = patch.firstRunSeen
  }
  if (patch.confirmForcePush !== undefined) {
    s.confirmForcePush = patch.confirmForcePush
  }
  if (patch.confirmDiscard !== undefined) {
    s.confirmDiscard = patch.confirmDiscard
  }
  if (patch.confirmRemoveFromDisk !== undefined) {
    s.confirmRemoveFromDisk = patch.confirmRemoveFromDisk
  }
  if (patch.defaultBranch !== undefined) {
    s.defaultBranch = patch.defaultBranch.trim().length > 0 ? patch.defaultBranch.trim() : 'main'
  }
  if (patch.terminalShell !== undefined) {
    s.terminalShell = patch.terminalShell.trim()
  }
  if (patch.alwaysUseAiForConflicts !== undefined) {
    s.alwaysUseAiForConflicts = patch.alwaysUseAiForConflicts
  }
  if (patch.copilotAppPath !== undefined) {
    s.copilotAppPath = patch.copilotAppPath.trim()
  }
  if (patch.customEditorPath !== undefined) {
    s.customEditorPath = patch.customEditorPath.trim()
  }
  if (patch.thankYouSeen !== undefined) {
    s.thankYouSeen = patch.thankYouSeen
  }
  if (patch.checkoutStrategy !== undefined) {
    s.checkoutStrategy =
      patch.checkoutStrategy === 'stash'
        ? 'stash'
        : patch.checkoutStrategy === 'carry'
          ? 'carry'
          : 'ask'
  }
  if (patch.autoUpdateChecks !== undefined) {
    s.autoUpdateChecks = patch.autoUpdateChecks
  }
  if (patch.theme !== undefined && isThemeId(patch.theme)) s.theme = patch.theme
  await persist()
  return getPublicSettings()
}

function normalizeBaseUrl(raw: string): string {
  let url = raw.trim()
  if (url.length === 0) url = DEFAULTS.ai.baseUrl
  url = url.replace(/\/+$/, '')
  return url
}

export async function listRepositories(): Promise<ManagedRepository[]> {
  const s = await load()
  return s.repositories.map(r => ({ ...r, missing: !existsSync(r.path) }))
}

export async function addRepository(path: string): Promise<Repository> {
  const s = await load()
  const normalized = join(path)
  const key = pathKey(normalized)
  const wasDismissed = s.scanDismissed.some(d => pathKey(d) === key)
  if (wasDismissed) {
    s.scanDismissed = s.scanDismissed.filter(d => pathKey(d) !== key)
  }
  const existing = s.repositories.find(r => r.path === normalized)
  if (existing !== undefined) {
    if (wasDismissed) await persist()
    return existing
  }
  const repo: Repository = {
    id: randomUUID(),
    path: normalized,
    name: basename(normalized)
  }
  s.repositories.push(repo)
  await persist()
  return repo
}

export async function removeRepositoriesByIds(
  ids: ReadonlyArray<string>
): Promise<Repository[]> {
  const s = await load()
  const idSet = new Set(ids)
  const removed = s.repositories.filter(r => idSet.has(r.id))
  if (removed.length === 0) return []
  s.repositories = s.repositories.filter(r => !idSet.has(r.id))
  await persist()
  return removed
}

export async function setRepositoryAlias(
  id: string,
  alias: string
): Promise<Repository | null> {
  const s = await load()
  const repo = s.repositories.find(r => r.id === id)
  if (repo === undefined) return null
  const trimmed = alias.trim()
  const updated: Repository =
    trimmed.length > 0
      ? { ...repo, alias: trimmed }
      : { ...repo, alias: undefined }
  s.repositories = s.repositories.map(r => (r.id === id ? updated : r))
  await persist()
  return updated
}

export async function relocateRepository(
  id: string,
  newPath: string
): Promise<Repository> {
  const s = await load()
  const repo = s.repositories.find(r => r.id === id)
  if (repo === undefined) throw new Error('Repository not found.')
  const trimmed = newPath.trim()
  if (trimmed.length === 0) throw new Error('Enter the new folder path.')
  const target = join(trimmed)
  if (existsSync(target)) {
    throw new Error('That folder already exists — choose an empty destination.')
  }
  if (!existsSync(repo.path)) {
    throw new Error(
      'The repository folder is missing, so it cannot be moved.'
    )
  }
  try {
    renameSync(repo.path, target)
  } catch (err) {
    throw new Error(
      `Could not move the folder: ${err instanceof Error ? err.message : String(err)}`
    )
  }
  const updated: Repository = {
    ...repo,
    path: target,
    name: basename(target),
    alias: repo.alias
  }
  s.repositories = s.repositories.map(r => (r.id === id ? updated : r))
  await persist()
  return updated
}

export async function getScanSettings(): Promise<{
  folder: string
  dismissed: string[]
}> {
  const s = await load()
  return { folder: s.scanFolder, dismissed: [...s.scanDismissed] }
}

export async function rememberScanDismissals(
  paths: ReadonlyArray<string>
): Promise<void> {
  const s = await load()
  const keys = new Set(s.scanDismissed.map(d => pathKey(d)))
  let changed = false
  for (const p of paths) {
    if (keys.has(pathKey(p))) continue
    s.scanDismissed.push(p)
    keys.add(pathKey(p))
    changed = true
  }
  if (changed) await persist()
}

export async function forgetScanDismissals(
  keys: ReadonlyArray<string>
): Promise<void> {
  const s = await load()
  const drop = new Set(keys)
  const next = s.scanDismissed.filter(d => !drop.has(pathKey(d)))
  if (next.length === s.scanDismissed.length) return
  s.scanDismissed = next
  await persist()
}

export async function getThemeSetting(): Promise<ThemeId> {
  return (await load()).theme
}

export async function isAutoRefreshEnabled(): Promise<boolean> {
  return (await load()).autoRefresh
}

export async function isAutoUpdateChecksEnabled(): Promise<boolean> {
  return (await load()).autoUpdateChecks
}

export async function getDiffHideWhitespace(): Promise<boolean> {
  return (await load()).hideWhitespaceInDiff
}

export async function readSecretFile(path: string): Promise<string | null> {
  try {
    if (!existsSync(path)) return null
    const buf = await readFile(path)
    if (buf.length === 0) return null
    const value = safeStorage.isEncryptionAvailable()
      ? safeStorage.decryptString(buf)
      : buf.toString('utf8')
    return value.length > 0 ? value : null
  } catch {
    return null
  }
}

export async function writeSecretFile(
  path: string,
  value: string
): Promise<void> {
  const trimmed = value.trim()
  if (trimmed.length === 0) {
    await writeFile(path, Buffer.alloc(0), { flag: 'w', mode: 0o600 }).catch(
      () => undefined
    )
    return
  }
  const buf = safeStorage.isEncryptionAvailable()
    ? safeStorage.encryptString(trimmed)
    : Buffer.from(trimmed, 'utf8')
  await mkdir(app.getPath('userData'), { recursive: true })
  await writeFile(path, buf, { mode: 0o600 })
}

export async function readApiKey(): Promise<string | null> {
  return readSecretFile(apiKeyPath())
}

async function writeApiKey(value: string): Promise<void> {
  await writeSecretFile(apiKeyPath(), value)
}

export async function getAiConfig(): Promise<{
  baseUrl: string
  model: string
  customInstructions: string
  apiKey: string | null
}> {
  const s = await load()
  const provider = resolveAiProviderBase(
    s.ai.providers,
    s.ai.selectedProviderId
  )
  if (provider !== null) {
    return {
      baseUrl: provider.baseUrl,
      model: provider.model,
      customInstructions: s.ai.customInstructions,
      apiKey: await readSecretFile(aiProviderKeyPath(provider.id))
    }
  }
  return {
    baseUrl: s.ai.baseUrl,
    model: s.ai.model,
    customInstructions: s.ai.customInstructions,
    apiKey: await readApiKey()
  }
}
