import { describe, expect, it } from 'vitest'
import { parse } from './document'
import { diatonicChords, endBarEdit, suggestionText } from './diatonic'
import { parseKey } from './key'

const inputs = (key: string): string[] => diatonicChords(parseKey(key)!).map((s) => s.input)

describe('diatonicChords', () => {
  it('gives the seventh chords of a major key, spelled for the key', () => {
    expect(inputs('F')).toEqual(['F^7', 'G-7', 'A-7', 'Bb^7', 'C7', 'D-7', 'E%'])
    expect(inputs('E')).toEqual(['E^7', 'F#-7', 'G#-7', 'A^7', 'B7', 'C#-7', 'D#%'])
  })

  it('gives a minor key with a dominant V7', () => {
    expect(inputs('c-')).toEqual(['C-7', 'D%', 'Eb^7', 'F-7', 'G7', 'Ab^7', 'Bb7'])
  })

  it('labels them as the sheet shows them', () => {
    expect(diatonicChords(parseKey('Bb')!).map((s) => s.label)).toEqual([
      'B♭maj7',
      'Cm7',
      'Dm7',
      'E♭maj7',
      'F7',
      'Gm7',
      'Am7♭5'
    ])
  })

  it('types chords the parser reads', () => {
    for (const key of ['F', 'Db', 'F#m', 'c-']) {
      const text = `key: ${key}\n${inputs(key).join(', ')}`
      expect(parse(text).diagnostics).toEqual([])
    }
  })
})

describe('suggestionText (phone suggestion keys)', () => {
  it('starts a new bar right after a chord', () => {
    expect(suggestionText('C-7', 'F7')).toBe(', F7')
    expect(suggestionText("[A]\nC-7 'D7*", 'G-7')).toBe(', G-7')
  })

  it('types the chord alone after a space, a barline or at the start', () => {
    expect(suggestionText('', 'F7')).toBe('F7')
    expect(suggestionText('C-7, ', 'F7')).toBe('F7')
    expect(suggestionText('C-7 ', 'F7')).toBe('F7')
    expect(suggestionText('C-7,', 'F7')).toBe('F7')
    expect(suggestionText('.:', 'F7')).toBe('F7')
    expect(suggestionText('a)', 'F7')).toBe('F7')
    expect(suggestionText('Intro]', 'F7')).toBe('F7')
    expect(suggestionText('G-.', 'F7')).toBe('F7')
  })
})

describe('endBarEdit (phone 끝 key)', () => {
  it('turns the barline just typed into the final barline', () => {
    // 마디 then 끝 used to leave an empty bar: `C, F, ` + `.` = C | F | (empty) ‖
    expect(endBarEdit('C, F, ')).toEqual({ remove: 2, insert: '.' })
    expect(endBarEdit('C, F,')).toEqual({ remove: 1, insert: '.' })
    expect(endBarEdit('C | F | ')).toEqual({ remove: 3, insert: '.' })
  })
  it('types a plain dot anywhere else', () => {
    expect(endBarEdit('C, F')).toEqual({ remove: 0, insert: '.' })
    expect(endBarEdit('C, F ')).toEqual({ remove: 0, insert: '.' })
    expect(endBarEdit('')).toEqual({ remove: 0, insert: '.' })
  })
  it('keeps an empty bar the user made on purpose', () => {
    expect(endBarEdit('C, , ')).toEqual({ remove: 0, insert: '.' })
  })
  it('leaves commas inside quotes and stop time alone', () => {
    expect(endBarEdit('C, "Drum fill, ')).toEqual({ remove: 0, insert: '.' })
    expect(endBarEdit('C, <1C7, ')).toEqual({ remove: 0, insert: '.' })
    expect(endBarEdit('C7(b9, ')).toEqual({ remove: 0, insert: '.' })
  })
})
