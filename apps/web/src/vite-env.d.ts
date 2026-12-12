/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SYNC_URL?: string
  readonly VITE_DEV_HOOK?: string
  // A preview build for testing on a phone (preview/preview.ts); never production.
  readonly VITE_PREVIEW?: string
}
