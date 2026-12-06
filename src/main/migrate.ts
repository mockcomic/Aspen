import { existsSync } from 'fs'
import { copyFile, mkdir, readdir } from 'fs/promises'
import { dirname, join } from 'path'
import { app } from 'electron'


export async function migrateFromGitDesk(): Promise<number> {
  const to = app.getPath('userData')
  const legacy = join(dirname(to), 'GitDesk')
  if (legacy === to || !existsSync(legacy)) return 0

  const RENAMED: Record<string, string> = {
    'gitdesk-settings.json': 'aspen-settings.json',
    'gitdesk-accounts.json': 'aspen-accounts.json',
    'gitdesk-crash.log': 'aspen-crash.log'
  }

  let copied = 0
  await mkdir(to, { recursive: true })
  const entries: string[] = [legacy]
  while (entries.length > 0) {
    const dir = entries.pop() as string
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const src = join(dir, entry.name)
      const rel = src.slice(legacy.length + 1)
      const dstName = RENAMED[rel] ?? rel
      const dst = join(to, dstName)
      if (entry.isDirectory()) {
        entries.push(src)
        continue
      }
      if (existsSync(dst)) continue
      await mkdir(dirname(dst), { recursive: true })
      await copyFile(src, dst)
      copied++
    }
  }
  return copied
}
