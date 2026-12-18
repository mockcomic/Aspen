import './sandbox-patches.mjs'

const { startVitest } = await import('vitest/node')

const filters = process.argv.slice(2)
const vitest = await startVitest('test', filters, {}, {
  configFile: false,
  root: process.cwd(),
  test: {
    environment: 'node',
    pool: 'threads',
    include: ['tests/**/*.test.ts'],
    testTimeout: 20_000,
    hookTimeout: 20_000,
    coverage: {
      enabled: true,
      reportOnFailure: true,
      provider: 'v8',
      reportsDirectory: '.qa-work/coverage',
      reporter: ['text', 'text-summary', 'json-summary', 'html', 'lcov'],
      include: ['src/**/*.ts', 'src/**/*.tsx'],
      exclude: ['src/renderer/src/vite-env.d.ts', 'src/main/raw-pem.d.ts']
    }
  }
})
const files = vitest.state?.getFiles?.() ?? []
const failures = files.filter(f => f.result?.state === 'fail')
console.log(`FILES=${files.length} FAILED=${failures.length}`)
for (const f of failures) console.log('FAIL', f.name)
await vitest.close()
process.exitCode = failures.length > 0 ? 1 : 0