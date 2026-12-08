// Splits a chord into the pieces a theme draws: root, inline quality, superscript, bass (SYNTAX 6).

import { formatNote } from './key'
import { chordMeaning, formatAlterations, formatChord, formatWritten, type Chord } from './chord'
import type { ChordStyle } from './theme'

export interface ChordParts {
  /** `B♭` */
  root: string
  /** Written on the baseline after the root, e.g. `-` or `°`. */
  inline: string
  /** Written as superscript (empty when the theme writes extensions inline). */
  sup: string
  /** `/C♯`, or empty. */
  bass: string
}

export function chordParts(chord: Chord, style: ChordStyle): ChordParts {
  // Other charts' spelling is drawn as typed (2026-12-08).
  if (chord.written !== undefined) {
    const written = formatWritten(chord.written)
    const inline = style.extensionStyle === 'inline'
    return {
      root: formatNote(chord.root),
      inline: inline ? written : '',
      sup: inline ? '' : written,
      bass: chord.bass ? '/' + formatNote(chord.bass) : ''
    }
  }
  const ext = chord.extension === '69' ? '6/9' : (chord.extension ?? '')
  const maj = style.symbols ? '△' : 'maj'
  let inline = ''
  let sup = ''

  switch (chord.quality) {
    case 'major':
      sup = ext
      break
    case 'minor':
      inline = style.minorSymbol
      sup = ext
      break
    case 'maj7':
      sup = maj + (ext || '7')
      break
    case 'minorMaj7':
      inline = style.minorSymbol
      sup = maj + (ext || '7')
      break
    case 'halfDiminished':
      if (style.symbols) sup = 'ø' + (ext || '7')
      else {
        inline = style.minorSymbol
        sup = (ext || '7') + '♭5'
      }
      break
    case 'diminished':
      inline = style.symbols ? '°' : 'dim'
      sup = ext
      break
    case 'augmented':
      inline = style.symbols ? '+' : 'aug'
      sup = ext
      break
    case 'sus4':
    case 'sus2':
      sup = ext + chord.quality
      break
    case 'power':
      sup = '5'
      break
  }

  if (chord.altered) sup += 'alt'
  if (chord.add) sup += 'add' + chord.add
  // Same rule as the normal form: C(♭9), not C♭9; C7(13).
  sup += formatAlterations(chord.alterations, sup)

  if (style.extensionStyle === 'inline') {
    inline += sup
    sup = ''
  }
  return {
    root: formatNote(chord.root),
    inline,
    sup,
    bass: chord.bass ? '/' + formatNote(chord.bass) : ''
  }
}

/**
 * Grey hint shown next to a chord in the editor: its normal form, or null when that
 * only differs from what was typed by ♯/♭ vs #/b or letter case (`f#7` needs no hint).
 */
export function chordHint(source: string, chord: Chord): string | null {
  // Written another way (`Cmin7`): the hint says what it means in our spelling.
  const normal = chord.written !== undefined ? chordMeaning(chord) : formatChord(chord)
  const plain = (s: string): string => s.replace(/♯/g, '#').replace(/♭/g, 'b').toLowerCase()
  return plain(normal) === plain(source) ? null : normal
}
