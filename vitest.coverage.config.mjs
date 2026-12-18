import { defineConfig, mergeConfig } from 'vitest/config'
import base from './vitest.config.mjs'

export default mergeConfig(
  base,
  defineConfig({
    test: {
      testTimeout: 20_000,
      hookTimeout: 20_000,
      coverage: {
        enabled: true,
        reportOnFailure: true,
        provider: 'v8',
        reportsDirectory: '.qa-work/coverage',
        reporter: ['text', 'text-summary', 'json-summary', 'html', 'lcov'],
        include: ['src/**/*.ts', 'src/**/*.tsx'],
        exclude: [
          'src/renderer/src/vite-env.d.ts',
          'src/main/raw-pem.d.ts'
        ]
      }
    }
  })
)