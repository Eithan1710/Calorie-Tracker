import { describe, expect, it } from 'vitest'
import { FIRST_DAY, periodOn, periodSpans, periodsIn, recordPhaseChange, targetOn, validPeriods, withCurrentStart } from './goalPeriods'
import type { DeficitTarget, GoalPhase } from './goal'

const CUT = { min: 300, max: 500 }
const BULK = { min: -300, max: -150 }
const settings = (phase: GoalPhase, band: DeficitTarget, goalPeriods?: unknown) => ({
  goalPhase: phase,
  deficitTarget: band,
  calorieMode: 'auto' as const,
  goalPeriods: goalPeriods as never,
})

describe('goal periods', () => {
  it('without a history every day uses the current band', () => {
    const s = settings('cut', CUT)
    expect(targetOn(s, '2026-01-01')).toEqual(CUT)
    expect(periodSpans(s)).toEqual([{ start: FIRST_DAY, phase: 'cut', band: CUT, end: null, current: true }])
  })

  it('a cut until 1.12 and a lean bulk from 2.12: each day is judged by its own band', () => {
    const s = settings('gain', BULK, [
      { start: FIRST_DAY, phase: 'cut', band: CUT },
      { start: '2026-12-02', phase: 'gain', band: { min: -400, max: -200 } }, // stored band is old: the settings win for the current period
    ])
    expect(targetOn(s, '2026-11-20')).toEqual(CUT)
    expect(targetOn(s, '2026-12-01')).toEqual(CUT)
    expect(targetOn(s, '2026-12-02')).toEqual(BULK)
    expect(periodOn(s, '2026-12-04').phase).toBe('gain')
    expect(periodSpans(s).map((p) => [p.phase, p.start, p.end])).toEqual([
      ['cut', FIRST_DAY, '2026-12-01'],
      ['gain', '2026-12-02', null],
    ])
    expect(periodsIn(s, '2026-11-05', '2026-12-04').map((p) => [p.phase, p.from, p.to])).toEqual([
      ['gain', '2026-12-02', '2026-12-04'],
      ['cut', '2026-11-05', '2026-12-01'],
    ])
    expect(periodsIn(s, '2026-11-01', '2026-11-07').map((p) => p.phase)).toEqual(['cut'])
  })

  it('changing the phase starts a new period today; the old one keeps its band', () => {
    const before = settings('cut', CUT)
    const after = settings('gain', BULK)
    expect(recordPhaseChange(before, after, '2026-12-04')).toEqual([
      { start: FIRST_DAY, phase: 'cut', band: CUT },
      { start: '2026-12-04', phase: 'gain', band: BULK },
    ])
    // the same phase (a band change) → nothing recorded
    expect(recordPhaseChange(before, settings('cut', { min: 200, max: 400 }), '2026-12-04')).toEqual([])
    // two changes the same day → one period for that day
    const once = { ...after, goalPeriods: recordPhaseChange(before, after, '2026-12-04') }
    expect(recordPhaseChange(once, settings('maintain', { min: -100, max: 100 }), '2026-12-04').map((p) => p.phase)).toEqual(['cut', 'maintain'])
    // and back to the phase of yesterday → that period just continues
    expect(recordPhaseChange(once, settings('cut', CUT), '2026-12-04')).toEqual([{ start: FIRST_DAY, phase: 'cut', band: CUT }])
  })

  it('the current period can start on an earlier day', () => {
    const s = settings('gain', BULK, [
      { start: FIRST_DAY, phase: 'cut', band: CUT },
      { start: '2026-12-04', phase: 'gain', band: BULK },
    ])
    expect(withCurrentStart(s, '2026-12-02', '2026-12-04')?.at(-1)?.start).toBe('2026-12-02')
    expect(withCurrentStart(s, '2026-12-05', '2026-12-04')).toBeNull()
    expect(withCurrentStart(settings('cut', CUT), '2026-12-02', '2026-12-04')).toBeNull()
  })

  it('ignores malformed stored periods', () => {
    expect(validPeriods([{ start: 'x', phase: 'cut', band: CUT }, { start: '2026-12-02', phase: 'nope', band: CUT }, { start: '2026-12-03', phase: 'cut', band: { min: 5, max: 1 } }, null])).toEqual([])
    expect(validPeriods('x')).toEqual([])
  })
})
