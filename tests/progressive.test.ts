import { describe, expect, it } from 'vitest'
import {
  aiLooksUnconfigured,
  firstRunStep,
  outboxEarned,
  showStagedBadges,
  syncVerb,
  unpushedStory
} from '../src/renderer/src/progressive'
import type {
  FileStatus,
  PublicSettings,
  RepositoryStatus
} from '../src/shared/models'

function file(patch: Partial<FileStatus> = {}): FileStatus {
  return {
    path: 'a.txt',
    indexCode: 'M',
    worktreeCode: 'M',
    kind: 'modified',
    staged: false,
    hasWorktreeChanges: true,
    untracked: false,
    ...patch
  }
}

function status(patch: Partial<RepositoryStatus> = {}): RepositoryStatus {
  return {
    branch: 'main',
    oid: 'deadbeef',
    upstream: 'origin/main',
    ahead: 0,
    behind: 0,
    detached: false,
    files: [],
    conflictCount: 0,
    inProgress: {
      merge: false,
      rebase: false,
      cherryPick: false,
      revert: false
    },
    ...patch
  }
}

function settings(
  patch: Partial<PublicSettings['ai']> = {},
  hasApiKey = false
): PublicSettings {
  return {
    ai: {
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      customInstructions: '',
      hasApiKey,
      providers: [],
      selectedProviderId: null,
      ...patch
    },
    accounts: {
      hasGitHubClientId: false,
      hasGitLabClientId: false,
      hasGiteaClientId: false,
      hasBitbucketClientId: false,
      hasBitbucketClientSecret: false
    },
    confirmOverrideWithGeneratedMessage: true,
    autoRefresh: true,
    autoFetchMinutes: 5,
    scanFolder: '',
    theme: 'system',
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
    firstRunSeen: true,
    confirmForcePush: true,
    confirmDiscard: true,
    confirmRemoveFromDisk: true,
    defaultBranch: 'main',
    terminalShell: '',
    alwaysUseAiForConflicts: false,
    copilotAppPath: '',
    customEditorPath: '',
    thankYouSeen: false,
    checkoutStrategy: 'ask'
  }
}

describe('syncVerb', () => {
  it('is fetch before any status has loaded', () => {
    expect(syncVerb(null)).toBe('fetch')
  })

  it('the rejected-push flag converts the verb even before status knows', () => {
    expect(syncVerb(status(), true)).toBe('sync')
    expect(syncVerb(status({ behind: 3 }), true)).toBe('sync')
    expect(syncVerb(null, true)).toBe('fetch')
    expect(syncVerb(status({ behind: 3 }))).toBe('pull')
  })

  it('a diverged branch earns the compound Pull & Push verb', () => {
    expect(syncVerb(status({ behind: 2, ahead: 1 }))).toBe('sync')
  })

  it('catches up when behind with nothing to send', () => {
    expect(syncVerb(status({ behind: 2 }))).toBe('pull')
  })

  it('publishes local work when ahead', () => {
    expect(syncVerb(status({ ahead: 1 }))).toBe('push')
  })

  it('offers push for a branch without an upstream even at 0/0', () => {
    expect(syncVerb(status({ upstream: undefined }))).toBe('push')
  })

  it('settles on fetch when everything is in sync', () => {
    expect(syncVerb(status())).toBe('fetch')
  })

  it('pushes a branch whose upstream was deleted on the remote', () => {
    expect(syncVerb(status({ upstreamGone: true }))).toBe('push')
    expect(syncVerb(status({ upstreamGone: true }), true)).toBe('push')
    expect(
      syncVerb(status({ upstreamGone: true, behind: 2, ahead: 1 }))
    ).toBe('push')
  })
})

describe('showStagedBadges', () => {
  it('hides badges while nothing is staged', () => {
    expect(showStagedBadges(status({ files: [file(), file({ untracked: true })] }))).toBe(false)
    expect(showStagedBadges(null)).toBe(false)
  })

  it('shows badges as soon as the staging area holds anything', () => {
    expect(
      showStagedBadges(status({ files: [file(), file({ path: 'b.txt', staged: true })] }))
    ).toBe(true)
  })
})

