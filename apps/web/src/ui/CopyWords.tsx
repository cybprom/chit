// "Copied" in place of "Copy" (DESIGN §3 Motion 15): the old word goes at once, the new fades in
// out of a blur as the words over the total; the control keeps the width of the longer word.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { fadeIn } from './motion.ts'

// How long "Copied" stays: a starting point, to be settled on a phone (DESIGN §3 Motion 15).
const COPIED_FOR = 2000

// What was copied last (a link, a person), until it comes back after a while.
export function useCopiedKey(): readonly [string | null, (key: string | null) => void] {
  const [key, setKey] = useState<string | null>(null)
  useEffect(() => {
    if (key === null) return
    const timer = setTimeout(() => setKey(null), COPIED_FOR)
    return () => clearTimeout(timer)
  }, [key])
  return [key, setKey]
}

// Copied, for this link only: a new link is "Copy" again at once.
export function useCopied(link: string): readonly [boolean, (copied: boolean) => void] {
  const [key, setKey] = useCopiedKey()
  return [key === link, (done: boolean) => setKey(done ? link : null)]
}

// The shown word, and the other drawn unseen in the same cell by CSS (`copy-words`), so the width
// is the longer's and the page's text holds only the word shown. `still`: on a card that must not
// move (ADR-0025 rule 5), the word changes at once.
export function CopyWords({ copied, rest, done, link = '', still = false }: { copied: boolean; rest: string; done: string; link?: string; still?: boolean }) {
  const word = useRef<HTMLSpanElement>(null)
  const was = useRef({ copied, link })
  useLayoutEffect(() => {
    const before = was.current
    was.current = { copied, link }
    if (still || before.copied === copied || before.link !== link) return
    if (word.current !== null) fadeIn(word.current)
  })
  return (
    <span className="copy-words grid justify-items-center" data-other={copied ? rest : done}>
      <span ref={word} data-word={copied ? 'done' : 'rest'} className="col-start-1 row-start-1">
        {copied ? done : rest}
      </span>
    </span>
  )
}
