// Stop-time panel (1.8.1): the bar under the cursor as 16 boxes above the editor (12 in 3/4 and
// 6/8, from the song's `time:` line — 2026-12-13). Tap a box, then
// type x (a hit) or a chord name; the bar is written as `<1C7, 7x, 13F7>`.

import {
  diatonicChords,
  meterBeat,
  meterSteps,
  setHeaderLine,
  stepCounts,
  stopSteps,
  stopTimeText,
  type Bar,
  type Meter,
  type StopStep
} from '../../core'
import type { ChordEditor } from './editor'

interface Found {
  bar: Bar
  /** Where the bar's line starts in the document. */
  lineFrom: number
}

export function initStopTime(
  editor: ChordEditor,
  toggle: HTMLButtonElement,
  panel: HTMLElement
): void {
  const where = panel.querySelector<HTMLElement>('.stop-where')!
  const grid = panel.querySelector<HTMLElement>('.stop-grid')!
  const chordInput = panel.querySelector<HTMLInputElement>('.stop-chord')!
  const chips = panel.querySelector<HTMLElement>('.stop-chips')!
  const meterSelect = panel.querySelector<HTMLSelectElement>('.stop-meter select')!
  let cells: HTMLButtonElement[] = []
  let meter: Meter = '4/4'

  /** The boxes for the song's meter, a group per beat, each saying how it is counted aloud. */
  function buildGrid(): void {
    const counts = stepCounts(meter)
    const per = meterBeat(meter)
    const unit = meter === '6/8' ? 8 : 4
    grid.style.setProperty('--beats', String(counts.length / per))
    grid.style.setProperty('--per', String(per))
    cells = counts.map((count, i) => {
      const cell = document.createElement('button')
      cell.type = 'button'
      cell.className = 'stop-cell'
      cell.dataset.step = String(i)
      cell.dataset.count = count
      // `1 e & a` by quarters (2026-12-08); in 6/8 eighths are counted 1 & 2 & … 6 &.
      const beat = Math.floor(i / (unit === 8 ? 2 : 4)) + 1
      cell.title = `${beat}박${count === String(beat) ? '' : ' ' + count} — ${i + 1}번 칸`
      return cell
    })
    const groups = Array.from({ length: counts.length / per }, (_, b) => {
      const group = document.createElement('div')
      group.className = 'stop-beat'
      group.append(...cells.slice(b * per, (b + 1) * per))
      return group
    })
    grid.replaceChildren(...groups)
    meterSelect.value = meter
  }
  buildGrid()

  let open = false
  let selected = 0
  let found: Found | null = null
  let steps: StopStep[] = Array(16).fill(null)

  function barAtCursor(): Found | null {
    const { from } = editor.selection()
    const line = editor.view.state.doc.lineAt(from)
    const column = from - line.from
    for (const section of editor.parsed().document.sections) {
      for (const item of section.items) {
        if (item.type !== 'bars' || item.line !== line.number) continue
        const bar = item.bars.find((b) => column >= b.from && column <= b.to)
        if (bar) return { bar, lineFrom: line.from }
      }
    }
    return null
  }

  function render(): void {
    const songMeter = editor.parsed().document.time ?? '4/4'
    if (songMeter !== meter) {
      meter = songMeter
      selected = Math.min(selected, meterSteps(meter) - 1)
      buildGrid()
    }
    found = barAtCursor()
    steps = found ? stopSteps(found.bar, meter) : Array(meterSteps(meter)).fill(null)
    panel.classList.toggle('no-bar', !found)
    where.textContent = found
      ? found.bar.rhythm
        ? '스톱타임 마디'
        : '보통 마디 — 칸을 고치면 스톱타임이 돼요'
      : '악보 줄의 마디에 커서를 두세요'
    cells.forEach((cell, i) => {
      const s = steps[i]
      // A chord name sits in a label that may run over the empty boxes after it.
      if (s === null) cell.replaceChildren()
      else {
        const label = document.createElement('span')
        label.className = 'stop-label'
        label.textContent = s
        cell.replaceChildren(label)
      }
      cell.classList.toggle('hit', s === 'x')
      cell.classList.toggle('has-chord', s !== null && s !== 'x')
      cell.classList.toggle('selected', i === selected)
      cell.disabled = !found
    })
    const s = steps[selected]
    if (document.activeElement !== chordInput) chordInput.value = s && s !== 'x' ? s : ''
    chordInput.disabled = !found
    renderChips()
  }

  /** Chords to tap into the chosen box: the ones on this line first, then the key's own. */
  let chipsFor = ''
  function renderChips(): void {
    const doc = editor.parsed().document
    const line = found
      ? doc.sections
          .flatMap((section) => section.items)
          .find((item) => item.type === 'bars' && item.bars.includes(found!.bar))
      : undefined
    const used =
      line?.type === 'bars'
        ? line.bars.flatMap((b) => b.chords.filter((c) => c.chord).map((c) => c.source))
        : []
    const own = doc.key ? diatonicChords(doc.key).map((d) => d.input) : []
    const names = [...new Set([...used, ...own])].slice(0, 12)
    const id = names.join(' ') + (found ? '' : '-')
    if (id === chipsFor) return
    chipsFor = id
    chips.replaceChildren(
      ...names.map((name) => {
        const chip = document.createElement('button')
        chip.type = 'button'
        chip.textContent = name
        chip.disabled = !found
        // Keeps the chosen box: act on pointer down without taking focus.
        chip.addEventListener('pointerdown', (e) => e.preventDefault())
        chip.addEventListener('click', () => {
          setStep(selected, name)
          select(selected + 1, false)
        })
        return chip
      })
    )
    chips.hidden = names.length === 0
  }

  /** Writes the bar again: its quoted texts, then the steps (or plain chords when `plain`). */
  function write(next: StopStep[], plain = false): void {
    if (!found) return
    const { bar, lineFrom } = found
    const texts = bar.texts.map((t) => `"${t}" `).join('')
    const body = plain
      ? next.filter((s): s is string => s !== null && s !== 'x').join(' ')
      : stopTimeText(next)
    const lead = bar.from > 0 ? ' ' : ''
    const text = `${lead}${texts}${body}`
    const from = lineFrom + bar.from
    editor.view.dispatch({
      changes: { from, to: lineFrom + bar.to, insert: text },
      // The cursor stays in this bar, so the panel keeps showing it.
      selection: { anchor: from + lead.length + texts.length + (plain ? 0 : 1) }
    })
    render()
  }

  function setStep(i: number, s: StopStep): void {
    const next = [...steps]
    next[i] = s
    write(next)
  }

  function select(i: number, focus = true): void {
    selected = Math.max(0, Math.min(cells.length - 1, i))
    render()
    if (focus) cells[selected].focus()
  }

  grid.addEventListener('click', (e) => {
    const cell = (e.target as HTMLElement).closest<HTMLButtonElement>('.stop-cell')
    if (!cell) return
    const i = Number(cell.dataset.step)
    // One tap: an empty box gets x, an x box empties (2026-12-08; before, the first tap only
    // chose the box). A box with a chord is chosen, for the chord field and the chips.
    const was = selected
    selected = i
    if (steps[i] === 'x') setStep(i, null)
    else if (steps[i] === null) setStep(i, 'x')
    else if (i === was) setStep(i, null)
    else render()
    cells[selected].focus()
  })

  grid.addEventListener('keydown', (e) => {
    if (!(e.target as HTMLElement).classList.contains('stop-cell') || e.ctrlKey || e.metaKey) return
    const key = e.key
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      select(selected + (key === 'ArrowLeft' ? -1 : 1))
    } else if (key === 'x' || key === 'X') {
      setStep(selected, 'x')
      select(selected + 1)
    } else if (key === '.' || key === 'Delete' || key === 'Backspace') {
      setStep(selected, null)
    } else if (/^[a-gA-G]$/.test(key)) {
      // A chord name: carry on typing it in the box below.
      chordInput.value = key.toUpperCase()
      chordInput.focus()
    } else return
    e.preventDefault()
  })

  chordInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      const name = chordInput.value.trim().replace(/[\s,<>]/g, '')
      chordInput.blur()
      setStep(selected, name || null)
      select(selected + 1)
    } else if (e.key === 'Escape') {
      chordInput.blur()
      select(selected)
    }
  })

  panel.addEventListener('click', (e) => {
    const action = (e.target as HTMLElement).closest<HTMLElement>('[data-stop]')?.dataset.stop
    if (action === 'x') setStep(selected, 'x')
    else if (action === 'erase') setStep(selected, null)
    else if (action === 'plain') write(steps, true)
    else if (action === 'close') setOpen(false)
  })

  function setOpen(on: boolean): void {
    open = on
    panel.hidden = !on
    toggle.setAttribute('aria-pressed', String(on))
    if (on) render()
    else editor.view.focus()
  }

  // The meter is the song's `time:` line; 4/4 is no line at all, as in songs from before.
  meterSelect.addEventListener('change', () => {
    const value = meterSelect.value as Meter
    editor.change(setHeaderLine(editor.getText(), 'time', value === '4/4' ? null : value))
    render()
  })

  toggle.addEventListener('click', () => setOpen(!open))
  // Follows the cursor, but not while a box or the chord field is being used.
  editor.onUpdate(() => {
    if (open && !panel.contains(document.activeElement)) render()
  })
}
