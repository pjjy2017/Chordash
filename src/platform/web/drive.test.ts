import { describe, expect, it } from 'vitest'
import { allPages } from './drive'

describe('allPages (Drive lists longer than one page)', () => {
  it('follows the page token to the end', async () => {
    const pages: Record<string, { items: number[]; next?: string }> = {
      first: { items: [1, 2], next: 'b' },
      b: { items: [3], next: 'c' },
      c: { items: [4] }
    }
    const asked: (string | undefined)[] = []
    const items = await allPages(async (token) => {
      asked.push(token)
      return pages[token ?? 'first']
    })
    expect(items).toEqual([1, 2, 3, 4])
    expect(asked).toEqual([undefined, 'b', 'c'])
  })

  it('stops after one page when there is no token', async () => {
    let calls = 0
    const items = await allPages(async () => {
      calls++
      return { items: ['a'] }
    })
    expect(items).toEqual(['a'])
    expect(calls).toBe(1)
  })
})
