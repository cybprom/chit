// Fails if the core declares anything it would need at runtime (I14).
import { readFileSync } from 'node:fs'

const path = new URL('../packages/chit/package.json', import.meta.url)
const manifest = JSON.parse(readFileSync(path, 'utf8'))
const fields = ['dependencies', 'peerDependencies', 'optionalDependencies', 'bundledDependencies', 'bundleDependencies']

const found = fields.flatMap((field) => {
  const value = manifest[field]
  const names = Array.isArray(value) ? value : Object.keys(value ?? {})
  return names.map((name) => `${field}: ${name}`)
})

if (found.length > 0) {
  console.error(`packages/chit must have zero runtime dependencies (I14). Found:\n  ${found.join('\n  ')}`)
  process.exit(1)
}
console.log('packages/chit has no runtime dependencies')
