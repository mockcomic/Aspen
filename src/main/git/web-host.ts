import { getRemoteUrl } from './sync'
import { toWebRepository } from './github-url'
import { coveringAccountForRemote } from '../accounts'
import type { AccountProvider } from '../../shared/models'

// Known cloud hosts get their provider's brand name even when no account covers
// them, so a github.com remote still reads "View on GitHub".
const CLOUD_HOST_LABELS: ReadonlyMap<string, string> = new Map([
  ['github.com', 'GitHub'],
  ['www.github.com', 'GitHub'],
  ['gitlab.com', 'GitLab'],
  ['bitbucket.org', 'Bitbucket'],
  ['www.bitbucket.org', 'Bitbucket'],
  ['codeberg.org', 'Gitea'],
  ['www.codeberg.org', 'Gitea'],
  ['gitea.com', 'Gitea']
])

const PROVIDER_LABELS: Record<AccountProvider, string> = {
  github: 'GitHub',
  gitlab: 'GitLab',
  gitea: 'Gitea',
  bitbucket: 'Bitbucket'
}

// The short name for a repository's browsing host — "GitHub", "Gitea", or a
// self-hosted instance's hostname — used by the "View on …" labels so they read
// correctly for a LAN Gitea/Forgejo instance instead of always saying GitHub.
export async function webHostLabelFor(repoPath: string): Promise<string | null> {
  const originUrl = await getRemoteUrl(repoPath)
  const web = toWebRepository(originUrl)
  if (web === null) return null
  const host = web.host.toLowerCase()
  const cloud = CLOUD_HOST_LABELS.get(host)
  if (cloud !== undefined) return cloud
  const account = await coveringAccountForRemote(originUrl)
  if (account !== null) return PROVIDER_LABELS[account.provider]
  return web.host
}