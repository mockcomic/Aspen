
export type ThemeBase = 'light' | 'dark'

export type ThemeId = 'system' | ResolvedThemeId

export type ResolvedThemeId =
  | 'light'
  | 'dark'
  | 'gruvbox-dark'
  | 'gruvbox-light'
  | 'nord'
  | 'one-dark'
  | 'one-light'
  | 'everforest-dark'
  | 'everforest-light'
  | 'dracula'
  | 'solarized-dark'
  | 'solarized-light'
  | 'tokyo-night'
  | 'catppuccin-mocha'

export interface ThemeFrame {
  readonly ground: string
  readonly frame: string
  readonly symbols: string
}

export interface ThemeDescriptor {
  readonly id: ThemeId
  readonly label: string
  readonly base: ThemeBase | 'auto'
  readonly frame: ThemeFrame
}

interface Palette {
  readonly label: string
  readonly base: ThemeBase
  readonly frame: ThemeFrame
}

const PALETTES: Record<ResolvedThemeId, Palette> = {
  light: {
    label: 'Light',
    base: 'light',
    frame: { ground: '#ffffff', frame: '#f6f8fa', symbols: '#1f2328' }
  },
  dark: {
    label: 'Dark',
    base: 'dark',
    frame: { ground: '#0d1117', frame: '#161b22', symbols: '#e6edf3' }
  },
  'gruvbox-dark': {
    label: 'Gruvbox Dark',
    base: 'dark',
    frame: { ground: '#1d2021', frame: '#282828', symbols: '#ebdbb2' }
  },
  'gruvbox-light': {
    label: 'Gruvbox Light',
    base: 'light',
    frame: { ground: '#fbf1c7', frame: '#ebdbb2', symbols: '#3c3836' }
  },
  nord: {
    label: 'Nord',
    base: 'dark',
    frame: { ground: '#2e3440', frame: '#3b4252', symbols: '#d8dee9' }
  },
  'one-dark': {
    label: 'One Dark (Atom)',
    base: 'dark',
    frame: { ground: '#282c34', frame: '#21252b', symbols: '#abb2bf' }
  },
  'one-light': {
    label: 'One Light (Atom)',
    base: 'light',
    frame: { ground: '#fafafa', frame: '#f0f0f1', symbols: '#383a42' }
  },
  'everforest-dark': {
    label: 'Everforest Dark',
    base: 'dark',
    frame: { ground: '#2f383e', frame: '#343f44', symbols: '#d3c6aa' }
  },
  'everforest-light': {
    label: 'Everforest Light',
    base: 'light',
    frame: { ground: '#f5f2e3', frame: '#e6e2d0', symbols: '#5c6a72' }
  },
  dracula: {
    label: 'Dracula',
    base: 'dark',
    frame: { ground: '#282a36', frame: '#21222c', symbols: '#f8f8f2' }
  },
  'solarized-dark': {
    label: 'Solarized Dark',
    base: 'dark',
    frame: { ground: '#002b36', frame: '#073642', symbols: '#93a1a1' }
  },
  'solarized-light': {
    label: 'Solarized Light',
    base: 'light',
    frame: { ground: '#fdf6e3', frame: '#eee8d5', symbols: '#586e75' }
  },
  'tokyo-night': {
    label: 'Tokyo Night',
    base: 'dark',
    frame: { ground: '#1a1b26', frame: '#16161e', symbols: '#a9b1d6' }
  },
  'catppuccin-mocha': {
    label: 'Catppuccin Mocha',
    base: 'dark',
    frame: { ground: '#1e1e2e', frame: '#181825', symbols: '#cdd6f4' }
  }
}

export const THEME_ENTRIES: ReadonlyArray<{
  readonly id: ThemeId
  readonly label: string
  readonly group: 'auto' | 'light' | 'dark'
}> = [
  { id: 'system', label: 'System default', group: 'auto' },
  ...orderFor('light'),
  ...orderFor('dark')
]

function orderFor(base: ThemeBase): Array<{
  id: ThemeId
  label: string
  group: 'light' | 'dark'
}> {
  return (Object.keys(PALETTES) as ResolvedThemeId[])
    .filter(id => PALETTES[id].base === base)
    .map(id => ({ id, label: PALETTES[id].label, group: base }))
}

const ALL_IDS: readonly string[] = ['system', ...Object.keys(PALETTES)]

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && ALL_IDS.includes(value)
}

export function themeLabel(id: ThemeId): string {
  return id === 'system' ? 'System default' : PALETTES[id].label
}

export function themeBase(id: ThemeId, prefersDark: boolean): ThemeBase {
  if (id !== 'system') return PALETTES[id].base
  return prefersDark ? 'dark' : 'light'
}

export function resolveThemeId(id: ThemeId, prefersDark: boolean): ResolvedThemeId {
  return id === 'system' ? (prefersDark ? 'dark' : 'light') : id
}

export function themeFrame(id: ThemeId, prefersDark: boolean): ThemeFrame {
  return PALETTES[resolveThemeId(id, prefersDark)].frame
}
