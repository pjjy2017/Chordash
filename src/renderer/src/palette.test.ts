import { describe, expect, it } from 'vitest'
import { matchCommands, type PaletteEntry } from './palette'

const entries: PaletteEntry[] = [
  { command: 'exportPdf', label: 'PDF로 내보내기', keys: 'Ctrl+P' },
  { command: 'setlist', label: '셋리스트', keys: '' },
  { command: 'replace', label: '특정 코드 일괄 바꾸기…', keys: 'Ctrl+H' },
  { command: 'toDegrees', label: '코드 이름을 도수로', keys: '' }
]

describe('matchCommands', () => {
  it('lists everything for an empty query', () => {
    expect(matchCommands(entries, '  ')).toEqual(entries)
  })

  it('finds part of a name, ignoring case and spaces', () => {
    expect(matchCommands(entries, 'pdf').map((e) => e.command)).toEqual(['exportPdf'])
    expect(matchCommands(entries, '일괄바꾸기').map((e) => e.command)).toEqual(['replace'])
  })

  it('puts names that start with the query first', () => {
    expect(matchCommands(entries, '코드').map((e) => e.command)).toEqual(['toDegrees', 'replace'])
  })

  it('finds nothing for a name that is not there', () => {
    expect(matchCommands(entries, '없는명령')).toEqual([])
  })
})
