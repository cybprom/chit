import { defineConfig } from 'vitest/config'

// The convergence suite runs 300 times in CI; CHIT_CONVERGENCE_RUNS=10000 locally.
const runs = Number(process.env.CHIT_CONVERGENCE_RUNS ?? 300)
const seed = Number(process.env.CHIT_CONVERGENCE_SEED ?? 20261120)

export default defineConfig({
  test: {
    include: ['packages/*/src/**/*.test.ts', 'packages/*/test/**/*.test.ts', 'apps/*/src/**/*.test.ts', 'scripts/*.test.ts'],
    provide: { convergenceRuns: runs, convergenceSeed: seed },
    // Vitest 5 hides a passing test's output; the convergence suite reports its shape counts.
    silent: false,
  },
})
