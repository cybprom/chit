// The three Node calls the bench makes, so it needs no @types/node.
declare const process: { readonly version: string; readonly platform: string; readonly arch: string }

declare module 'node:os' {
  export function cpus(): { readonly model: string }[]
}

declare module 'node:child_process' {
  export function execSync(command: string, options: { readonly encoding: 'utf8' }): string
}
