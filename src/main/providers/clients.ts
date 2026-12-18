import type { AccountProvider } from '../../shared/models'
import { githubClient, normalizeGitHubApiBase } from './github'
import { gitlabClient, normalizeGitLabApiBase } from './gitlab'
import { giteaClient, normalizeGiteaApiBase } from './gitea'
import { bitbucketClient, normalizeBitbucketApiBase } from './bitbucket'
import type { ProviderClient } from './types'

export function clientFor(provider: AccountProvider): ProviderClient {
  switch (provider) {
    case 'github':
      return githubClient
    case 'gitlab':
      return gitlabClient
    case 'gitea':
      return giteaClient
    case 'bitbucket':
      return bitbucketClient
  }
}

export function normalizeProviderApiBase(
  provider: AccountProvider,
  raw: string | undefined
): string {
  switch (provider) {
    case 'github':
      return normalizeGitHubApiBase(raw)
    case 'gitlab':
      return normalizeGitLabApiBase(raw)
    case 'gitea':
      return normalizeGiteaApiBase(raw)
    case 'bitbucket':
      return normalizeBitbucketApiBase(raw)
  }
}