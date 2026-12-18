export function formatAccelerator(accelerator: string, platform: string): string {
  const mod = platform === 'darwin' ? 'Cmd' : 'Ctrl'
  return accelerator
    .replaceAll('CmdOrCtrl', mod)
    .replaceAll('CommandOrControl', mod)
}

export function quitAccelerator(platform: string): string {
  if (platform === 'darwin') return 'Cmd+Q'
  if (platform === 'linux') return 'Ctrl+Q'
  return 'Alt+F4'
}

export function redoAccelerator(platform: string): string {
  return platform === 'darwin' ? 'Shift+Cmd+Z' : 'CmdOrCtrl+Y'
}
