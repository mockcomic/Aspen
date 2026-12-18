import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, describe, expect, it, vi } from 'vitest'

const holder = vi.hoisted(() => ({ dir: '' }))

vi.mock('electron', () => ({
  app: {
    getPath: () => holder.dir,
    on: vi.fn(),
    getName: () => 'Aspen',
    getVersion: () => '0.0.0-test'
  },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (s: string) => Buffer.from(s, 'utf8'),
    decryptString: (b: Buffer) => b.toString('utf8')
  },
  dialog: { showOpenDialog: vi.fn() },
  shell: { openExternal: vi.fn() },
  clipboard: { writeText: vi.fn() },
  ipcMain: { handle: vi.fn() }
}))

type SettingsModule = typeof import('../src/main/settings')

const roots: string[] = []

function freshRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'aspen-settings-'))
  roots.push(dir)
  holder.dir = dir
  return dir
}

async function freshSettings(): Promise<SettingsModule> {
  vi.resetModules()
  return await import('../src/main/settings')
}

function settingsFile(dir: string): string {
  return join(dir, 'aspen-settings.json')
}

afterAll(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true })
})

describe('defaults on a clean userData', () => {
  it('exposes the documented defaults without touching the disk', async () => {
    const dir = freshRoot()
    const settings = await freshSettings()
    const pub = await settings.getPublicSettings()
    expect(pub.theme).toBe('light')
    expect(pub.diffTabSize).toBe(4)
    expect(pub.autoFetchMinutes).toBe(5)
    expect(pub.checkoutStrategy).toBe('ask')
    expect(pub.defaultBranch).toBe('main')
    expect(pub.ai.baseUrl).toBe('https://api.openai.com/v1')
    expect(pub.ai.model).toBe('gpt-4o-mini')
    expect(pub.ai.hasApiKey).toBe(false)
    expect(pub.ai.providers).toEqual([])
    expect(pub.ai.selectedProviderId).toBeNull()
    expect(pub.accounts.hasGitHubClientId).toBe(true)
    expect(pub.accounts.hasGitLabClientId).toBe(false)
    expect(pub.accounts.hasGiteaClientId).toBe(false)
    expect(pub.accounts.hasBitbucketClientId).toBe(false)
    expect(pub.accounts.hasBitbucketClientSecret).toBe(false)
    expect(pub.autoRefresh).toBe(true)
    expect(pub.autoUpdateChecks).toBe(true)
    expect(pub.hintsEnabled).toBe(true)
    expect(pub.notificationsEnabled).toBe(true)
    expect(pub.repositoryIndicators).toBe(true)
    expect(pub.useGitCredentialManager).toBe(true)
    expect(pub.useSystemOpenSsh).toBe(true)
    expect(pub.showCommitLengthWarning).toBe(true)
    expect(pub.commitSpellcheck).toBe(true)
    expect(pub.confirmOverrideWithGeneratedMessage).toBe(true)
    expect(pub.confirmForcePush).toBe(true)
    expect(pub.confirmDiscard).toBe(true)
    expect(pub.confirmRemoveFromDisk).toBe(true)
    expect(pub.alwaysShowWorktrees).toBe(false)
    expect(pub.pushAfterCommit).toBe(false)
    expect(pub.hideWhitespaceInDiff).toBe(false)
    expect(pub.absoluteDates).toBe(false)
    expect(pub.alwaysUseAiForConflicts).toBe(false)
    expect(pub.firstRunSeen).toBe(false)
    expect(pub.thankYouSeen).toBe(false)
    expect(pub.terminalShell).toBe('')
    expect(pub.copilotAppPath).toBe('')
    expect(pub.customEditorPath).toBe('')
    expect(pub.scanFolder).toBe('')
    expect(existsSync(settingsFile(dir))).toBe(false)
  })

  it('falls back to the built-in GitHub client id and empty others', async () => {
    freshRoot()
    const settings = await freshSettings()
    const accounts = await settings.getAccountsConfig()
    expect(accounts.githubClientId).toBe('178c6fc778ccc68e1d6a')
    expect(accounts.gitlabClientId).toBe('')
    expect(accounts.giteaClientId).toBe('')
    expect(accounts.bitbucketClientId).toBe('')
    expect(accounts.bitbucketClientSecret).toBe('')
  })
})

