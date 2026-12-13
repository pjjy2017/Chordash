// Time signature (2026-12-13): `time: 3/4` (or `박자: 6/8`) at the top of the file sets the
// song's meter. It only changes stop time: how many 16th-note steps a bar has and where its
// beats fall. No line means 4/4, as before.

export type Meter = '4/4' | '3/4' | '6/8'

export const METERS: readonly Meter[] = ['4/4', '3/4', '6/8']

/** `3/4`, ` 6 / 8 ` → the meter; anything else → null. */
export function parseMeter(text: string): Meter | null {
  const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(text)
  if (!m) return null
  const meter = `${Number(m[1])}/${Number(m[2])}`
  return (METERS as readonly string[]).includes(meter) ? (meter as Meter) : null
}

/** Steps (16th notes) in one bar: 16 in 4/4, 12 in 3/4 and 6/8. */
export const meterSteps = (meter: Meter = '4/4'): number => (meter === '4/4' ? 16 : 12)

/** Steps in one beat as the sheet groups them: a quarter (4), or a dotted quarter in 6/8 (6). */
export const meterBeat = (meter: Meter = '4/4'): number => (meter === '6/8' ? 6 : 4)

/**
 * How each step is counted aloud: `1 e & a 2 e & a …` by quarters, or `1 & 2 & 3 & 4 & 5 & 6 &`
 * by eighths in 6/8.
 */
export function stepCounts(meter: Meter = '4/4'): string[] {
  if (meter === '6/8') {
    return Array.from({ length: 12 }, (_, i) => (i % 2 ? '&' : String(i / 2 + 1)))
  }
  const sub = ['', 'e', '&', 'a']
  return Array.from({ length: meterSteps(meter) }, (_, i) =>
    i % 4 ? sub[i % 4] : String(i / 4 + 1)
  )
}
