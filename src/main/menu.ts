import { Menu, app } from 'electron'
import { quitAccelerator, redoAccelerator } from '../shared/accelerators'
import type { MenuAction, MenuBarSpec, MenuEntrySpec, MenuRole } from '../shared/ipc'
import { MENU_ACTION_CHANNEL } from '../shared/ipc'
import { getMainWindow } from './windows'

function sendAction(action: MenuAction): void {
  getMainWindow()?.webContents.send(MENU_ACTION_CHANNEL, action)
}

export function dispatchMenuAction(action: MenuAction): void {
  sendAction(action)
}

interface MenuEntry {
  readonly label?: string
  readonly accelerator?: string
  readonly action?: MenuAction
  readonly role?: MenuRole
  readonly separator?: boolean
  readonly noBand?: boolean
}

interface TopMenu {
  readonly label: string
  readonly items: ReadonlyArray<MenuEntry>
}

const MENUS: ReadonlyArray<TopMenu> = [
  {
    label: 'File',
    items: [
      {
        label: 'Manage repositories…',
        accelerator: 'CmdOrCtrl+T',
        action: 'manage-repositories'
      },
      { label: 'Add local repository…', action: 'add-repository' },
      { label: 'Clone repository…', action: 'clone-repository' },
      { label: 'New repository…', action: 'new-repository' },
      { separator: true },
      {
        label: 'Preferences',
        accelerator: 'CmdOrCtrl+,',
        action: 'show-preferences'
      },
      { label: 'Quit Aspen', role: 'quit', accelerator: quitAccelerator(process.platform), noBand: false }
    ]
  },
  {
    label: 'Edit',
    items: [
      { label: 'Undo', role: 'undo', accelerator: 'CmdOrCtrl+Z' },
      { label: 'Redo', role: 'redo', accelerator: redoAccelerator(process.platform) },
      { separator: true },
      { label: 'Cut', role: 'cut', accelerator: 'CmdOrCtrl+X' },
      { label: 'Copy', role: 'copy', accelerator: 'CmdOrCtrl+C' },
      { label: 'Paste', role: 'paste', accelerator: 'CmdOrCtrl+V' },
      { label: 'Select All', role: 'selectAll', accelerator: 'CmdOrCtrl+A' },
      { separator: true },
      {
        label: 'Find in diff',
        accelerator: 'CmdOrCtrl+F',
        action: 'find-in-diff'
      }
    ]
  },
  {
    label: 'View',
    items: [
      {
        label: 'Toggle Terminal',
        accelerator: 'CmdOrCtrl+`',
        action: 'toggle-terminal'
      },
      {
        label: 'Worktrees list',
        accelerator: 'CmdOrCtrl+Alt+W',
        action: 'show-worktrees'
      },
      { label: 'Go to commit message box', action: 'go-to-commit-message' },
      {
        label: 'Toggle changes filter',
        accelerator: 'CmdOrCtrl+L',
        action: 'toggle-changes-filter'
      },
      {
        label: 'Expand active resizable',
        accelerator: 'CmdOrCtrl+9',
        action: 'increase-active-resizable-width'
      },
      {
        label: 'Contract active resizable',
        accelerator: 'CmdOrCtrl+8',
        action: 'decrease-active-resizable-width'
      },
      { separator: true },
      { label: 'Reload', role: 'reload', accelerator: 'CmdOrCtrl+Alt+R' },
      { label: 'Toggle Developer Tools', role: 'toggleDevTools', accelerator: 'F12' },
      { separator: true },
      { label: 'Actual Size', role: 'resetZoom', accelerator: 'CmdOrCtrl+0' },
      { label: 'Zoom In', role: 'zoomIn', accelerator: 'CmdOrCtrl+Plus' },
      { label: 'Zoom Out', role: 'zoomOut', accelerator: 'CmdOrCtrl+-' },
      { separator: true },
      { label: 'Toggle Full Screen', role: 'togglefullscreen', accelerator: 'F11' }
    ]
  },
  {
    label: 'Repository',
    items: [
      { label: 'Commit', accelerator: 'CmdOrCtrl+Enter', action: 'commit' },
      {
        label: 'Stage all',
        accelerator: 'CmdOrCtrl+Shift+X',
        action: 'stage-all'
      },
      {
        label: 'Unstage all',
        accelerator: 'CmdOrCtrl+Shift+Z',
        action: 'unstage-all'
      },
      { separator: true },
      {
        label: 'Stash all my changes',
        accelerator: 'CmdOrCtrl+Shift+S',
        action: 'stash-all'
      },
      {
        label: 'Show/Hide stashed changes',
        accelerator: 'Ctrl+H',
        action: 'toggle-stashed-changes'
      },
      {
        label: 'Edit latest commit…',
        accelerator: 'CmdOrCtrl+Shift+M',
        action: 'edit-last-commit'
      },
      { label: 'Undo latest commit', action: 'undo-commit' },
      { separator: true },
      { label: 'New branch…', action: 'new-branch' },
      {
        label: 'Merge branch into current branch…',
        action: 'merge-branch'
      },
      {
        label: 'Squash & merge branch into current branch…',
        accelerator: 'CmdOrCtrl+Shift+H',
        action: 'squash-merge-branch'
      },
      {
        label: 'Rebase current branch…',
        accelerator: 'CmdOrCtrl+Shift+E',
        action: 'rebase-branch'
      },
      {
        label: 'Update from default branch',
        action: 'update-from-default'
      },
      {
        label: 'Compare to branch…',
        accelerator: 'CmdOrCtrl+Shift+B',
        action: 'compare-to-branch'
      },
      { label: 'Rename branch…', action: 'rename-branch' },
      { label: 'Delete branch…', action: 'delete-branch' },
      { separator: true },
      {
        label: 'New worktree…',
        accelerator: 'CmdOrCtrl+Shift+W',
        action: 'new-worktree'
      },
      { label: 'Publish repository…', action: 'publish-repository' },
      { label: 'Fork this repository…', action: 'create-fork' },
      {
        label: 'Create Pull Request',
        accelerator: 'CmdOrCtrl+Shift+R',
        action: 'create-pull-request'
      },
      {
        label: 'Preview pull request',
        accelerator: 'CmdOrCtrl+Alt+P',
        action: 'preview-pull-request'
      },
      { label: 'View or create pull request', action: 'open-pull-request' },
      { label: 'Repository rules…', action: 'repo-rules' },
      { label: 'Repository settings…', action: 'repo-settings' },
      { label: 'Submodules…', action: 'show-submodules' },
      {
        label: 'Open in Copilot app',
        accelerator: 'CmdOrCtrl+Shift+J',
        action: 'open-copilot-app'
      },
      {
        label: 'Open in external editor',
        accelerator: 'CmdOrCtrl+Shift+A',
        action: 'open-external-editor'
      },
      {
        label: 'Open with…',
        accelerator: 'CmdOrCtrl+Shift+Alt+A',
        action: 'open-with-external-editor'
      },
      { separator: true },
      {
        label: 'Fetch',
        accelerator: 'CmdOrCtrl+Shift+F',
        action: 'fetch'
      },
      {
        label: 'Pull',
        accelerator: 'CmdOrCtrl+Shift+P',
        action: 'pull'
      },
      {
        label: 'Push',
        accelerator: 'CmdOrCtrl+Shift+U',
        action: 'push'
      },
      { label: 'Force push…', action: 'force-push' },
      { label: 'View unpushed commits', action: 'show-unpushed-commits' },
      { separator: true },
      {
        label: 'View in browser',
        accelerator: 'CmdOrCtrl+Shift+G',
        action: 'view-on-github'
      },
      { label: 'View branch in browser', action: 'view-branch-on-github' },
      { label: 'Compare in browser', action: 'compare-on-github' },
      {
        label: 'Create issue on GitHub',
        accelerator: 'CmdOrCtrl+I',
        action: 'create-issue'
      },
      { label: 'Pull requests…', action: 'pull-requests' },
      { label: 'Issues…', action: 'issues' },
      { label: 'Secret scanning alerts…', action: 'secret-alerts' },
      {
        label: 'Remove repository…',
        accelerator: 'CmdOrCtrl+Backspace',
        action: 'remove-repository'
      },
      {
        label: 'Refresh',
        accelerator: 'CmdOrCtrl+R',
        action: 'refresh'
      }
    ]
  },
  {
    label: 'History',
    items: [
      {
        label: 'Copy SHA of selected commit',
        action: 'copy-sha'
      },
      {
        label: 'Create branch from selected commit…',
        action: 'create-branch-from-commit'
      },
      { label: 'Create tag on selected commit…', action: 'create-tag' },
      { label: 'Delete tag…', action: 'delete-tag' },
      { label: 'Revert selected commit…', action: 'revert-commit' },
      { label: 'Cherry-pick selected commit…', action: 'cherry-pick-commit' },
      {
        label: 'Cherry-pick selected commits…',
        action: 'cherry-pick-selected'
      },
      { label: 'Reorder selected commits…', action: 'reorder-commits' },
      { label: 'Squash selected commits…', action: 'squash-commits' },
      { label: 'Checkout selected commit', action: 'checkout-commit' },
      { label: 'CI checks for selected commit…', action: 'checks-selected' },
      { label: 'Show reflog…', action: 'show-reflog' },
      { label: 'Reset selected commit to…', action: 'reset-to-commit' },
      { separator: true },
      {
        label: 'View selected commit in browser',
        action: 'view-commit-on-github'
      }
    ]
  },
  {
    label: 'Help',
    items: [
      { label: 'Check for updates…', action: 'check-updates' },
      { label: 'About Aspen', action: 'show-about' },
      { separator: true },
      { label: 'Report an issue', action: 'report-issue' },
      { label: 'Contact support', action: 'contact-support' },
      { label: 'Keyboard shortcuts…', action: 'keyboard-shortcuts' },
      { label: 'Show logs in folder', action: 'show-logs' },
      { label: 'Explore on GitHub', action: 'explore-github' },
      { label: 'Acknowledgements…', action: 'show-acknowledgements' },
      { separator: true },
      { label: "Install 'github' command…", action: 'install-cli' },
      { label: "Uninstall 'github' command…", action: 'uninstall-cli' },
      { separator: true },
      { label: 'Donate via PayPal', action: 'donate' }
    ]
  }
]