describe('a stored file is merged over the defaults', () => {
  it('sanitizes theme, fetch interval, strategy and junk entries', async () => {
    const dir = freshRoot()
    writeFileSync(
      settingsFile(dir),
      JSON.stringify({
        theme: 'not-a-theme',
        diffTabSize: 8,
        autoFetchMinutes: 7,
        checkoutStrategy: 'bogus',
        alwaysUseAiForConflicts: 'yes',
        ai: { model: 'm1' },
        accounts: { gitlabClientId: ' gl-id ' },
        repositories: [{ id: 'r1', path: join(dir, 'gone'), name: 'gone' }],
        scanDismissed: ['ok', 5, 'also']
      }),
      'utf8'
    )
    const settings = await freshSettings()
    const pub = await settings.getPublicSettings()
    expect(pub.theme).toBe('light')
    expect(pub.diffTabSize).toBe(8)
    expect(pub.autoFetchMinutes).toBe(5)
    expect(pub.checkoutStrategy).toBe('ask')
    expect(pub.alwaysUseAiForConflicts).toBe(false)
    expect(pub.ai.model).toBe('m1')
    expect(pub.ai.baseUrl).toBe('https://api.openai.com/v1')
    expect((await settings.getAccountsConfig()).gitlabClientId).toBe('gl-id')
    const scan = await settings.getScanSettings()
    expect(scan.dismissed).toEqual(['ok', 'also'])
    const repos = await settings.listRepositories()
    expect(repos).toHaveLength(1)
    expect(repos[0].missing).toBe(true)
  })

  it('keeps a valid stored theme and strategy', async () => {
    const dir = freshRoot()
    writeFileSync(
      settingsFile(dir),
      JSON.stringify({ theme: 'dracula', checkoutStrategy: 'carry', autoFetchMinutes: 15 }),
      'utf8'
    )
    const settings = await freshSettings()
    const pub = await settings.getPublicSettings()
    expect(pub.theme).toBe('dracula')
    expect(pub.checkoutStrategy).toBe('carry')
    expect(pub.autoFetchMinutes).toBe(15)
  })

  it('falls back to defaults on a corrupt file and says so', async () => {
    const dir = freshRoot()
    writeFileSync(settingsFile(dir), '{not json', 'utf8')
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const settings = await freshSettings()
      const pub = await settings.getPublicSettings()
      expect(pub.theme).toBe('light')
      expect(errSpy).toHaveBeenCalledWith(
        'Failed to read settings, using defaults:',
        expect.anything()
      )
    } finally {
      errSpy.mockRestore()
    }
  })
})

