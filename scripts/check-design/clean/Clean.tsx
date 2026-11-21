// Near-misses that must pass. See issue #123 for why focus-ring is a utility.
/* rounded-lg in a comment is not a class */
const url = 'https://example.com/a#top'
export const A = () => (
  <div className="flex gap-px border-l-3 border-l-action px-6 type-row text-ink">
    <button
      type="button"
      className="focus-ring focus-on-action transition-colors duration-(--duration-flip) ease-standard bg-action text-on-action"
    >
      PAY THEO 18.00
    </button>
    <span className={`focus-ring-in ${url ? 'rail-attend' : 'rule-nontext'} text-attend-text`}>Theo's string</span>
  </div>
)
