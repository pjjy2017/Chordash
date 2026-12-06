// Keyboard shortcuts for file commands: Ctrl+S etc., ⌘S etc. on a Mac (web version on a Mac).

const SHORTCUTS: Record<string, string> = {
  n: 'new',
  o: 'open',
  s: 'save',
  'shift+s': 'saveAs',
  p: 'exportPdf',
  h: 'replace'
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
