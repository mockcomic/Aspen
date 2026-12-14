import { spawn } from 'child_process'
import { existsSync } from 'fs'
import { cp, mkdir, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'

const root = process.cwd()
const releaseDir = join(root, 'release')
const stageDir = join(tmpdir(), 'aspen-release-stage')
const stageTmp = join(stageDir, 'tmp')
const builder = join(root, 'node_modules', 'electron-builder', 'cli.js')

if (!existsSync(builder)) {
  console.error('electron-builder is not installed — run `npm install` first.')
  process.exit(1)
}

await rm(stageDir, { recursive: true, force: true })
await mkdir(stageTmp, { recursive: true })

const code = await new Promise((resolve, reject) => {
  const child = spawn(
    process.execPath,
    [builder, `--config.directories.output=${stageDir}`, ...process.argv.slice(2)],
    {
      stdio: 'inherit',
      cwd: root,
      env: { ...process.env, TMP: stageTmp, TEMP: stageTmp, TMPDIR: stageTmp }
    }
  )
  child.on('error', reject)
  child.on('exit', resolve)
})

if (code !== 0) {
  process.exit(code ?? 1)
}

await rm(stageTmp, { recursive: true, force: true })
await rm(releaseDir, { recursive: true, force: true })
await cp(stageDir, releaseDir, { recursive: true })
await rm(stageDir, { recursive: true, force: true })
console.log(`Wrote distributables to ${releaseDir}`)
