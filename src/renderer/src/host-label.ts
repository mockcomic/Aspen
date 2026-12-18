export function hostLabelOf(webHostLabel: string | null): string {
  return webHostLabel ?? 'GitHub'
}

export function withHostLabel(text: string, host: string): string {
  return host === 'GitHub' ? text : text.replace(/GitHub/g, host)
}