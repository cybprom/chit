import type { ReactNode } from 'react'

// Several spans a screen reader meets as one stop, the size of the whole box. WebKit knows
// the role `text`, so VoiceOver reads the label alone; other browsers fall through to `img`.
export function OneItem({ label, className, children }: { label: string; className: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: it holds text, not a picture
    // biome-ignore lint/a11y/useValidAriaRole: `text` is WebKit's, and `img` is its valid fallback
    <div role="text img" aria-label={label} className={className}>
      {children}
    </div>
  )
}

// A row of money as one sentence: "Theo B., you pay Theo 18.00".
export function rowLabel(title: string, line: string | null, amount: string | null): string {
  const said = line === null || line === '' ? title : `${title}, ${line.replace(/^You\b/, 'you')}`
  return amount === null ? said : `${said} ${amount}`
}
