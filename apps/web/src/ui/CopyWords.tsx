// "Copied" in place of "Copy" (DESIGN §3 Motion 15): the old word goes at once, the new fades in
// out of a blur as the words over the total; the control keeps the width of the longer word.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { fadeIn } from './motion.ts'

// How long "Copied" stays: a starting point, to be settled on a phone (DESIGN §3 Motion 15).
const COPIED_FOR = 2000

// Copied, for this link only: a new link is "Copy" again at once; otherwise it comes back after a while.
export function useCopied(link: string): readonly [boolean, (copied: boolean) => void] {
  const [copiedLink, setCopiedLink] = useState<string | null>(null)
  const copied = copiedLink === link
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopiedLink(null), COPIED_FOR)
    return () => clearTimeout(timer)
  }, [copied])
  return [copied, (done: boolean) => setCopiedLink(done ? link : null)]
}

// Both words in one cell, the one not shown hidden, so the width is the longer's. `still`: on a
// card that must not move (ADR-0025 rule 5), the word changes at once.
export function CopyWords({ copied, rest, done, link = '', still = false }: { copied: boolean; rest: string; done: string; link?: string; still?: boolean }) {
  const restWord = useRef<HTMLSpanElement>(null)
  const doneWord = useRef<HTMLSpanElement>(null)
  const was = useRef({ copied, link })
  useLayoutEffect(() => {
    const before = was.current
    was.current = { copied, link }
    if (still || before.copied === copied || before.link !== link) return
    const shown = copied ? doneWord.current : restWord.current
    if (shown !== null) fadeIn(shown)
  })
  return (
    <span className="grid justify-items-center">
      <span ref={restWord} data-word="rest" className={`col-start-1 row-start-1 ${copied ? 'invisible' : ''}`}>
        {rest}
      </span>
      <span ref={doneWord} data-word="done" className={`col-start-1 row-start-1 ${copied ? '' : 'invisible'}`}>
        {done}
      </span>
    </span>
  )
}