describe('saveSettings patch semantics', () => {
  it('clamps diffTabSize into 1..8 and rounds', async () => {
    freshRoot()
    const settings = await freshSettings()
    expect((await settings.saveSettings({ diffTabSize: 0 })).diffTabSize).toBe(1)
    expect((await settings.saveSettings({ diffTabSize: 99 })).diffTabSize).toBe(8)
    expect((await settings.saveSettings({ diffTabSize: 4.6 })).diffTabSize).toBe(5)
  })

  it('normalizes defaultBranch, scanFolder and trims text fields', async () => {
    freshRoot()
    const settings = await freshSettings()
    let pub = await settings.saveSettings({ defaultBranch: '   ' })
    expect(pub.defaultBranch).toBe('main')
    pub = await settings.saveSettings({ defaultBranch: ' dev ' })
    expect(pub.defaultBranch).toBe('dev')
    pub = await settings.saveSettings({ scanFolder: '  C:\\scan  ' })
    expect(pub.scanFolder).toBe(join('C:\\scan'))
    pub = await settings.saveSettings({ scanFolder: '   ' })
    expect(pub.scanFolder).toBe('')
    pub = await settings.saveSettings({ terminalShell: '  pwsh  ' })
    expect(pub.terminalShell).toBe('pwsh')
    pub = await settings.saveSettings({ copilotAppPath: '  /tmp/copilot  ' })
    expect(pub.copilotAppPath).toBe('/tmp/copilot')
    pub = await settings.saveSettings({ customEditorPath: '  /tmp/editor  ' })
    expect(pub.customEditorPath).toBe('/tmp/editor')
  })

  it('validates theme, fetch interval and checkout strategy', async () => {
    freshRoot()
    const settings = await freshSettings()
    let pub = await settings.saveSettings({ theme: 'nord' })
    expect(pub.theme).toBe('nord')
    pub = await settings.saveSettings({ theme: 'bogus' as never })
    expect(pub.theme).toBe('nord')
    pub = await settings.saveSettings({ autoFetchMinutes: 7 as never })
    expect(pub.autoFetchMinutes).toBe(5)
    pub = await settings.saveSettings({ autoFetchMinutes: 30 })
    expect(pub.autoFetchMinutes).toBe(30)
    pub = await settings.saveSettings({ checkoutStrategy: 'stash' })
    expect(pub.checkoutStrategy).toBe('stash')
    pub = await settings.saveSettings({ checkoutStrategy: 'carry' })
    expect(pub.checkoutStrategy).toBe('carry')
    pub = await settings.saveSettings({ checkoutStrategy: 'zzz' as never })
    expect(pub.checkoutStrategy).toBe('ask')
  })

  it('normalizes the AI base url and trims the model', async () => {
    freshRoot()
    const settings = await freshSettings()
    let pub = await settings.saveSettings({ ai: { baseUrl: 'https://x.example/v1///' } })
    expect(pub.ai.baseUrl).toBe('https://x.example/v1')
    pub = await settings.saveSettings({ ai: { baseUrl: '' } })
    expect(pub.ai.baseUrl).toBe('https://api.openai.com/v1')
    pub = await settings.saveSettings({ ai: { model: '  m2  ' } })
    expect(pub.ai.model).toBe('m2')
  })

  it('trims account client ids and the bitbucket secret', async () => {
    freshRoot()
    const settings = await freshSettings()
    const pub = await settings.saveSettings({
      accounts: { githubClientId: '  gh  ', bitbucketClientSecret: '  sec  ' }
    })
    expect(pub.accounts.hasGitHubClientId).toBe(true)
    expect(pub.accounts.hasBitbucketClientSecret).toBe(true)
    const cfg = await settings.getAccountsConfig()
    expect(cfg.githubClientId).toBe('gh')
    expect(cfg.bitbucketClientSecret).toBe('sec')
  })

  it('toggles booleans and persists them to disk', async () => {
    const dir = freshRoot()
    const settings = await freshSettings()
    await settings.saveSettings({ autoRefresh: false, hideWhitespaceInDiff: true, theme: 'solarized-light' })
    expect(await settings.isAutoRefreshEnabled()).toBe(false)
    expect(await settings.getDiffHideWhitespace()).toBe(true)
    expect(await settings.getThemeSetting()).toBe('solarized-light')
    const stored = JSON.parse(readFileSync(settingsFile(dir), 'utf8')) as {
      autoRefresh: boolean
      theme: string
    }
    expect(stored.autoRefresh).toBe(false)
    expect(stored.theme).toBe('solarized-light')
  })
})

