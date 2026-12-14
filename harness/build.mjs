// Builds the two harness variants (old component+styles from HEAD, new
// component+styles from the working tree) with vite, inside the sandbox:
// the realpath shim from sandbox-patches.mjs must load before vite.
import './sandbox-patches.mjs'

import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import react from '@vitejs/plugin-react'

const harnessRoot = fileURLToPath(new URL('.', import.meta.url))

async function buildVariant(variant) {
  await build({
    configFile: false,
    root: harnessRoot + variant,
    base: './',
    plugins: [react()],
    build: {
      outDir: harnessRoot + 'out-' + variant,
      emptyOutDir: true,
      target: 'es2022'
    },
    logLevel: 'warn'
  })
  console.log('built', variant)
}

await buildVariant('old')
await buildVariant('new')
console.log('harness build complete')
