// Sandbox-friendly test runner: loads vitest programmatically with
// configFile:false and the realpath shim from sandbox-patches.mjs, so vite
// never spawns the piped `net use` helper the file sandbox denies.
// Filters pass through:
//   node harness/run-tests.mjs tests/menu-placement.test.ts
import './sandbox-patches.mjs'

const { startVitest } = await import('vitest/node')

const filters = process.argv.slice(2)
// startVitest('test', cliFilters, options, viteOverrides, vitestOptions):
// the inline config belongs in the fourth argument.
const vitest = await startVitest('test', filters, {}, {
  configFile: false,
  root: process.cwd(),
  test: {
    environment: 'node',
    // The forks pool spawns worker processes with piped stdio, which the
    // file sandbox denies; worker threads need no such pipes.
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