describe('AI key and provider secrets', () => {
  it('stores the legacy API key and reports it as present', async () => {
    freshRoot()
    const settings = await freshSettings()
    await settings.saveSettings({ ai: { apiKey: 'sk-1' } })
    expect(await settings.readApiKey()).toBe('sk-1')
    expect((await settings.getPublicSettings()).ai.hasApiKey).toBe(true)
    await settings.saveSettings({ ai: { apiKey: '   ' } })
    expect(await settings.readApiKey()).toBeNull()
    expect((await settings.getPublicSettings()).ai.hasApiKey).toBe(false)
  })

  it('writes provider keys, drops removed ones and resolves the selected provider', async () => {
    freshRoot()
    const settings = await freshSettings()
    await settings.saveSettings({
      ai: {
        providers: [
          { id: 'p1', label: 'P One', baseUrl: 'https://p1/v1', model: 'm-one', key: 'k1' },
          { id: 'p2', label: 'P Two', baseUrl: 'https://p2/v1', model: 'm-two', key: null }
        ],
        selectedProviderId: 'p1'
      }
    })
    let pub = await settings.getPublicSettings()
    expect(pub.ai.providers).toHaveLength(2)
    expect(pub.ai.providers[0].hasKey).toBe(true)
    expect(pub.ai.providers[1].hasKey).toBe(false)
    let cfg = await settings.getAiConfig()
    expect(cfg.baseUrl).toBe('https://p1/v1')
    expect(cfg.model).toBe('m-one')
    expect(cfg.apiKey).toBe('k1')
    await settings.saveSettings({
      ai: {
        providers: [{ id: 'p2', label: 'P Two', baseUrl: 'https://p2/v1', model: 'm-two', key: 'k2' }]
      }
    })
    pub = await settings.getPublicSettings()
    expect(pub.ai.providers).toHaveLength(1)
    expect(pub.ai.selectedProviderId).toBeNull()
    cfg = await settings.getAiConfig()
    expect(cfg.baseUrl).toBe('https://api.openai.com/v1')
    expect(cfg.apiKey).toBeNull()
  })

  it('falls back to the legacy base when no provider is selected', async () => {
    freshRoot()
    const settings = await freshSettings()
    await settings.saveSettings({ ai: { baseUrl: 'https://legacy/v1', model: 'lg', apiKey: 'k-lg' } })
    const cfg = await settings.getAiConfig()
    expect(cfg.baseUrl).toBe('https://legacy/v1')
    expect(cfg.model).toBe('lg')
    expect(cfg.apiKey).toBe('k-lg')
  })
})

describe('secret files', () => {
  it('round-trips a value, treats blank as absent and survives missing files', async () => {
    const dir = freshRoot()
    const settings = await freshSettings()
    const secret = join(dir, 'sec.bin')
    expect(await settings.readSecretFile(secret)).toBeNull()
    await settings.writeSecretFile(secret, 'value')
    expect(readFileSync(secret, 'utf8')).toBe('value')
    expect(await settings.readSecretFile(secret)).toBe('value')
    await settings.writeSecretFile(secret, '   ')
    expect(await settings.readSecretFile(secret)).toBeNull()
  })
})

