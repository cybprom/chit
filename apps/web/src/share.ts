// The OS share sheet (Web Share API), or the clipboard where there is none (DESIGN §10.5,
// §10.37). The text carries any link itself, so a target that drops `url` loses nothing.
export const canShare = (): boolean => typeof navigator.share === 'function'

export type Shared = 'shared' | 'copied' | 'cancelled'

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export async function shareText(text: string): Promise<Shared> {
  if (canShare()) {
    try {
      await navigator.share({ text })
      return 'shared'
    } catch {
      // Dismissed, or refused: the person is still on the screen, nothing to say.
      return 'cancelled'
    }
  }
  return (await copyText(text)) ? 'copied' : 'cancelled'
}
