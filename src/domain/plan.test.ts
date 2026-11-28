import { describe, expect, it } from 'vitest'
import { entryFromPlan, exerciseFromPlan, expectedBalance, expectedWorkouts, isEaten, isWorkoutDone, newPlanItem, planDayTotals, planForDate, planGrams, planWorkoutsForDate } from './plan'
import type { FoodEntry, PlanItem, PlanWorkout } from '../data/types'

const NOW = '2026-11-28T10:00:00.000Z'
let n = 0
const plan = (id: string, kcal: number, o: Partial<PlanItem> = {}): PlanItem => ({
  ...newPlanItem(
    { title: `פריט ${id}`, emoji: '🍽️', items: [{ id: 'x', name: 'x', grams: 100, calories: kcal, protein_g: 10, fat_g: 5, carbs_g: 20 } as PlanItem['items'][number]], totals: { calories: kcal, protein_g: 10, fat_g: 5, carbs_g: 20 }, confidence: 0.9, provider: 'db' },
    { id, date: '2026-11-28', meal: 'lunch', now: NOW, itemId: () => `i${++n}` },
  ),
  ...o,
})

const logged = (id: string, kcal: number, o: Partial<FoodEntry> = {}): FoodEntry => ({
  id, date: '2026-11-28', meal: 'lunch', title: 'x', emoji: '🍽️', items: [], totals: { calories: kcal, protein_g: 5, fat_g: 1, carbs_g: 2 }, confidence: 0.9, provider: 'db', status: 'ok', created_at: NOW, updated_at: NOW, ...o,
})

describe('meal planner', () => {
  it('"אכלתי" becomes a food-log entry with the same id and the planned values', () => {
    const p = plan('p1', 420)
    const e = entryFromPlan(p, NOW)
    expect(e.id).toBe('p1')
    expect(e).toMatchObject({ date: '2026-11-28', meal: 'lunch', status: 'ok', deleted: false })
    expect(e.totals).toEqual(p.totals)
    // marking again (double tap / retry) produces the same key — it can only rewrite that entry
    expect(entryFromPlan(p, NOW).id).toBe(e.id)
    // a restored entry keeps when it was first logged
    expect(entryFromPlan(p, '2026-11-28T12:00:00.000Z', { created_at: NOW }).created_at).toBe(NOW)
  })

  it('eaten = the log entry exists and is live; a deleted log entry means not eaten', () => {
    const p = plan('p1', 100)
    expect(isEaten(p, {})).toBe(false)
    expect(isEaten(p, { p1: logged('p1', 100) })).toBe(true)
    expect(isEaten(p, { p1: logged('p1', 100, { deleted: true }) })).toBe(false)
    // marked on another device, entry not here yet
    expect(isEaten({ ...p, eaten_at: NOW }, {})).toBe(true)
  })

  it('expected day = the food log + planned items not eaten yet; nothing counted twice', () => {
    const a = plan('a', 400)
    const b = plan('b', 300)
    const c = plan('c', 200)
    // b eaten (in the log under b's id), plus an unplanned snack in the log
    const food = { b: logged('b', 300), s: logged('s', 150) }
    const t = planDayTotals([a, b, c], Object.values(food), food)
    expect(t.actual.calories).toBe(450) // b + the unplanned snack
    expect(t.remaining.calories).toBe(600) // a + c
    expect(t.expected.calories).toBe(1050)
    expect(t.eatenCount).toBe(1)
    expect(t.plannedCount).toBe(3)
    expect(t.expected.protein_g).toBe(Math.round(5 + 5 + 10 + 10))
    // a deleted log entry and a pending one don't count as eaten food
    const f2 = { b: logged('b', 300, { deleted: true }), q: logged('q', 999, { status: 'pending' }) }
    const t2 = planDayTotals([a, b], Object.values(f2), f2)
    expect(t2.actual.calories).toBe(0)
    expect(t2.remaining.calories).toBe(700)
  })

  it('planned items of a day: live ones only, in the order added', () => {
    const items = { x: plan('x', 1, { created_at: '2026-11-28T09:00:00Z' }), y: plan('y', 1, { created_at: '2026-11-28T08:00:00Z' }), z: plan('z', 1, { deleted: true }), w: plan('w', 1, { date: '2026-11-29' }) }
    expect(planForDate(items, '2026-11-28').map((p) => p.id)).toEqual(['y', 'x'])
  })

  it('expected balance: deficit / maintenance (±100) / surplus', () => {
    expect(expectedBalance(1800, 2200)).toEqual({ balance: -400, kind: 'deficit' })
    expect(expectedBalance(2150, 2200)).toEqual({ balance: -50, kind: 'maintenance' })
    expect(expectedBalance(2300, 2200)).toEqual({ balance: 100, kind: 'maintenance' })
    expect(expectedBalance(2400, 2200)).toEqual({ balance: 200, kind: 'surplus' })
  })

  it('quantity = the grams of the planned item', () => {
    expect(planGrams(plan('g', 1))).toBe(100)
  })
})

describe('planned workouts', () => {
  const w = (id: string, o: Partial<PlanWorkout> = {}): PlanWorkout => ({ id, date: '2026-11-28', type: 'strength', duration_min: 60, intensity: 'moderate', done_at: null, created_at: NOW, updated_at: NOW, ...o })

  it('"עשיתי" = a workout entry with the same id and the planned details', () => {
    const ex = exerciseFromPlan(w('w1', { muscles: ['legs'], outside_health: true }), NOW)
    expect(ex).toMatchObject({ id: 'w1', date: '2026-11-28', type: 'strength', duration_min: 60, intensity: 'moderate', origin: 'manual', outside_health: true, deleted: false })
    expect(ex.muscles).toEqual(['legs'])
    // measured by Apple Health (Hevy / the phone): logged without the "add on top" flag
    expect(exerciseFromPlan(w('w2'), NOW).outside_health).toBeUndefined()
  })

  it('only planned workouts not done yet feed the expected burn, always as "add the estimate"', () => {
    const a = w('a')
    const b = w('b', { type: 'run', duration_min: 30 })
    const ex = { b: { deleted: false } }
    const expected = expectedWorkouts([a, b], ex, NOW)
    expect(expected.map((e) => e.id)).toEqual(['a'])
    expect(expected[0].outside_health).toBe(true)
    expect(isWorkoutDone(b, ex)).toBe(true)
    expect(isWorkoutDone(b, { b: { deleted: true } })).toBe(false)
    expect(isWorkoutDone({ ...a, done_at: NOW }, {})).toBe(true)
  })

  it('a day: live planned workouts in the order added', () => {
    const items = { x: w('x', { created_at: '2026-11-28T09:00:00Z' }), y: w('y', { created_at: '2026-11-28T08:00:00Z' }), z: w('z', { deleted: true }), t: w('t', { date: '2026-11-29' }) }
    expect(planWorkoutsForDate(items, '2026-11-28').map((i) => i.id)).toEqual(['y', 'x'])
  })
})