describe('repository management', () => {
  it('adds, dedupes and flags missing folders', async () => {
    const dir = freshRoot()
    const settings = await freshSettings()
    const real = mkdtempSync(join(dir, 'repo-'))
    const added = await settings.addRepository(real)
    expect(added.path).toBe(join(real))
    expect(added.name).toBe(real.split(/[\\/]/).pop())
    expect(added.id).toMatch(/[0-9a-f-]{36}/)
    const again = await settings.addRepository(real)
    expect(again.id).toBe(added.id)
    const ghost = await settings.addRepository(join(dir, 'ghost'))
    const listed = await settings.listRepositories()
    expect(listed).toHaveLength(2)
    expect(listed.find(r => r.id === added.id)?.missing).toBe(false)
    expect(listed.find(r => r.id === ghost.id)?.missing).toBe(true)
  })

  it('undismisses a path when it is added back', async () => {
    const dir = freshRoot()
    const settings = await freshSettings()
    const real = mkdtempSync(join(dir, 'repo-'))
    await settings.rememberScanDismissals([real])
    expect((await settings.getScanSettings()).dismissed).toHaveLength(1)
    await settings.addRepository(real)
    expect((await settings.getScanSettings()).dismissed).toHaveLength(0)
  })

  it('dedupes dismissal keys by normalized path', async () => {
    freshRoot()
    const settings = await freshSettings()
    await settings.rememberScanDismissals(['C:\\A\\b'])
    await settings.rememberScanDismissals(['c:/a/b/'])
    const dismissed = (await settings.getScanSettings()).dismissed
    expect(dismissed).toHaveLength(process.platform === 'linux' ? 2 : 1)
  })

  it('removes repositories by id and ignores unknown ids', async () => {
    const dir = freshRoot()
    const settings = await freshSettings()
    const a = await settings.addRepository(mkdtempSync(join(dir, 'a-')))
    const b = await settings.addRepository(mkdtempSync(join(dir, 'b-')))
    expect(await settings.removeRepositoriesByIds(['nope'])).toEqual([])
    const removed = await settings.removeRepositoriesByIds([a.id, b.id])
    expect(removed.map(r => r.id).sort()).toEqual([a.id, b.id].sort())
    expect(await settings.listRepositories()).toEqual([])
  })

  it('sets, clears and rejects aliases', async () => {
    const dir = freshRoot()
    const settings = await freshSettings()
    const repo = await settings.addRepository(mkdtempSync(join(dir, 'repo-')))
    const aliased = await settings.setRepositoryAlias(repo.id, '  my alias  ')
    expect(aliased?.alias).toBe('my alias')
    const cleared = await settings.setRepositoryAlias(repo.id, '   ')
    expect(cleared?.alias).toBeUndefined()
    expect(await settings.setRepositoryAlias('unknown', 'x')).toBeNull()
  })

  it('relocates a repository folder and keeps its alias', async () => {
    const dir = freshRoot()
    const settings = await freshSettings()
    const source = mkdtempSync(join(dir, 'source-'))
    const repo = await settings.addRepository(source)
    await settings.setRepositoryAlias(repo.id, 'kept')
    const target = join(dir, 'moved', 'target')
    mkdirSync(join(dir, 'moved'), { recursive: true })
    const moved = await settings.relocateRepository(repo.id, target)
    expect(moved.path).toBe(join(target))
    expect(moved.name).toBe('target')
    expect(moved.alias).toBe('kept')
    expect(existsSync(source)).toBe(false)
    expect(existsSync(target)).toBe(true)
  })

  it('refuses to relocate on every bad input', async () => {
    const dir = freshRoot()
    const settings = await freshSettings()
    const source = mkdtempSync(join(dir, 'source-'))
    const repo = await settings.addRepository(source)
    const occupied = mkdtempSync(join(dir, 'occupied-'))
    await expect(settings.relocateRepository('unknown', join(dir, 'x'))).rejects.toThrow(/not found/i)
    await expect(settings.relocateRepository(repo.id, '   ')).rejects.toThrow(/new folder path/i)
    await expect(settings.relocateRepository(repo.id, occupied)).rejects.toThrow(/already exists/i)
    rmSync(source, { recursive: true, force: true })
    await expect(settings.relocateRepository(repo.id, join(dir, 'x'))).rejects.toThrow(/missing/i)
  })
})

describe('getters and scan settings', () => {
  it('reflects patches through the small getters', async () => {
    freshRoot()
    const settings = await freshSettings()
    await settings.saveSettings({ autoUpdateChecks: false })
    expect(await settings.isAutoUpdateChecksEnabled()).toBe(false)
  })

  it('hands out a copy of the dismissed list', async () => {
    freshRoot()
    const settings = await freshSettings()
    await settings.rememberScanDismissals(['C:\\scan\\one'])
    const first = await settings.getScanSettings()
    first.dismissed.push('C:\\scan\\two')
    const second = await settings.getScanSettings()
    expect(second.dismissed).toEqual(['C:\\scan\\one'])
  })

  it('forgets dismissals by normalized key', async () => {
    freshRoot()
    const settings = await freshSettings()
    await settings.rememberScanDismissals(['C:\\A\\b', 'C:\\A\\c'])
    await settings.forgetScanDismissals(['c:/a/b'])
    const dismissed = (await settings.getScanSettings()).dismissed
    expect(dismissed).toHaveLength(process.platform === 'linux' ? 2 : 1)
    if (process.platform !== 'linux') expect(dismissed[0]).toBe('C:\\A\\c')
  })
})