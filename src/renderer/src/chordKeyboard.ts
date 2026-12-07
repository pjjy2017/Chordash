// Phone chord keyboard (ROADMAP 1.2): on touch screens, typing into the editor brings up the app's
// own keys for chords instead of the phone keyboard, which hides most of these symbols.
// Lines of free text — lyrics (_), text above (^), title/key, sections, memos, comments — get the
// phone keyboard back by themselves; "가" switches to it by hand for the current line.

import { deleteCharBackward } from '@codemirror/commands'
import { diatonicChords, endBarEdit, suggestionText, type Key } from '../../core'
import type { ChordEditor } from './editor'
import { installIcons } from './icons'
import { KEY_NAMES } from './keyNames'

const ENABLED = 'chordash.chordKeyboard'

/** Lines (or the rest of a line after ` _` / ` ^ `) where words are typed, not chords. */
const TEXT_LINE = /^\s*(?:_|\^|l:|lyric:|title:|key:|\[|\{|\/\/|")/i

/**
 * Key rows. A key is [symbol, text to type] or a named action. Keys show their symbol big and
 * its name small (from KEY_NAMES), like the keycaps in the help.
 */
type KeyDef =
  [symbol: string, text: string] | { action: Action; label: string; sub?: string; wide?: number }
type Action = 'text' | 'backspace' | 'space' | 'bar' | 'end' | 'enter' | 'lyrics'

const typed = (symbol: string, text = symbol): KeyDef => [symbol, text]

const ROWS: KeyDef[][] = [
  ['C', 'D', 'E', 'F', 'G', 'A', 'B'].map((n) => typed(n)),
  [typed('♭', 'b'), typed('♯', '#'), typed('-'), typed('^'), typed('%'), typed('o'), typed('+')],
  [typed('7'), typed('9'), typed('6'), typed('11'), typed('13'), typed('s'), typed('/')],
  [
    typed("'"),
    typed('*'),
    typed('('),
    typed(')'),
    typed(':'),
    typed('nc'),
    { action: 'lyrics', label: '_', sub: '가사' }
  ],
  [
    { action: 'text', label: '가', sub: '글자' },
    { action: 'backspace', label: '⌫' },
    { action: 'space', label: '␣', sub: '띄움', wide: 1.4 },
    { action: 'bar', label: ',', sub: '마디', wide: 2.2 },
    { action: 'end', label: '.', sub: KEY_NAMES['.'] },
    { action: 'enter', label: '⏎' }
  ]
]

/** A short buzz under the finger on a key, like a phone keyboard (Android; others ignore it). */
function tick(): void {
  try {
    navigator.vibrate?.(8)
  } catch {
    // No vibration.
  }
}

export function installChordKeyboard(editor: ChordEditor, songKey: () => Key | null): void {
  const touch = window.matchMedia('(pointer: coarse)')
  const app = document.getElementById('app')!
  const toggle = document.getElementById('chord-keyboard-toggle') as HTMLInputElement
  const panel = document.createElement('div')
  panel.className = 'chord-keyboard'
  panel.setAttribute('role', 'group')
  panel.setAttribute('aria-label', '코드 키보드')
  panel.hidden = true
  const suggestions = document.createElement('div')
  suggestions.className = 'ck-suggestions'
  // Like a phone keyboard's own: puts the keys away, so the 입력 / 악보 / 곡 tabs come back.
  const hide = document.createElement('button')
  hide.type = 'button'
  hide.className = 'ck-hide'
  hide.title = '키보드 내리기'
  hide.setAttribute('aria-label', '키보드 내리기')
  hide.innerHTML =
    '<span class="icon" data-icon="keyboard"></span><span class="icon" data-icon="chevron-down"></span>'
  installIcons(hide)
  hide.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    view.contentDOM.blur()
  })
  const top = document.createElement('div')
  top.className = 'ck-top'
  top.append(suggestions, hide)
  panel.append(top)
  document.querySelector('.view-tabs')!.before(panel)

  let enabled = true
  try {
    enabled = localStorage.getItem(ENABLED) !== 'off'
  } catch {
    // Default: on.
  }
  toggle.checked = enabled
  /** Line where "가" asked for the phone keyboard; cleared when the cursor leaves it. */
  let textLine: number | null = null

  const { view } = editor
  const type = (text: string): void => {
    view.dispatch(view.state.replaceSelection(text), { scrollIntoView: true })
  }

  /** Re-focusing makes the phone show or hide its keyboard for the new input mode. */
  function refocus(): void {
    view.contentDOM.blur()
    view.focus()
  }

  function act(def: KeyDef): void {
    if (Array.isArray(def)) return type(def[1])
    const line = view.state.doc.lineAt(view.state.selection.main.head)
    switch (def.action) {
      case 'backspace':
        deleteCharBackward(view)
        return
      case 'space':
        return type(' ')
      case 'bar':
        return type(', ')
      case 'end': {
        // 마디 then 끝: the dot replaces the barline just typed (no empty last bar).
        const { head, empty } = view.state.selection.main
        if (!empty) return type('.')
        const { remove, insert } = endBarEdit(line.text.slice(0, head - line.from))
        view.dispatch({
          changes: { from: head - remove, to: head, insert },
          selection: { anchor: head - remove + insert.length },
          scrollIntoView: true
        })
        return
      }
      case 'enter':
        return type('\n')
      case 'lyrics':
        type(line.text.trim() ? ' _ ' : '_ ')
        textLine = line.number
        return update(true)
      case 'text':
        textLine = line.number
        return update(true)
    }
  }

  for (const row of ROWS) {
    const rowEl = document.createElement('div')
    rowEl.className = 'ck-row'
    for (const def of row) {
      const key = document.createElement('button')
      key.type = 'button'
      const symbol = Array.isArray(def) ? def[0] : def.label
      const name = Array.isArray(def) ? KEY_NAMES[def[1]] : def.sub
      const main = document.createElement('span')
      main.className = 'ck-main'
      main.textContent = symbol
      key.append(main)
      if (name && name !== symbol) {
        const sub = document.createElement('span')
        sub.className = 'ck-sub'
        sub.textContent = name
        key.append(sub)
      }
      if (!Array.isArray(def)) {
        key.classList.add('ck-' + def.action)
        if (def.wide) key.style.flexGrow = String(def.wide)
      }
      // Keep the editor focused: act on pointer down and stop the button taking focus.
      key.addEventListener('pointerdown', (e) => {
        e.preventDefault()
        tick()
        act(def)
        if (!Array.isArray(def) && def.action === 'backspace') {
          // Hold to keep deleting: after a short pause, one character every 70 ms.
          let repeat = 0
          const start = window.setTimeout(() => {
            repeat = window.setInterval(() => deleteCharBackward(view), 70)
          }, 400)
          const stop = (): void => {
            window.clearTimeout(start)
            window.clearInterval(repeat)
          }
          for (const type of ['pointerup', 'pointerleave', 'pointercancel'])
            key.addEventListener(type, stop, { once: true })
        }
      })
      key.addEventListener('click', (e) => e.preventDefault())
      rowEl.append(key)
    }
    panel.append(rowEl)
  }

  let shownKey = ''
  function showSuggestions(): void {
    const key = songKey()
    const id = key ? JSON.stringify(key) : ''
    if (id === shownKey) return
    shownKey = id
    suggestions.replaceChildren(
      ...(key ? diatonicChords(key) : []).map((s) => {
        const chip = document.createElement('button')
        chip.type = 'button'
        chip.textContent = s.label
        chip.addEventListener('pointerdown', (e) => {
          e.preventDefault()
          tick()
          const head = view.state.selection.main.head
          const line = view.state.doc.lineAt(head)
          type(suggestionText(line.text.slice(0, head - line.from), s.input))
        })
        return chip
      })
    )
    suggestions.hidden = !key
  }

  /**
   * Chord keys for chord lines, the phone keyboard for text; nothing without focus.
   * Out of focus the editor stays in "none", so a tap never pops the phone keyboard up first;
   * when the tapped line wants words, the phone keyboard is asked for after the fact.
   */
  function update(force = false): void {
    const active = enabled && touch.matches
    const focused = view.hasFocus
    const head = view.state.selection.main.head
    const line = view.state.doc.lineAt(head)
    if (textLine !== null && textLine !== line.number) textLine = null
    const beforeCursor = line.text.slice(0, head - line.from)
    const wordsHere =
      TEXT_LINE.test(line.text) || /(?:^|\s)[_^]\s/.test(beforeCursor) || textLine !== null
    const mode = !active ? 'text' : !focused ? 'none' : wordsHere ? 'text' : 'none'
    const changed = mode !== currentMode
    currentMode = mode
    editor.setInputMode(mode)
    if (focused && (changed || force)) refocus()
    const open = active && mode === 'none' && focused
    panel.hidden = !open
    app.classList.toggle('chord-keys-open', open)
    if (open) showSuggestions()
  }
  let currentMode: 'none' | 'text' = 'text'

  // Never change the editor from inside its own update: wait for it to finish.
  const later = (): void => void Promise.resolve().then(() => update())
  editor.onUpdate(later)
  touch.addEventListener('change', () => update())
  update()
  toggle.addEventListener('change', () => {
    enabled = toggle.checked
    try {
      localStorage.setItem(ENABLED, enabled ? 'on' : 'off')
    } catch {
      // Only for this session.
    }
    update(true)
  })
  // Leaving the editor (e.g. tapping the title field) closes the keys.
  view.contentDOM.addEventListener('blur', () => window.setTimeout(() => update(), 0))
}
