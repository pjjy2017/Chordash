import { describe, expect, it } from 'vitest'
import { macKeys, shortcutCommand } from './shortcuts'

const key = (
  k: string,
  mods: Partial<Record<'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey', boolean>> = {}
): Parameters<typeof shortcutCommand>[0] => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods
})

describe('shortcutCommand', () => {
  it('Windows and others: Ctrl', () => {
    expect(shortcutCommand(key('s', { ctrlKey: true }), false)).toBe('save')
    expect(shortcutCommand(key('S', { ctrlKey: true, shiftKey: true }), false)).toBe('saveAs')
    expect(shortcutCommand(key('p', { ctrlKey: true }), false)).toBe('exportPdf')
    expect(shortcutCommand(key('k', { ctrlKey: true }), false)).toBe('palette')
    expect(shortcutCommand(key('s', { metaKey: true }), false)).toBeNull()
  })

  it('Mac: ⌘, not Ctrl (Ctrl+letter moves the cursor in Mac text fields)', () => {
    expect(shortcutCommand(key('s', { metaKey: true }), true)).toBe('save')
    expect(shortcutCommand(key('o', { metaKey: true }), true)).toBe('open')
    expect(shortcutCommand(key('S', { metaKey: true, shiftKey: true }), true)).toBe('saveAs')
    expect(shortcutCommand(key('s', { ctrlKey: true }), true)).toBeNull()
  })

  it('leaves other keys alone', () => {
    expect(shortcutCommand(key('s'), false)).toBeNull()
    expect(shortcutCommand(key('x', { ctrlKey: true }), false)).toBeNull()
    expect(shortcutCommand(key('s', { ctrlKey: true, altKey: true }), false)).toBeNull()
    expect(shortcutCommand(key('s', { ctrlKey: true, metaKey: true }), true)).toBeNull()
  })
})

describe('macKeys', () => {
  it('writes Ctrl shortcuts the Mac way', () => {
    expect(macKeys('저장 (Ctrl+S)')).toBe('저장 (⌘S)')
    expect(macKeys('Ctrl+Shift+S')).toBe('⇧⌘S')
    expect(macKeys('여기에 붙여넣기 (Ctrl+V)')).toBe('여기에 붙여넣기 (⌘V)')
    expect(macKeys('열기')).toBe('열기')
  })
})
