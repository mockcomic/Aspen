import './sandbox-patches.mjs'

const { startVitest } = await import('vitest/node')

const filters = process.argv.slice(2)
const vitest = await startVitest('test', filters, {}, {
  configFile: false,
  root: process.cwd(),
  test: {
    environment: 'node',
    pool: 'threads',
    include: ['tests/**/*.test.ts']
  }
})
const files = vitest.state?.getFiles?.() ?? []
const failures = files.filter(f => f.result?.state === 'fail')
console.log(`FILES=${files.length} FAILED=${failures.length}`)
for (const f of failures) console.log('FAIL', f.name)
await vitest.close()
process.exitCode = failures.length > 0 ? 1 : 0
