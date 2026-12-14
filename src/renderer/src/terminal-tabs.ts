
export interface TerminalTab {
  readonly id: number
  readonly command?: string
  readonly label?: string
}

export type NewTabSpec = Pick<TerminalTab, 'command' | 'label'>

export interface TabStrip {
  readonly tabs: ReadonlyArray<TerminalTab>
  readonly activeId: number | null
  readonly nextId: number
}

export const emptyStrip: TabStrip = { tabs: [], activeId: null, nextId: 1 }

export function openTab(
  strip: TabStrip,
  spec?: NewTabSpec
): { readonly strip: TabStrip; readonly id: number } {
  const id = strip.nextId
  const tab: TerminalTab =
    spec === undefined ? { id } : { id, command: spec.command, label: spec.label }
  return {
    strip: { tabs: [...strip.tabs, tab], activeId: id, nextId: id + 1 },
    id
  }
}

export function selectTab(strip: TabStrip, id: number): TabStrip {
  return strip.tabs.some(tab => tab.id === id) ? { ...strip, activeId: id } : strip
}

export interface CloseResult {
  readonly strip: TabStrip
  readonly activeWasClosed: boolean
  readonly empty: boolean
}

export function closeTab(strip: TabStrip, id: number): CloseResult {
  const index = strip.tabs.findIndex(tab => tab.id === id)
  if (index < 0) return { strip, activeWasClosed: false, empty: strip.tabs.length === 0 }
  const tabs = strip.tabs.filter(tab => tab.id !== id)
  const activeWasClosed = strip.activeId === id
  if (!activeWasClosed) return { strip: { ...strip, tabs }, activeWasClosed, empty: false }
  const successor = tabs[index - 1] ?? tabs[index] ?? null
  return {
    strip: { ...strip, tabs, activeId: successor === null ? null : successor.id },
    activeWasClosed,
    empty: tabs.length === 0
  }
}
