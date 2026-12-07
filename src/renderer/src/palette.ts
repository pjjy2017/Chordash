// 명령 찾기 (Ctrl+K / ⌘K, 2026-12-07): type part of a command's name and press Enter, instead of
// looking through the toolbar and the ⋯ menu. The list is made from the page's own buttons and
// menu items (data-command), so it never falls out of step with them.

export interface PaletteEntry {
  command: string
  label: string
  /** Shortcut shown on the right, e.g. `Ctrl+S`. */
  keys: string
}

const plain = (text: string): string => text.toLowerCase().replace(/\s+/g, '')

/**
 * Entries whose name holds the query (case and spaces ignored); names that start with it come
 * first, then the original order.
 */
export function matchCommands(entries: PaletteEntry[], query: string): PaletteEntry[] {
  const q = plain(query)
  if (!q) return entries
  const hits = entries.filter((e) => plain(e.label).includes(q) || e.command.toLowerCase() === q)
  return [
    ...hits.filter((e) => plain(e.label).startsWith(q)),
    ...hits.filter((e) => !plain(e.label).startsWith(q))
  ]
}

/** The page's commands, once each, without those this platform or screen does not offer. */
export function collectCommands(root: ParentNode = document): PaletteEntry[] {
  const seen = new Set<string>()
  const entries: PaletteEntry[] = []
  const fine = matchMedia('(pointer: fine)').matches
  for (const el of root.querySelectorAll<HTMLElement>('[data-command]')) {
    const command = el.dataset.command!
    if (seen.has(command) || command === 'palette') continue
    if (el.closest('.view-tabs, dialog')) continue
    if (el.matches('[data-needs][hidden], [data-unless][hidden]')) continue
    if (fine && el.matches('.touch-only')) continue
    const label = labelOf(el)
    if (!label) continue
    seen.add(command)
    entries.push({ command, label, keys: el.querySelector('kbd')?.textContent?.trim() ?? '' })
  }
  return entries
}

/** What a button or menu item is called: its words, or the first part of its tip. */
function labelOf(el: HTMLElement): string {
  const copy = el.cloneNode(true) as HTMLElement
  copy.querySelectorAll('kbd, .menu-check, .menu-mark, .saved-at, small').forEach((e) => e.remove())
  const words = copy.textContent?.replace(/\s+/g, ' ').trim() ?? ''
  if (words && words.length > 1 && words !== 'PDF' && words !== 'JPG') return words
  const tip = el.getAttribute('aria-label') || el.title || words
  const name = tip.split(/[:(]/)[0].trim()
  return name === 'PDF' || name === 'JPG' ? `${name}로 내보내기` : name
}

/** Opens the command finder; runs the chosen command. */
export function openPalette(run: (command: string) => void): void {
  const entries = collectCommands()
  const dialog = document.createElement('dialog')
  dialog.className = 'import-dialog palette-dialog'
  dialog.setAttribute('aria-label', '명령 찾기')
  const input = document.createElement('input')
  input.type = 'search'
  input.className = 'palette-input'
  input.placeholder = '무엇을 할까요? (예: 조옮김, PDF, 셋리스트)'
  input.setAttribute('aria-label', '명령 이름')
  input.setAttribute('role', 'combobox')
  input.setAttribute('aria-expanded', 'true')
  input.setAttribute('aria-controls', 'palette-list')
  input.spellcheck = false
  input.autocomplete = 'off'
  const list = document.createElement('ul')
  list.id = 'palette-list'
  list.className = 'palette-list'
  list.setAttribute('role', 'listbox')
  let shown: PaletteEntry[] = []
  let at = 0
  let chosen: string | null = null

  function render(): void {
    shown = matchCommands(entries, input.value)
    at = Math.min(at, Math.max(0, shown.length - 1))
    list.replaceChildren(
      ...shown.map((entry, i) => {
        const li = document.createElement('li')
        li.setAttribute('role', 'option')
        li.setAttribute('aria-selected', String(i === at))
        li.id = `palette-${i}`
        const name = document.createElement('span')
        name.textContent = entry.label
        li.append(name)
        if (entry.keys) {
          const kbd = document.createElement('kbd')
          kbd.textContent = entry.keys
          li.append(kbd)
        }
        li.addEventListener('mousemove', () => {
          if (at !== i) {
            at = i
            render()
          }
        })
        li.addEventListener('click', () => choose(i))
        return li
      })
    )
    if (shown.length === 0) {
      const none = document.createElement('li')
      none.className = 'palette-none'
      none.textContent = '그런 명령이 없어요.'
      list.append(none)
    }
    input.setAttribute('aria-activedescendant', shown.length ? `palette-${at}` : '')
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }

  function choose(i: number): void {
    chosen = shown[i]?.command ?? null
    dialog.close()
  }

  input.addEventListener('input', () => {
    at = 0
    render()
  })
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const n = shown.length
      if (n) at = (at + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
      render()
    } else if (e.key === 'Enter') {
      e.preventDefault()
      choose(at)
    } else if (e.key === 'Escape') {
      // A search box would only clear itself on the first Esc.
      e.preventDefault()
      dialog.close()
    }
  })
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close() // a click on the backdrop
  })
  dialog.addEventListener('close', () => {
    dialog.remove()
    if (chosen) run(chosen)
  })
  dialog.append(input, list)
  document.body.append(dialog)
  render()
  dialog.showModal()
  input.focus()
}
