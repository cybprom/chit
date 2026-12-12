// "Add a saved copy" in your own sheet (ADR-0014 amendment; not drawn, owner 2026-12-12): a
// file from Save a copy, on this phone or another of yours, brought back. What happened takes
// the hint's place, one sentence (DESIGN §10.11).
import { useRef } from 'react'
import type { Ledger } from '../ledger/device.ts'
import { useView } from '../ledger/hooks.ts'
import { bringBack, useImported } from '../storage.ts'
import { IMPORT_HINT, IMPORT_ROW, importWords } from '../storage-model.ts'
import { ChevronRight, Plus } from '../ui/icons.tsx'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'

export function ImportRow({ ledger }: { ledger: Ledger }) {
  const view = useView(ledger)
  const outcome = useImported(ledger.replica.group)
  const file = useRef<HTMLInputElement>(null)
  return (
    <>
      <button type="button" onClick={() => file.current?.click()} className={`focus-ring flex min-h-tap w-full items-center gap-12 rounded-tile px-4 py-10 text-left text-ink-secondary ${RELEASE} hover:bg-field active:bg-selected`}>
        <Plus size={16} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="type-body text-ink">{IMPORT_ROW}</span>
          <span data-import-outcome={outcome?.status} className="type-secondary text-ink-secondary">
            {outcome === undefined ? IMPORT_HINT : importWords(outcome, view.group?.name ?? '')}
          </span>
        </span>
        <ChevronRight size={16} />
      </button>
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        aria-label={IMPORT_ROW}
        tabIndex={-1}
        hidden
        onChange={async (event) => {
          const chosen = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (chosen !== undefined) await bringBack(ledger, await chosen.text())
        }}
      />
    </>
  )
}
