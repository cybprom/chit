// 06-add-expense-sheet-when: Today and Yesterday first, one tap each; then any day in the past
// year, on a month strip and a day grid, confirmed by "Use …". A date is words (DESIGN §4);
// the grid's digits are picked like keys, so they are figures (DESIGN §6 ruling 4).
import { type RefObject, useState } from 'react'
import type { FormCommand } from '../commands.ts'
import { Command } from '../ui/Command.tsx'
import { SheetFrame, useSheetClose } from '../ui/Sheet.tsx'
import { Words } from '../ui/Words.tsx'
import { dateName, dateWords, daysBefore, type Month, monthDays, monthKey, monthsBack, shortDate } from '../when.ts'

const RELEASE = 'transition-colors duration-(--duration-release) ease-release'
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

type Props = { date: string; today: string; onPick: (date: string) => void; onClose: () => void; returnTo: RefObject<HTMLElement | null> }

function Quick({ date, words, today, current, onPick }: { date: string; words: string; today: string; current: string; onPick: (date: string) => void }) {
  const close = useSheetClose()
  const on = date === current
  return (
    <button
      type="button"
      aria-current={on || undefined}
      onClick={() => close(() => onPick(date))}
      className={`focus-ring flex min-w-0 flex-1 flex-col items-start rounded-field border border-line px-14 py-12 text-left ${RELEASE} ${on ? 'bg-selected' : 'hover:bg-field active:bg-selected'}`}
    >
      <span className="type-row-name-move text-ink">{words}</span>
      <span className="type-secondary text-ink-secondary">
        <Words text={shortDate(date, today)} />
      </span>
    </button>
  )
}

function Months({ months, shown, onShow }: { months: readonly Month[]; shown: string; onShow: (key: string) => void }) {
  return (
    <div className="grid shrink-0 grid-cols-6 gap-6">
      {months.map((month) => {
        const on = month.key === shown
        return (
          <button
            key={month.key}
            type="button"
            aria-pressed={on}
            aria-label={month.name}
            onClick={() => onShow(month.key)}
            className={`focus-ring flex min-h-tap flex-col items-center justify-center rounded-key py-4 ${RELEASE} ${on ? 'border-ink bg-selected' : 'bg-field hover:bg-chip-hover active:bg-selected'}`}
          >
            <span className="type-section-label text-ink">{month.short}</span>
            <span className="type-caption text-ink-secondary">
              <Words text={String(month.year)} />
            </span>
          </button>
        )
      })}
    </div>
  )
}

function Grid({ month, today, picked, onPick }: { month: Month; today: string; picked: string; onPick: (date: string) => void }) {
  const { lead, days } = monthDays(month, today)
  return (
    <div className="flex shrink-0 flex-col">
      <div aria-hidden="true" className="grid grid-cols-7 pb-4">
        {WEEKDAYS.map((day, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed row of letters, two of them alike
          <span key={i} className="text-center type-caption text-ink-secondary">
            {day}
          </span>
        ))}
      </div>
      <ul className="grid grid-cols-7">
        {Array.from({ length: lead }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: empty cells before the first
          <li key={`lead-${i}`} />
        ))}
        {days.map((day) => (
          <li key={day.date} className="flex justify-center">
            {day.future ? (
              // Days after today cannot be picked: their digits are --placeholder (DESIGN §1).
              <span className="flex size-tap items-center justify-center type-body text-placeholder">
                <span className="type-figure-plain">{day.day}</span>
              </span>
            ) : (
              // Today is ringed with the 1.5px ink border; the picked day is also filled --selected.
              <button
                type="button"
                aria-label={dateName(day.date)}
                aria-current={day.date === today ? 'date' : undefined}
                aria-pressed={day.date === picked}
                onClick={() => onPick(day.date)}
                className={`focus-ring flex size-tap items-center justify-center rounded-pill type-body text-ink ${RELEASE} ${day.date === today || day.date === picked ? 'border-ink' : ''} ${day.date === picked ? 'bg-selected' : 'hover:bg-field active:bg-selected'}`}
              >
                <span className="type-figure-plain">{day.day}</span>
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

// "Use today" mid-sentence; a date as it would show on the When row.
const pickWords = (date: string, today: string): string => {
  const words = dateWords(date, today)
  return `Use ${words === 'Today' || words === 'Yesterday' ? words.toLowerCase() : words}`
}

function Use({ picked, today, onPick }: { picked: string; today: string; onPick: (date: string) => void }) {
  const close = useSheetClose()
  const command: FormCommand = { words: pickWords(picked, today), ready: true }
  return <Command command={command} onClick={() => close(() => onPick(picked))} />
}

export function WhenSheet({ date, today, onPick, onClose, returnTo }: Props) {
  const months = monthsBack(today)
  const [picked, setPicked] = useState(date)
  const [shown, setShown] = useState(() => (months.some((m) => m.key === monthKey(date)) ? monthKey(date) : monthKey(today)))
  const month = months.find((m) => m.key === shown) ?? months[months.length - 1]
  return (
    <SheetFrame title="When was it?" onClose={onClose} returnTo={returnTo} tall footer={<Use picked={picked} today={today} onPick={onPick} />}>
      <div className="flex shrink-0 gap-10">
        <Quick date={today} words="Today" today={today} current={date} onPick={onPick} />
        <Quick date={daysBefore(today, 1)} words="Yesterday" today={today} current={date} onPick={onPick} />
      </div>
      <h3 className="type-section-label text-ink-secondary">Or any day in the past year</h3>
      <Months months={months} shown={shown} onShow={setShown} />
      {month !== undefined && (
        <>
          <p className="type-card-title text-ink">
            <Words text={month.name} />
          </p>
          <Grid month={month} today={today} picked={picked} onPick={setPicked} />
        </>
      )}
    </SheetFrame>
  )
}
