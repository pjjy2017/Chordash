// Keyboard shortcuts for file commands: Ctrl+S etc., ⌘S etc. on a Mac (web version on a Mac).

const SHORTCUTS: Record<string, string> = {
  n: 'new',
  o: 'open',
  s: 'save',
  'shift+s': 'saveAs',
  p: 'exportPdf',
  h: 'replace',
  k: 'palette'
}

type Keys = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>

/** Whether this is a Mac (or iPad/iPhone with a keyboard), where ⌘ takes the place of Ctrl. */
export const isMac = (): boolean =>
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent)

/** The command a key press asks for, or null. */
export function shortcutCommand(e: Keys, mac: boolean): string | null {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
  if (!mod || e.altKey) return null
  return SHORTCUTS[(e.shiftKey ? 'shift+' : '') + e.key.toLowerCase()] ?? null
}

/** "Ctrl+Shift+S" written the Mac way, "⇧⌘S" (menus, button tips). */
export const macKeys = (text: string): string =>
  text.replace(/Ctrl\+Shift\+(\w)/g, '⇧⌘$1').replace(/Ctrl\+(\w)/g, '⌘$1')

/** ⌘N (new window) and ⌘H (hide) belong to the Mac browser: a web page never gets them. */
const BROWSER_ONLY = /Ctrl\+[NH]\b/

/**
 * On a Mac, shows ⌘ instead of Ctrl in the page's tips, menus and placeholders, and leaves out
 * the shortcuts the browser keeps for itself.
 */
export function showMacKeys(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[title*="Ctrl"]').forEach((e) => {
    e.title = macKeys(e.title.replace(/\s*\(Ctrl\+[NH]\)/, ''))
  })
  root.querySelectorAll<HTMLElement>('kbd').forEach((e) => {
    if (BROWSER_ONLY.test(e.textContent ?? '')) e.remove()
    else if (e.textContent?.includes('Ctrl')) e.textContent = macKeys(e.textContent)
  })
  root
    .querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[placeholder*="Ctrl"]')
    .forEach((e) => (e.placeholder = macKeys(e.placeholder)))
}
