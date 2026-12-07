// The seventh chords of a key, for the phone chord keyboard's suggestion row (1.2).
// Major: Imaj7 ii7 iii7 IVmaj7 V7 vi7 viiø. Minor: i7 iiø bIIImaj7 iv7 V7 bVImaj7 bVII7 —
// the dominant V7 rather than the natural minor's v7, as jazz charts usually have it.

import { parseChord } from './chord'
import { chordParts } from './display'
import { degreeToNote, type Key } from './key'
import { DEFAULT_THEME } from './theme'
import { noteText } from './transpose'

export interface Suggestion {
  /** What the key types, e.g. `Bb^7`. */
  input: string
  /** What the key shows, written as the sheet writes it, e.g. `B♭maj7`, `C−7`. */
  label: string
}

const MAJOR = ['^7', '-7', '-7', '^7', '7', '-7', '%']
const MINOR = ['-7', '%', '^7', '-7', '7', '^7', '7']

function sheetLabel(input: string): string {
  const chord = parseChord(input, null)
  if (!chord.ok) return input
  const p = chordParts(chord.value, DEFAULT_THEME.chord)
  return p.root + p.inline + p.sup + p.bass
}

export function diatonicChords(key: Key): Suggestion[] {
  const qualities = key.minor ? MINOR : MAJOR
  return qualities.map((quality, i) => {
    const input = noteText(degreeToNote(key, i + 1, 0)) + quality
    return { input, label: sheetLabel(input) }
  })
}

/**
 * What a suggestion key types, given the line before the cursor: right after another chord it
 * starts a new bar first (`, `), so suggestions tapped one after another make one chord per bar.
 * After a space, a barline, a repeat sign or a part mark it types the chord alone.
 */
export function suggestionText(before: string, input: string): string {
  return /[^\s,.|:)[\]]$/.test(before) ? `, ${input}` : input
}

/**
 * The phone keyboard's 끝 (`.`) key. Right after a barline (`C, F, ` — 마디 then 끝) it replaces
 * that barline, so the line ends on the bar just typed instead of an empty one (`C, F.`).
 * A barline after an empty bar (`C, , `), and commas inside quotes, `< >` or `( )`, stay.
 */
export function endBarEdit(before: string): { remove: number; insert: string } {
  const line = before.slice(before.lastIndexOf('\n') + 1)
  const plain = { remove: 0, insert: '.' }
  const open = (o: string, c: string): boolean => line.split(o).length > line.split(c).length
  if ((line.split('"').length - 1) % 2 === 1 || open('<', '>') || open('(', ')')) return plain
  const m = /\s*[,|]\s*$/.exec(line)
  if (!m) return plain
  const bar = line.slice(0, m.index).trimEnd()
  // Nothing typed in the bar before it: an empty bar the user meant (or the line start).
  if (bar === '' || /[,|]$/.test(bar)) return plain
  return { remove: m[0].length, insert: '.' }
}
