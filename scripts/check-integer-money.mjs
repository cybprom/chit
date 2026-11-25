// Fails if money.ts could produce a non-integer (I7).
import { readFileSync } from 'node:fs'

const path = new URL('../packages/chit/src/money.ts', import.meta.url)
const code = readFileSync(path, 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\/\/.*$/gm, '')
  .replace(/'[^'\n]*'/g, "''")

const banned = [
  [/\bMath\./, 'Math.*'],
  [/\bparseFloat\b/, 'parseFloat'],
  [/\.toFixed\b/, 'toFixed'],
  [/\*\*/, 'exponentiation'],
  [/\d\.\d/, 'a decimal literal'],
]
const found = banned.filter(([pattern]) => pattern.test(code)).map(([, name]) => name)

// Two divisions are allowed: `quotient` and its BigInt twin, whose dividend is a
// multiple of its divisor.
const divisions = code.split('\n').filter((line) => line.includes('/'))
const allowed = [/^const quotient = .*\(x - \(x % by\)\) \/ by$/, /^const bigQuotient = .*\(x - \(x % by\)\) \/ by$/]
const exact = divisions.length === allowed.length && divisions.every((line, i) => allowed[i].test(line.trim()))
if (!exact) found.push(`division outside quotient:\n    ${divisions.map((line) => line.trim()).join('\n    ')}`)

if (found.length > 0) {
  console.error(`packages/chit/src/money.ts must use integer arithmetic only (I7). Found:\n  ${found.join('\n  ')}`)
  process.exit(1)
}
console.log('packages/chit/src/money.ts has no non-integer arithmetic')
