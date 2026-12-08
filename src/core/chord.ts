// Chord token parser, resolver and normal-form formatter (SYNTAX 4, 6).

import { degreeToNote, formatAccidental, formatNote, type Key, type Letter, type Note } from './key'

export type Quality =
  | 'major'
  | 'minor'
  | 'maj7'
  | 'minorMaj7'
  | 'halfDiminished'
  | 'diminished'
  | 'augmented'
  | 'sus4'
  | 'sus2'
  /** `C5`: root and fifth only (2026-12-06). */
  | 'power'

/** `2` and `4` (`C2`, `C4`, 2026-12-08) are kept as written: other charts' add2 / sus4 shorthand. */
export type Extension = '2' | '4' | '6' | '69' | '7' | '9' | '11' | '13'

/** Root or bass as typed: an absolute note or a scale degree relative to the key. */
export type PitchSpec =
  { kind: 'note'; note: Note } | { kind: 'degree'; degree: number; accidental: number }

/** A parsed chord token whose root/bass may still be scale degrees. */
export interface ChordSpec {
  root: PitchSpec
  quality: Quality
  extension: Extension | null
  add: string | null
  /**
   * Alterations as typed, normalized to `b`/`#` + number, e.g. `b9`, `#11`; a tension in
   * parentheses without an accidental is just its number (`C7(13)` → `13`, 2026-12-08).
   */
  alterations: string[]
  /** `alt` (altered dominant). */
  altered: boolean
  bass: PitchSpec | null
  /**
   * Other charts' spelling, kept to show as typed (`Cmin7` → `min7`, 2026-12-08): the text
   * between root and bass. Absent for Chordash spelling, which shows in normal form.
   */
  written?: string
}

/** A chord with root and bass spelled as notes. */
export interface Chord extends Omit<ChordSpec, 'root' | 'bass'> {
  root: Note
  bass: Note | null
}

export type ChordErrorCode = 'empty' | 'unknown-root' | 'degree-range' | 'no-key' | 'unexpected'

export interface ChordError {
  code: ChordErrorCode
  message: string
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: ChordError }

const MESSAGES: Record<Exclude<ChordErrorCode, 'unexpected'>, string> = {
  empty: '코드가 비어 있음',
  'unknown-root': '알 수 없는 루트',
  'degree-range': '도수는 1~7',
  'no-key': 'key가 지정되지 않음'
}

function fail<T>(code: ChordErrorCode, message?: string): Result<T> {
  return { ok: false, error: { code, message: message ?? MESSAGES[code as keyof typeof MESSAGES] } }
}

// Longest alternatives first; matched case-sensitively at the cursor.
const QUALITY_TOKENS: [string, Quality][] = [
  ['m7b5', 'halfDiminished'],
  ['-maj', 'minorMaj7'],
  ['mmaj', 'minorMaj7'],
  ['maj', 'maj7'],
  ['-^', 'minorMaj7'],
  ['m^', 'minorMaj7'],
  ['mM', 'minorMaj7'],
  ['-M', 'minorMaj7'],
  ['m', 'minor'],
  ['-', 'minor'],
  ['^', 'maj7'],
  ['M', 'maj7'],
  ['%', 'halfDiminished'],
  ['ø', 'halfDiminished'],
  ['dim', 'diminished'],
  ['o', 'diminished'],
  ['aug', 'augmented'],
  ['+', 'augmented']
]

const SUS_TOKENS: [string, Quality][] = [
  ['sus4', 'sus4'],
  ['sus2', 'sus2'],
  ['sus', 'sus4'],
  ['s2', 'sus2'],
  ['s4', 'sus4'],
  ['s', 'sus4']
]

