import type {
  AccountAuthKind,
  AccountInfo,
  CreateRepoRequest,
  ProviderOwner,
  RemoteRepoPage,
  RemoteRepository,
  RemoteRepoSort
} from '../../shared/models'

export interface ProviderIdentity {
  readonly login: string
  readonly displayName: string
  readonly avatarUrl: string | null
  readonly email: string | null
}

export interface RepoPageRequest {
  readonly search: string
  readonly cursor: string | null
  readonly perPage: number
  readonly sort?: RemoteRepoSort
}

export interface ProviderClient {
  validate(apiBase: string, token: string, authKind: AccountAuthKind): Promise<ProviderIdentity>
  listRepos(
    apiBase: string,
    account: Pick<AccountInfo, 'id' | 'login'>,
    token: string,
    authKind: AccountAuthKind,
    request: RepoPageRequest
  ): Promise<RemoteRepoPage>
  listOwners(
    apiBase: string,
    account: Pick<AccountInfo, 'id' | 'login'>,
    token: string,
    authKind: AccountAuthKind
  ): Promise<ProviderOwner[]>
  createRepo(
    apiBase: string,
    account: Pick<AccountInfo, 'id' | 'login'>,
    token: string,
    authKind: AccountAuthKind,
    request: CreateRepoRequest
  ): Promise<RemoteRepository>
  forkRepo(
    apiBase: string,
    account: Pick<AccountInfo, 'id' | 'login'>,
    token: string,
    authKind: AccountAuthKind,
    parentFullName: string
  ): Promise<RemoteRepository>
}
