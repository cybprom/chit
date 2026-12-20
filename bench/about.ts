// What every result is recorded beside: the machine, the runtime and the commit. The results
// file itself does not make the tree dirty.
import { execSync } from 'node:child_process'
import { cpus, totalmem } from 'node:os'

export const machine = (): string =>
  `${cpus()[0]?.model ?? 'unknown CPU'} ×${cpus().length}, ${Math.round(totalmem() / 2 ** 30)} GB, node ${process.version} ${process.platform}-${process.arch}`

export const commit = (): string => {
  try {
    const head = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim()
    const dirty = execSync("git status --porcelain -- packages apps bench ':!bench/RESULTS.md'", { encoding: 'utf8' }).trim() !== ''
    return dirty ? `${head} (uncommitted changes)` : head
  } catch {
    return 'unknown'
  }
}
