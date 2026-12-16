import { describe, expect, it } from 'vitest'
import { mismatches } from './check-playwright-image.ts'

const workflow = (tag: string) => `    container:\n      image: mcr.microsoft.com/playwright:${tag}\n      options: --ipc=host\n`

describe('the Playwright image in CI', () => {
  it('passes at the installed version, with or without the distribution', () => {
    expect(mismatches(workflow('v1.65.1-noble'), '1.65.1')).toEqual([])
    expect(mismatches(workflow('v1.65.1'), '1.65.1')).toEqual([])
  })

  it('fails on any other version, a patch or a longer number included', () => {
    for (const tag of ['v1.65.2-noble', 'v1.65.10-noble', 'v1.65.0', 'v1.6.1-noble', 'latest'])
      expect(mismatches(workflow(tag), '1.65.1')).toEqual([`the Playwright image is ${tag}, but @playwright/test is 1.65.1`])
  })

  it('checks every image, and fails when there is none to check', () => {
    expect(mismatches(workflow('v1.65.1-noble') + workflow('v1.64.0-noble'), '1.65.1')).toHaveLength(1)
    expect(mismatches('runs-on: ubuntu-latest', '1.65.1')).toEqual(['no workflow names a Playwright image'])
  })
})
