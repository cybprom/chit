// A form's command: inactive until its input is there, saying what is missing; then the
// command itself (DESIGN §3 States). Confirm style, never a money move (DESIGN §4), so it
// carries no signal.
export type FormCommand = { readonly words: string; readonly ready: boolean }

export const continueCommand = (name: string): FormCommand =>
  name.trim() === '' ? { words: 'Type a name to continue', ready: false } : { words: `Continue as ${name.trim()}`, ready: true }

// `people` counts everyone added besides you.
export function createCommand(name: string, people: number): FormCommand {
  const named = name.trim() !== ''
  if (!named && people === 0) return { words: 'Name the group and add someone', ready: false }
  if (!named) return { words: 'Name the group', ready: false }
  if (people === 0) return { words: 'Add at least one person', ready: false }
  return { words: `Create ${name.trim()}`, ready: true }
}