describe('aiLooksUnconfigured', () => {
  it('treats the compiled OpenAI default without a key as unconfigured', () => {
    expect(aiLooksUnconfigured(settings())).toBe(true)
    expect(aiLooksUnconfigured(settings({}, true))).toBe(false)
  })

  it('treats a keyless custom endpoint (local server) as configured', () => {
    expect(
      aiLooksUnconfigured(settings({ baseUrl: 'http://localhost:11434/v1' }))
    ).toBe(false)
  })

  it('treats an emptied Base URL as unconfigured', () => {
    expect(aiLooksUnconfigured(settings({ baseUrl: '  ' }))).toBe(true)
  })

  it('is not opinionated before settings have loaded', () => {
    expect(aiLooksUnconfigured(null)).toBe(false)
  })

  it('treats a complete BYOK provider as configured despite untouched legacy fields', () => {
    const s = settings(
      {
        providers: [
          {
            id: 'p1',
            label: 'Local gateway',
            baseUrl: 'http://100.78.46.114:8443/v1',
            model: 'pennyroyal',
            hasKey: true
          }
        ],
        selectedProviderId: 'p1'
      },
      false
    )
    expect(aiLooksUnconfigured(s)).toBe(false)
  })

  it('treats a selected provider without a key as unconfigured', () => {
    const s = settings(
      {
        providers: [
          { id: 'p1', label: 'Local', baseUrl: 'http://x/v1', model: 'm', hasKey: false }
        ],
        selectedProviderId: 'p1'
      },
      true
    )
    expect(aiLooksUnconfigured(s)).toBe(true)
  })

  it('treats a selected provider with a blank model or base URL as unconfigured', () => {
    const blankModel = settings({
      providers: [
        { id: 'p1', label: 'Local', baseUrl: 'http://x/v1', model: '  ', hasKey: true }
      ],
      selectedProviderId: 'p1'
    })
    const blankBase = settings({
      providers: [
        { id: 'p1', label: 'Local', baseUrl: ' ', model: 'm', hasKey: true }
      ],
      selectedProviderId: 'p1'
    })
    expect(aiLooksUnconfigured(blankModel)).toBe(true)
    expect(aiLooksUnconfigured(blankBase)).toBe(true)
  })

  it('falls back to the legacy rules when the selected provider id is stale', () => {
    const s = settings(
      { providers: [], selectedProviderId: 'gone', baseUrl: 'http://localhost:11434/v1' },
      false
    )
    expect(aiLooksUnconfigured(s)).toBe(false)
  })
})

describe('outboxEarned', () => {
  it('appears when a live upstream has commits to receive', () => {
    expect(outboxEarned(status({ ahead: 2 }), true)).toBe(true)
    expect(outboxEarned(status({ ahead: 0, behind: 6 }), true)).toBe(false)
    expect(outboxEarned(status(), true)).toBe(false)
  })

  it('appears for an unpublished branch on a repo with a remote', () => {
    expect(
      outboxEarned(status({ upstream: undefined, ahead: undefined }), true)
    ).toBe(true)
  })

  it('appears when the tracked ref was deleted on the server', () => {
    expect(
      outboxEarned(status({ upstreamGone: true, ahead: 0 }), true)
    ).toBe(true)
  })

  it('stays away with no remote, an unborn or corrupt HEAD, a detached HEAD, or no status', () => {
    expect(outboxEarned(status({ ahead: 3 }), false)).toBe(false)
    expect(outboxEarned(status({ ahead: 3, oid: '(initial)' }), true)).toBe(false)
    expect(outboxEarned(status({ ahead: 3, oid: '(unborn)' }), true)).toBe(false)
    expect(outboxEarned(status({ ahead: 3, oid: '' }), true)).toBe(false)
    expect(
      outboxEarned(status({ detached: true, upstream: undefined }), true)
    ).toBe(false)
    expect(outboxEarned(null, true)).toBe(false)
  })
})

describe('unpushedStory', () => {
  it('quotes git’s ahead count when a live upstream can be counted against', () => {
    const story = unpushedStory(status({ ahead: 3 }), 0)
    expect(story.count).toBe(3)
    expect(story.title).toContain('3 commits')
    expect(story.title).toContain('origin/main')
  })

  it('says so when the branch is up to date, in the list too', () => {
    const story = unpushedStory(status(), 5)
    expect(story.count).toBe(0)
    expect(story.title).toContain('up to date with origin/main')
    expect(story.emptyHint).toContain('main is up to date with origin/main')
  })

  it('does not claim a sync when the remote holds work to pull', () => {
    const story = unpushedStory(status({ ahead: 0, behind: 6 }), 0)
    expect(story.count).toBe(0)
    expect(story.title).toContain('6 commits to pull first')
    expect(story.title).not.toContain('up to date')
    expect(story.emptyHint).toContain('6 commits behind origin/main')
  })

  it('counts marked rows for a branch with no upstream, and names Publish', () => {
    const story = unpushedStory(status({ upstream: undefined }), 2)
    expect(story.count).toBe(2)
    expect(story.title).toContain('not on the remote yet')
    expect(story.title).toContain('Publish')
    expect(unpushedStory(status({ upstream: undefined }), 0).emptyHint).toContain(
      'Publish only creates main'
    )
  })

  it('never reads as nothing-to-push on a deleted upstream', () => {
    const story = unpushedStory(status({ upstreamGone: true, ahead: 0 }), 4)
    expect(story.count).toBe(4)
    expect(story.title).toContain('deleted')
    expect(story.title).not.toContain('up to date')
  })

  it('has no route to name on a detached HEAD', () => {
    const story = unpushedStory(status({ detached: true, upstream: undefined }), 1)
    expect(story.count).toBe(1)
    expect(story.title).toContain('detached HEAD')
  })

  it('admits it is still loading', () => {
    expect(unpushedStory(null, 0).title).toContain('Loading')
  })
})

describe('firstRunStep', () => {
  it('shows the terms dialog before firstRunSeen', () => {
    expect(firstRunStep({ firstRunSeen: false })).toBe('terms')
  })

  it('stays quiet once first run is done or settings have not loaded', () => {
    expect(firstRunStep({ firstRunSeen: true })).toBeNull()
    expect(firstRunStep(null)).toBeNull()
    expect(firstRunStep(undefined)).toBeNull()
  })
})
