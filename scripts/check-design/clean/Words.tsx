// confirm( and getHours() in a comment are not calls.
const confirmPayment = (id: string) => id
const dateOnly = new Intl.DateTimeFormat('en', { weekday: 'short', day: 'numeric', month: 'short' })
export const A = ({ onConfirm }: { onConfirm: () => void }) => (
  <dialog open>
    <button type="button" className="focus-ring" onClick={onConfirm}>
      Yes, it arrived {confirmPayment('a')} {dateOnly.format(new Date(0))}
    </button>
    <span>Confirm the hour and minute later</span>
  </dialog>
)