const EXTENSIONS: Extension[] = ['13', '11', '69', '9', '7', '6']
const ADD_DEGREES = ['13', '11', '9', '4', '2']
const ALTERATION = /^([b#])(13|11|9|5)/
/** Inside parentheses also a plain tension: `C7(13)`, `Cm7(11)`, `C7(b9,13)` (2026-12-08). */
const IN_PARENS = /^(?:[b#](?:13|11|9|5)|13|11|9)$/

class Cursor {
  pos = 0
  constructor(readonly text: string) {}
  get rest(): string {
    return this.text.slice(this.pos)
  }
  peek(offset = 0): string {
    return this.text[this.pos + offset] ?? ''
  }
  eat(token: string): boolean {
    if (this.text.startsWith(token, this.pos)) {
      this.pos += token.length
      return true
    }
    return false
  }
  eatAny<T>(table: [string, T][]): T | null {
    for (const [token, value] of table) if (this.eat(token)) return value
    return null
  }
}

const isDigit = (c: string): boolean => c >= '0' && c <= '9'

/** Root or bass: an absolute note or a scale degree. */
function parsePitch(c: Cursor): Result<PitchSpec> {
  const first = c.peek()
  // Degree: optional b/# then one digit. Lowercase `b` + digit is a flat degree (SYNTAX 4.1).
  if (isDigit(first) || ((first === 'b' || first === '#') && isDigit(c.peek(1)))) {
    let accidental = 0
    if (first === 'b') accidental = -1
    if (first === '#') accidental = 1
    if (accidental !== 0) c.pos++
    const degree = Number(c.peek())
    c.pos++
    if (degree < 1 || degree > 7) return fail('degree-range')
    return { ok: true, value: { kind: 'degree', degree, accidental } }
  }
  if (/^[A-Ga-g]$/.test(first)) {
    c.pos++
    let accidental = 0
    if (c.eat('#')) accidental = 1
    else if (c.eat('b')) accidental = -1
    return {
      ok: true,
      value: { kind: 'note', note: { letter: first.toUpperCase() as Letter, accidental } }
    }
  }
  return fail('unknown-root')
}

function parseAlterations(c: Cursor, out: string[]): Result<null> {
  for (;;) {
    if (c.peek() === '(') {
      const close = c.text.indexOf(')', c.pos)
      if (close < 0) return fail('unexpected', "닫는 괄호 ')'가 없음")
      const inner = c.text.slice(c.pos + 1, close)
      const parts = inner.split(',')
      for (const part of parts) {
        if (!IN_PARENS.test(part)) return fail('unexpected', `알 수 없는 변형: (${inner})`)
        out.push(part)
      }
      c.pos = close + 1
      continue
    }
    const m = ALTERATION.exec(c.rest)
    if (!m) return { ok: true, value: null }
    out.push(m[0])
    c.pos += m[0].length
  }
}

/** Parses a chord token (without `'`, `?`, `*` marks). */
export function parseChordSpec(text: string): Result<ChordSpec> {
  const strict = parseStrict(text)
  if (strict.ok) return strict
  // Other charts' spelling (`Cmin7`, `CMaj7`, `C△7`, `C7+`, `Cm7-5`, `C7+9`) reads as typed
  // (2026-12-08): `-` and `+` right before 5, 9, 11 or 13 after a number are ♭ and ♯.
  const ours = respell(text, true)
  const read = ours === null ? null : parseStrict(ours)
  if (!read?.ok) return strict
  const rootLength = /^(?:[#b][1-7]|[1-7]|[A-Ga-g](?:[#b♭♯])?)/.exec(text)?.[0].length ?? 0
  const end = read.value.bass ? text.lastIndexOf('/') : text.length
  return { ok: true, value: { ...read.value, written: text.slice(rootLength, end) } }
}

function parseStrict(text: string): Result<ChordSpec> {
  if (text.length === 0) return fail('empty')
  const c = new Cursor(text)

  const root = parsePitch(c)
  if (!root.ok) return root

  // `C5` is a power chord, alone or over a bass (`C5/G`); `C57`, `C5b9` are not.
  const power = /^5(?:\/|$)/.test(c.rest) && c.eat('5')
  let quality: Quality = power ? 'power' : (c.eatAny(QUALITY_TOKENS) ?? 'major')
  let sus = quality === 'major' ? c.eatAny(SUS_TOKENS) : null

  let extension = EXTENSIONS.find((e) => c.eat(e)) ?? null
  // `C2`, `Cm2`, `C4` as other charts write them, kept as written (2026-12-08).
  if (extension === null && (quality === 'major' || quality === 'minor') && sus === null) {
    const short = /^[24](?=$|[/(])/.exec(c.rest)?.[0] as '2' | '4' | undefined
    if (short) {
      c.pos++
      extension = short
    }
  }

  // `c7s`, `C7sus4`: sus may follow the extension.
  if (quality === 'major' && sus === null) sus = c.eatAny(SUS_TOKENS)
  if (sus) quality = sus

  // `B7alt`; a bare `Calt` means C7alt.
  const altered = c.eat('alt')
  if (altered && quality !== 'major')
    return fail('unexpected', 'alt는 도미넌트 코드에만 (예: B7alt)')
  if (altered && extension === null) extension = '7'

  let add: string | null = null
  if (c.eat('add')) {
    add = ADD_DEGREES.find((d) => c.eat(d)) ?? null
    if (add === null) return fail('unexpected', `알 수 없는 add: ${c.rest || '(숫자 없음)'}`)
  }

  const alterations: string[] = []
  const alt = parseAlterations(c, alterations)
  if (!alt.ok) return alt

  let bass: PitchSpec | null = null
  if (c.eat('/')) {
    if (extension === '6' && c.rest.startsWith('9')) {
      return fail('unexpected', '6/9 코드는 69로 입력 (예: C69)')
    }
    const b = parsePitch(c)
    if (!b.ok)
      return b.error.code === 'unknown-root'
        ? fail('unexpected', `알 수 없는 베이스: /${c.rest}`)
        : b
    bass = b.value
  }

  if (c.rest.length > 0) return fail('unexpected', `알 수 없는 기호: ${c.rest}`)

  // m7b5 written out (`Em7b5`) is a half-diminished chord.
  if (quality === 'minor' && extension === '7' && alterations.includes('b5')) {
    quality = 'halfDiminished'
    alterations.splice(alterations.indexOf('b5'), 1)
  }

  return {
    ok: true,
    value: { root: root.value, quality, extension, add, alterations, altered, bass }
  }
}

function resolvePitch(spec: PitchSpec, key: Key | null): Result<Note> {
  if (spec.kind === 'note') return { ok: true, value: spec.note }
  if (!key) return fail('no-key')
  return { ok: true, value: degreeToNote(key, spec.degree, spec.accidental) }
}

/** Spells degree roots/basses against the key. */
export function resolveChord(spec: ChordSpec, key: Key | null): Result<Chord> {
  const root = resolvePitch(spec.root, key)
  if (!root.ok) return root
  let bass: Note | null = null
  if (spec.bass) {
    const b = resolvePitch(spec.bass, key)
    if (!b.ok) return b
    bass = b.value
  }
  return { ok: true, value: { ...spec, root: root.value, bass } }
}

/**
 * A chord written the way other charts write it → the same chord in Chordash input, or null when
 * the text is already fine or cannot be fixed: `Cmin7` → `Cm7`, `C△7` → `C^7`, `Cm7-5` → `Cm7b5`,
 * `C7(+9)` → `C7(#9)`, `Am(maj7)` → `AmM7`, `C(add9)` → `Cadd9`, `C6/9` → `C69`, `B♭7` → `Bb7`.
 * Used by text import and by the editor's "고치기" suggestion; the syntax itself is unchanged.
 */
export function respellChord(text: string): string | null {
  return respell(text, true)
}

/**
 * `signs`: also `-5` `+9` for ♭5 ♯9 (`Cm7-5`, `C7+9`). Those overlap with minus = minor and
 * plus = augmented, so they are only offered as a fix, never read as typed.
 */
function respell(text: string, signs: boolean): string | null {
  const t = text
    .replace(/♭/g, 'b')
    .replace(/♯/g, '#')
    // The minus sign of printed charts (C−7), as typed: C-7.
    .replace(/−/g, '-')
    .replace(/[△Δ]/g, '^')
    .replace(/°/g, 'o')
  // The root stays as typed (`5-9` is a minor 9 on degree 5, `b7` a flat degree).
  const root = /^(?:[#b][1-7]|[1-7]|[A-Ga-g][#b]?)/.exec(t)?.[0] ?? ''
  const rest = t
    .slice(root.length)
    .replace(/^m\((?:maj|M|\^)7\)/, 'mM7')
    .replace(/^-\((?:maj|M|\^)7\)/, '-^7')
    .replace(/^m[Mm]aj7/, 'mM7')
    // Capitalised words: CMaj7, CMA7, CMin7.
    .replace(/^(?:Maj|MAJ|MA)(?=\d|$|\/|\()/, 'maj')
    .replace(/^(?:Min|MIN|MI)(?=\d|$|\/|\()/, 'm')
    // Augmented written after the number or with maj7: C7+, C7aug, C+maj7.
    .replace(/^(7|9|11|13)(?:\+|aug)$/, '+$1')
    .replace(/^(7|9|11|13)(?:\+|aug)(?=\/)/, '+$1')
    .replace(/^(?:\+|aug)(?:maj|M|\^)(7|9|13)/, 'maj$1#5')
    .replace(/^m(9|11|13)\((?:maj|M|\^)7\)/, 'mM$1')
    .replace(/\((add\d+)\)/, '$1')
    .replace(/6\/9/, '69')
    .replace(/^mi(?:n)?(?=\d|$|\/|\(|[b#^s])/, 'm')
    .replace(/^ma(?=\d)/, 'maj')
  const signed = signs
    ? rest.replace(/([\d(,])-(5|9|13)/g, '$1b$2').replace(/([\d(,])\+(5|9|11)/g, '$1#$2')
    : rest
  const fixed = root + signed
  return fixed !== text && parseStrict(fixed).ok ? fixed : null
}

/** Parses and resolves in one step. */
export function parseChord(text: string, key: Key | null): Result<Chord> {
  const spec = parseChordSpec(text)
  return spec.ok ? resolveChord(spec.value, key) : spec
}

function formatExtension(ext: Extension | null): string {
  return ext === '69' ? '6/9' : (ext ?? '')
}

/** Chord quality + extension in normal form, e.g. `m7`, `maj9`, `7sus4`. */
export function formatQuality(chord: Pick<Chord, 'quality' | 'extension'>): string {
  const ext = formatExtension(chord.extension)
  switch (chord.quality) {
    case 'major':
      return ext
    case 'minor':
      return 'm' + ext
    case 'maj7':
      return 'maj' + (ext || '7')
    case 'minorMaj7':
      return 'mM' + (ext || '7')
    case 'halfDiminished':
      return 'm' + (ext || '7') + '♭5'
    case 'diminished':
      return 'dim' + ext
    case 'augmented':
      return 'aug' + ext
    case 'sus4':
      return ext + 'sus4'
    case 'sus2':
      return ext + 'sus2'
    case 'power':
      return '5'
  }
}

function formatAlteration(alt: string): string {
  if (alt[0] !== 'b' && alt[0] !== '#') return alt
  return formatAccidental(alt[0] === '#' ? 1 : -1) + alt.slice(1)
}

/**
 * Alterations after the quality: `♭9♯11`, or `(♭9)` with no number before them (C(♭9), not C♭9).
 * A plain tension keeps its parentheses, with the others: `7(13)`, `7(♭9,13)`.
 */
export function formatAlterations(alterations: string[], before: string): string {
  if (alterations.length === 0) return ''
  const shown = alterations.map(formatAlteration)
  if (alterations.some((a) => a[0] !== 'b' && a[0] !== '#')) return `(${shown.join(',')})`
  const joined = shown.join('')
  return /[0-9]/.test(before) ? joined : `(${joined})`
}

/** Other charts' spelling as typed, with the sheet's ♭ ♯ −: `min7b5` → `min7♭5`. */
export function formatWritten(written: string): string {
  return written
    .replace(/b(?=\d)/g, '♭')
    .replace(/#/g, '♯')
    .replace(/-/g, '−')
    .replace(/\^/g, 'maj')
}

/** The chord's meaning in normal form, also for one written another way (`Cmin7` → `Cm7`). */
export const chordMeaning = (chord: Chord): string => formatChord({ ...chord, written: undefined })

/** Normal form (SYNTAX 7): `B♭maj7`, `E7♭9`, `A7/C♯`; other charts' spelling as typed. */
export function formatChord(chord: Chord): string {
  if (chord.written !== undefined)
    return (
      formatNote(chord.root) +
      formatWritten(chord.written) +
      (chord.bass ? '/' + formatNote(chord.bass) : '')
    )
  const quality = formatQuality(chord)
  const alterations = formatAlterations(chord.alterations, quality)
  return (
    formatNote(chord.root) +
    quality +
    (chord.altered ? 'alt' : '') +
    (chord.add ? 'add' + chord.add : '') +
    alterations +
    (chord.bass ? '/' + formatNote(chord.bass) : '')
  )
}
