// The iPhone install guide (14-install-ios-2, 14-install-ios-new-1 … -3; DESIGN §10.45). On
// iPhone the Home Screen app shares no storage with the browser, so with groups the guide is a
// move, and with none it says to install first. Any iPhone browser: "your browser", never a
// browser's name. Quiet throughout: no terracotta, no dark card.
import { type ReactNode, useRef, useState } from 'react'
import { installFirst } from '../install-model.ts'
import { useInstall } from '../install.ts'
import { ChevronRight, LinkIcon, Share, SquarePlus } from '../ui/icons.tsx'
import { SheetFrame } from '../ui/Sheet.tsx'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'
const CONFIRM = `focus-ring flex h-button w-full shrink-0 items-center justify-center rounded-pill border-ink bg-surface px-24 type-button text-ink ${RELEASE} hover:bg-field active:bg-selected`

type Step = { readonly title: string; readonly hint: string; readonly drawing: ReactNode }

// A small drawing of the real control (DESIGN §10.45: Bricolage, --radius-key).
function Drawing({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden="true" className="flex h-tap shrink-0 items-center gap-6 rounded-key border border-line bg-field px-12 type-secondary text-ink">
      {children}
    </span>
  )
}

function Steps({ steps }: { steps: readonly Step[] }) {
  return (
    <ol className="flex flex-col">
      {steps.map((step, i) => (
        <li key={step.title} className="flex items-center gap-14 py-12">
          {/* A digit in a column: Roboto Flex (assertion 25); the list itself carries the number. The frame's 15/600 title has no role; the quiet card head is nearest. */}
          <span aria-hidden="true" className="flex size-initials-dense shrink-0 items-center justify-center rounded-pill bg-field type-secondary text-ink">
            <span className="type-figure-inline">{i + 1}</span>
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="type-card-title text-ink">{step.title}</span>
            <span className="type-secondary text-ink-secondary">{step.hint}</span>
          </span>
          {step.drawing}
        </li>
      ))}
    </ol>
  )
}

// With groups (14-install-ios-2): install, then move every group with one link.
export const MOVE_GUIDE = 'The Home Screen app starts fresh'
const MOVE_STEPS: readonly Step[] = [
  {
    title: 'Wait until it says “Up to date”',
    hint: 'Then everyone has your entries, and nothing is left only in this browser',
    drawing: (
      <Drawing>
        <svg aria-hidden="true" viewBox="0 0 7 7" className="size-sync-dot shrink-0 text-ink-secondary">
          <circle cx="3.5" cy="3.5" r="3.5" fill="currentColor" />
        </svg>
        <span className="text-ink-secondary">Up to date</span>
      </Drawing>
    ),
  },
  {
    title: 'Add Tally to your Home Screen',
    hint: 'Tap Share, then “Add to Home Screen”, then “Add”',
    drawing: (
      <Drawing>
        <Share size={18} />
      </Drawing>
    ),
  },
  {
    title: 'Here, copy your move link',
    hint: 'Your own sheet, “Move to another phone”. One link covers every group',
    drawing: (
      <Drawing>
        <LinkIcon size={14} />
        Copy
      </Drawing>
    ),
  },
  { title: 'In the Home Screen app, paste it', hint: '“I have an invite link”, paste. All your groups join', drawing: <Drawing>Join</Drawing> },
]

export function MoveGuide({ onDone }: { onDone: () => void }) {
  return (
    <>
      <p className="type-body text-ink-secondary">On iPhone, Tally on your Home Screen shares nothing with your browser. It opens empty, like a new phone. One link brings all your groups across.</p>
      <Steps steps={MOVE_STEPS} />
      <button type="button" onClick={onDone} className={CONFIRM}>
        Start
      </button>
      <p className="type-secondary text-ink-secondary">Keep using Tally here until the Home Screen app has your groups. Nothing is lost here.</p>
    </>
  )
}

// With no groups yet (14-install-ios-new-3): three taps, before adding anything.
const STEPS_TITLE = 'Add Tally to your Home Screen'
const INSTALL_STEPS: readonly Step[] = [
  {
    title: 'Tap the Share button',
    hint: 'In your browser’s toolbar or menu',
    drawing: (
      <Drawing>
        <Share size={18} />
      </Drawing>
    ),
  },
  {
    title: 'Tap “Add to Home Screen”',
    hint: 'Scroll the list if you don’t see it',
    drawing: (
      <Drawing>
        Add to Home Screen
        <SquarePlus size={14} />
      </Drawing>
    ),
  },
  { title: 'Tap “Add”', hint: 'Top right. Tally appears with your other apps', drawing: <Drawing>Add</Drawing> },
]

function StepsGuide({ onDone }: { onDone: () => void }) {
  return (
    <>
      <p className="type-body text-ink-secondary">Three taps in your browser. Do it now: on iPhone the Home Screen app starts empty and shares nothing with your browser.</p>
      <Steps steps={INSTALL_STEPS} />
      <button type="button" onClick={onDone} className={CONFIRM}>
        Got it
      </button>
      <p className="type-secondary text-ink-secondary">Then open Tally from your Home Screen and start there.</p>
    </>
  )
}

// First run and the empty group list on an iPhone browser (14-install-ios-new-1, -2): a quiet
// card, the whole of it a button, that opens the three steps.
export function InstallFirst() {
  const facts = useInstall()
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLElement | null>(null)
  if (facts === undefined || !installFirst(facts)) return null
  return (
    <>
      <button
        type="button"
        onClick={(event) => {
          opener.current = event.currentTarget
          setOpen(true)
        }}
        className={`focus-ring flex w-full items-center gap-12 rounded-row bg-surface px-14 py-12 text-left ${RELEASE} hover:bg-field active:bg-selected`}
      >
        <span aria-hidden="true" className="flex size-initials-row shrink-0 items-center justify-center rounded-pill bg-field text-ink-secondary">
          <SquarePlus size={16} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          {/* The frame's 14/600: the section label's size and weight, in ink. */}
          <span className="type-section-label text-ink">On iPhone? Add Tally to your Home Screen first</span>
          <span className="type-secondary text-ink-secondary">The Home Screen app starts empty, so do it before you add anything.</span>
        </span>
        <span className="text-ink-secondary">
          <ChevronRight size={16} />
        </span>
      </button>
      {open && (
        <SheetFrame title={STEPS_TITLE} onClose={() => setOpen(false)} returnTo={opener}>
          <StepsGuide onDone={() => setOpen(false)} />
        </SheetFrame>
      )}
    </>
  )
}
