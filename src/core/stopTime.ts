// Stop time (1.8.1): the steps of a bar as the editor panel holds them, and back to text.
// 16 steps in 4/4, 12 in 3/4 and 6/8 (`time:`, 2026-12-13).

import type { Bar } from './document'
import { meterSteps, type Meter } from './meter'

/** One 16th-note step: nothing, a hit with no new chord (`x`), or a chord as typed. */
export type StopStep = null | 'x' | string

/** The bar's steps. A bar without `< >` starts with its chords on the beats. */
export function stopSteps(bar: Bar, meter: Meter = '4/4'): StopStep[] {
  const count = meterSteps(meter)
  const steps: StopStep[] = Array(count).fill(null)
  if (bar.rhythm) {
    bar.rhythm.flat().forEach((s, i) => {
      steps[i] = s === 'rest' ? null : s === 'hit' ? 'x' : bar.chords[s].source
    })
    return steps
  }
  // Each chord takes its beat and the empty beats written before it.
  const slots: (string | null)[] = []
  for (const c of bar.chords) {
    for (let r = 0; r < (c.restsBefore ?? 0); r++) slots.push(null)
    slots.push(c.source)
  }
  // In 4/4 three chords, and in 3/4 two, leave the first two beats, as on lead sheets.
  const at =
    meter === '4/4' && slots.length === 3
      ? [0, 8, 12]
      : meter === '3/4' && slots.length === 2
        ? [0, 8]
        : slots.map((_, i) => Math.floor((i * count) / slots.length))
  slots.forEach((s, i) => {
    if (s !== null) steps[at[i]] = s
  })
  return steps
}

/** `<1C7, 7x, 13F7>`: the steps written out, skipping the empty ones. */
export function stopTimeText(steps: StopStep[]): string {
  const items = steps.flatMap((s, i) => (s === null ? [] : [`${i + 1}${s}`]))
  return `<${items.join(', ')}>`
}
