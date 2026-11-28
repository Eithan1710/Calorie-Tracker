/**
 * Daily meal planner (תכנון אכילה).
 *
 * A planned item is only a plan: it never counts in the day's actual totals. "אכלתי" logs it into
 * the regular food log as a FoodEntry whose id IS the plan item's id. The food log is keyed by id
 * (locally and in mz_food_entries), so marking the same item again — a double tap, a retry, a
 * second device — can only rewrite that one entry, never add a second one.
 *
 * The day's expected intake = what is already in the food log (eaten planned items and anything
 * eaten outside the plan) + the planned items not eaten yet. Each calorie is counted once.
 */
import type { Exercise, FoodEntry, FoodItem, Meal, PlanItem, PlanWorkout, Totals } from '../data/types'

/** Planner sections, in the order of the day. */
export const PLAN_MEALS: { id: Meal; label: string; emoji: string }[] = [
  { id: 'breakfast', label: 'ארוחת בוקר', emoji: '🌅' },
  { id: 'lunch', label: 'ארוחת צהריים', emoji: '☀️' },
  { id: 'dinner', label: 'ארוחת ערב', emoji: '🌙' },
  { id: 'snack', label: 'נשנושים', emoji: '🍎' },
]

export interface Macros {
  calories: number
  protein_g: number
  fat_g: number
  carbs_g: number
}

const ZERO: Macros = { calories: 0, protein_g: 0, fat_g: 0, carbs_g: 0 }
const add = (a: Macros, t: Pick<Totals, 'calories' | 'protein_g' | 'fat_g' | 'carbs_g'>): Macros => ({
  calories: a.calories + (Number(t.calories) || 0),
  protein_g: a.protein_g + (Number(t.protein_g) || 0),
  fat_g: a.fat_g + (Number(t.fat_g) || 0),
  carbs_g: a.carbs_g + (Number(t.carbs_g) || 0),
})
const round = (m: Macros): Macros => ({ calories: Math.round(m.calories), protein_g: Math.round(m.protein_g), fat_g: Math.round(m.fat_g), carbs_g: Math.round(m.carbs_g) })

/**
 * Is the planned item already in the food log? The log entry decides when this device has it
 * (deleted there → no longer eaten, it can be marked again); otherwise the plan's own mark
 * (another device logged it and the entry hasn't arrived here yet).
 */
export function isEaten(item: Pick<PlanItem, 'id' | 'eaten_at'>, food: Record<string, Pick<FoodEntry, 'deleted' | 'status'>>): boolean {
  const entry = food[item.id]
  if (entry) return !entry.deleted && entry.status === 'ok'
  return Boolean(item.eaten_at)
}

/** Live (not deleted) planned items of a day, in the order they were added. */
export function planForDate(plan: Record<string, PlanItem>, date: string): PlanItem[] {
  return Object.values(plan)
    .filter((p) => p.date === date && !p.deleted)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
}

export interface PlanDayTotals {
  /** already in the food log for the day (planned-and-eaten + anything eaten outside the plan) */
  actual: Macros
  /** planned items not eaten yet */
  remaining: Macros
  /** actual + remaining — the day as planned */
  expected: Macros
  plannedCount: number
  eatenCount: number
}

export function planDayTotals(items: PlanItem[], dayFood: FoodEntry[], food: Record<string, Pick<FoodEntry, 'deleted' | 'status'>>): PlanDayTotals {
  let actual = ZERO
  for (const f of dayFood) if (!f.deleted && f.status === 'ok') actual = add(actual, f.totals)
  let remaining = ZERO
  let eatenCount = 0
  for (const p of items) {
    if (isEaten(p, food)) eatenCount++
    else remaining = add(remaining, p.totals)
  }
  return { actual: round(actual), remaining: round(remaining), expected: round(add(actual, remaining)), plannedCount: items.length, eatenCount }
}

