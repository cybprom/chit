import { StatusSquare } from './marks.tsx'

// One 8px square and one line of 12px mono, no colour, no motion (screen 15). The only
// place sync is spoken of (assertion 19).
export function SyncFooter({ words }: { words: string }) {
  return (
    <p role="status" data-sync-footer className="flex items-center gap-2 type-status text-ink-meta">
      <StatusSquare />
      {words}
    </p>
  )
}
