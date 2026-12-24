// The core as one minified, gzipped bundle: what an app that imports everything ships.
// Run after the build: pnpm --filter chit-ledger size
import { gzipSync } from 'node:zlib'
import { build } from 'esbuild'

const out = await build({ entryPoints: [new URL('../dist/index.js', import.meta.url).pathname], bundle: true, minify: true, format: 'esm', write: false })
const bytes = out.outputFiles[0]?.contents ?? new Uint8Array()
const kib = (n: number) => `${(n / 1024).toFixed(1)} KiB`
console.log(`minified ${kib(bytes.length)}, gzipped ${kib(gzipSync(bytes, { level: 9 }).length)}`)
