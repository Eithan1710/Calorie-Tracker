/**
 * Fitness phases over time: a cut until 1.12, a lean bulk from 2.12, …
 *
 * Each day is judged by the band that was in force on that day, and the statistics are shown per
 * phase — a cut's deficit days and a bulk's surplus days are never averaged together.
 *
 * Stored as the list of phase starts (mz_profiles.goal_periods). The last period is always the
 * current one, and its phase and band are the current settings (so changing the band within a phase
 * applies to the whole phase; changing the phase starts a new period from today).
 */
import { addDays, dayTarget, isValidTarget, phaseOf, TARGET_PRESETS, type CalorieMode, type DeficitTarget, type GoalPhase } from './goal'

export interface GoalPeriod {
  /** first day (YYYY-MM-DD); the first period may start at FIRST_DAY = "since always" */
  start: string
  phase: GoalPhase
  /** the band of deficit (positive) / surplus (negative) the days of this period are judged by */
  band: DeficitTarget
}

/** A period resolved for display: its last day (null = still running). */
export interface PeriodSpan extends GoalPeriod {
  end: string | null
  current: boolean
}

export const FIRST_DAY = '0000-01-01'

/** Names for a phase as a period. */
export const PHASE_NAME: Record<GoalPhase, string> = {
  recomp: 'ריקומפ',
  cut: 'חיטוב',
  maintain: 'שמירה',
  gain: 'עלייה נקייה',
}

type GoalSettings = {
  goalPeriods?: GoalPeriod[] | null
  goalPhase?: GoalPhase
  deficitTarget?: DeficitTarget
  calorieMode?: CalorieMode
  customDeficit?: DeficitTarget
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Only well-formed periods, oldest first, one per start day. */
export function validPeriods(raw: unknown): GoalPeriod[] {
  if (!Array.isArray(raw)) return []
  const byStart = new Map<string, GoalPeriod>()
  for (const p of raw) {
    if (!p || typeof p !== 'object') continue
    const { start, phase, band } = p as Partial<GoalPeriod>
    if (typeof start !== 'string' || !DATE.test(start)) continue
    if (!TARGET_PRESETS.some((t) => t.id === phase)) continue
    if (!isValidTarget(band)) continue
    byStart.set(start, { start, phase: phase as GoalPhase, band: { min: band.min, max: band.max } })
  }
  return [...byStart.values()].sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0))
}

/** All periods, oldest first; the last one is the current settings. Never empty. */
export function periodSpans(s: GoalSettings): PeriodSpan[] {
  const ps = validPeriods(s.goalPeriods)
  const current: GoalPeriod = { start: ps.at(-1)?.start ?? FIRST_DAY, phase: phaseOf(s), band: dayTarget(s) }
  const all = ps.length ? [...ps.slice(0, -1), current] : [current]
  return all.map((p, i) => ({ ...p, end: i < all.length - 1 ? addDays(all[i + 1].start, -1) : null, current: i === all.length - 1 }))
}

/** The period a day belongs to. */
export function periodOn(s: GoalSettings, date: string): PeriodSpan {
  const spans = periodSpans(s)
  for (let i = spans.length - 1; i >= 0; i--) if (date >= spans[i].start) return spans[i]
  return spans[0]
}

/** The band a day is judged by: the one in force on that day. */
export function targetOn(s: GoalSettings, date: string): DeficitTarget {
  return periodOn(s, date).band
}

/**
 * The periods after the phase changes on `today` (from `before` to `after`). The period that ends
 * keeps the band it had; a change made twice on the same day replaces that day's period.
 * Returns the stored list unchanged when the phase is the same (a band change within a phase).
 */
export function recordPhaseChange(before: GoalSettings, after: GoalSettings, today: string): GoalPeriod[] {
  const stored = validPeriods(before.goalPeriods)
  const from = phaseOf(before)
  const to = phaseOf(after)
  if (from === to) return stored
  const ending: GoalPeriod = { start: stored.at(-1)?.start ?? FIRST_DAY, phase: from, band: dayTarget(before) }
  let list = [...stored.slice(0, -1), ending]
  if (ending.start === today) list = list.slice(0, -1)
  const next: GoalPeriod = { start: today, phase: to, band: dayTarget(after) }
  // back to the phase that was in force yesterday: that period simply continues
  const prev = list.at(-1)
  if (prev && prev.phase === to) return list
  return [...list, next]
}

/** Move the current period's start (the day the phase really began). */
export function withCurrentStart(s: GoalSettings, start: string, today: string): GoalPeriod[] | null {
  const spans = periodSpans(s)
  if (spans.length < 2 || !DATE.test(start) || start > today) return null
  const prev = spans[spans.length - 2]
  if (start <= prev.start) return null
  return [...spans.slice(0, -1).map(({ start, phase, band }) => ({ start, phase, band })), { start, phase: phaseOf(s), band: dayTarget(s) }]
}

/** The periods that overlap the days from `first` to `last`, newest first, clipped to them. */
export function periodsIn(s: GoalSettings, first: string, last: string): (PeriodSpan & { from: string; to: string })[] {
  return periodSpans(s)
    .filter((p) => p.start <= last && (p.end === null || p.end >= first))
    .map((p) => ({ ...p, from: p.start > first ? p.start : first, to: p.end !== null && p.end < last ? p.end : last }))
    .reverse()
}