export type BalanceKind = 'deficit' | 'maintenance' | 'surplus'
/** within ±100 kcal of the expected burn counts as maintenance */
export const MAINTENANCE_BAND = 100

/** Expected balance = expected intake − expected burn (negative = deficit). */
export function expectedBalance(intake: number, burn: number): { balance: number; kind: BalanceKind } {
  const balance = Math.round(intake - burn)
  const kind: BalanceKind = balance < -MAINTENANCE_BAND ? 'deficit' : balance > MAINTENANCE_BAND ? 'surplus' : 'maintenance'
  return { balance, kind }
}

/** Total grams of a planned item (the quantity shown next to it). */
export const planGrams = (p: Pick<PlanItem, 'items'>) => Math.round(p.items.reduce((g, i) => g + (Number(i.grams) || 0), 0))

/** The food-log entry for "אכלתי": same id, same date and meal, the planned values as they are. */
export function entryFromPlan(p: PlanItem, now: string, existing?: Pick<FoodEntry, 'created_at'>): FoodEntry {
  return {
    id: p.id,
    date: p.date,
    meal: p.meal,
    title: p.title,
    emoji: p.emoji,
    items: p.items.map((i) => ({ ...i })),
    totals: { ...p.totals },
    confidence: p.confidence,
    provider: p.provider,
    raw_text: p.raw_text,
    status: 'ok',
    created_at: existing?.created_at ?? now,
    updated_at: now,
    deleted: false,
  }
}

/** A new planned item from an analysis / a past meal / a favourite. */
export function newPlanItem(src: { title: string; emoji: string; items: FoodItem[]; totals: Totals; confidence: number; provider: string; raw_text?: string }, o: { id: string; date: string; meal: Meal; now: string; itemId: () => string }): PlanItem {
  return {
    id: o.id,
    date: o.date,
    meal: o.meal,
    title: src.title,
    emoji: src.emoji,
    items: src.items.map((i) => ({ ...i, id: o.itemId() })),
    totals: { ...src.totals },
    confidence: src.confidence,
    provider: src.provider,
    raw_text: src.raw_text,
    eaten_at: null,
    created_at: o.now,
    updated_at: o.now,
  }
}

// ── planned workouts ──────────────────────────────────────────────────────

/** Done = the workout log has it (live) on this device; otherwise the plan's own mark. */
export function isWorkoutDone(w: Pick<PlanWorkout, 'id' | 'done_at'>, exercise: Record<string, Pick<Exercise, 'deleted'>>): boolean {
  const ex = exercise[w.id]
  if (ex) return !ex.deleted
  return Boolean(w.done_at)
}

export function planWorkoutsForDate(plan: Record<string, PlanWorkout>, date: string): PlanWorkout[] {
  return Object.values(plan)
    .filter((w) => w.date === date && !w.deleted)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
}

/** The workout-log entry for "עשיתי": same id, the planned details as they are. */
export function exerciseFromPlan(w: PlanWorkout, now: string, existing?: Pick<Exercise, 'created_at'>): Exercise {
  return {
    id: w.id,
    date: w.date,
    type: w.type,
    duration_min: w.duration_min,
    distance_km: w.distance_km,
    intensity: w.intensity,
    rest: w.rest,
    muscles: w.muscles?.length ? [...w.muscles] : undefined,
    volume_kg: w.volume_kg,
    outside_health: w.outside_health || undefined,
    origin: 'manual',
    created_at: existing?.created_at ?? now,
    updated_at: now,
    deleted: false,
  }
}

/**
 * The planned workouts not done yet, as workouts for the EXPECTED burn: they haven't happened, so
 * Apple Health can't have them — their estimate is always added (outside_health).
 */
export function expectedWorkouts(items: PlanWorkout[], exercise: Record<string, Pick<Exercise, 'deleted'>>, now: string): Exercise[] {
  return items.filter((w) => !isWorkoutDone(w, exercise)).map((w) => ({ ...exerciseFromPlan(w, now), outside_health: true }))
}
