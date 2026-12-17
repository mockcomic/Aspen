// Resolves the short host label used by "View on …" text — the provider or
// instance name once the repository's host label has loaded, with a neutral
// fallback while it is still loading or the repository has no browsable remote.
export function hostLabelOf(webHostLabel: string | null): string {
  return webHostLabel ?? 'GitHub'
}

// Menu labels are authored as "… on GitHub"; for a LAN Gitea/Forgejo instance
// (or any other non-GitHub host) swap in the resolved host label.
export function withHostLabel(text: string, host: string): string {
  return host === 'GitHub' ? text : text.replace(/GitHub/g, host)
}