function bandAccelerator(entry: MenuEntry): string | undefined {
  if (entry.accelerator === undefined) return undefined
  return entry.accelerator
    .replace('CmdOrCtrl', 'Ctrl')
    .replace('Ctrl+Plus', 'Ctrl++')
}

function toBandSpec(menu: TopMenu): MenuBarSpec {
  const items: MenuEntrySpec[] = menu.items.map(entry => ({
    label: entry.label,
    accelerator: bandAccelerator(entry),
    action: entry.action,
    role: entry.role,
    ...(entry.separator === true ? { separator: true } : {})
  }))
  return { label: menu.label, items }
}

export function getMenuBarSpec(): MenuBarSpec[] {
  return MENUS.map(toBandSpec)
}

export function runMenuRole(role: MenuRole): void {
  const window = getMainWindow()
  if (window === null) return
  const contents = window.webContents
  switch (role) {
    case 'undo':
      contents.undo()
      break
    case 'redo':
      contents.redo()
      break
    case 'cut':
      contents.cut()
      break
    case 'copy':
      contents.copy()
      break
    case 'paste':
      contents.paste()
      break
    case 'selectAll':
      contents.selectAll()
      break
    case 'reload':
      contents.reload()
      break
    case 'toggleDevTools':
      if (contents.isDevToolsOpened()) contents.closeDevTools()
      else contents.openDevTools()
      break
    case 'resetZoom':
      contents.setZoomFactor(1)
      break
    case 'zoomIn':
      contents.setZoomFactor(Math.min(3, contents.getZoomFactor() + 0.5))
      break
    case 'zoomOut':
      contents.setZoomFactor(Math.max(0.5, contents.getZoomFactor() - 0.5))
      break
    case 'togglefullscreen':
      window.setFullScreen(!window.isFullScreen())
      break
    case 'close':
      window.close()
      break
    case 'quit':
      app.quit()
      break
  }
}

export function buildAppMenu(): void {
  const isMac = process.platform === 'darwin'

  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [{ role: 'close' }, { role: 'quit' }]
          } as Electron.MenuItemConstructorOptions
        ]
      : []),
    ...MENUS.map(
      menu =>
        ({
          label: menu.label,
          submenu: menu.items.map(entry => {
            if (entry.separator === true) return { type: 'separator' }
            if (entry.role !== undefined) {
              return { label: entry.label, role: entry.role }
            }
            return {
              label: entry.label,
              ...(entry.accelerator !== undefined
                ? { accelerator: entry.accelerator }
                : {}),
              click: () => {
                if (entry.action !== undefined) sendAction(entry.action)
              }
            }
          })
        }) as Electron.MenuItemConstructorOptions
    )
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
