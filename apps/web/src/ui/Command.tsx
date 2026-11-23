import type { FormCommand } from '../commands.ts'
import { Words } from './Words.tsx'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'
const BUTTON = 'focus-ring flex h-button w-full items-center justify-center gap-8 rounded-pill px-24 type-button'

// The confirm button, full width (DESIGN §3 States). Until its input is there it is
// inactive and says what is missing: aria-disabled, never disabled, so it can still be
// focused and read. Never terracotta: confirming a form is not a money move (DESIGN §4).
export function Command({ command, onClick, submit }: { command: FormCommand; onClick?: () => void; submit?: string }) {
  return (
    <button
      type={submit === undefined ? 'button' : 'submit'}
      form={submit}
      aria-disabled={command.ready ? undefined : true}
      onClick={onClick}
      className={`${BUTTON} ${command.ready ? `border-ink bg-surface text-ink ${RELEASE} hover:bg-field active:bg-selected` : 'bg-inactive text-placeholder'}`}
    >
      {/* A long label truncates; the amount stays whole (DESIGN §3 Long content). */}
      <span className="min-w-0 truncate">
        <Words text={command.words} />
      </span>
      {command.amount !== undefined && (
        <>
          {' '}
          <span className="shrink-0 type-figure-button">{command.amount}</span>
        </>
      )}
    </button>
  )
}
