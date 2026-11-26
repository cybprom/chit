// The e2e sync server's port: far from `pnpm dev`'s 8787, so a browser being tested by hand
// never syncs to a test server and its throwaway store (GOTCHAS 2026-11-26).
export const SYNC_PORT = 18787
export const SYNC_SOCKETS = new RegExp(`:${SYNC_PORT}/g/`)
