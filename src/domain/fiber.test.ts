import { describe, expect, it } from 'vitest'
import { fiberOf, fiberPer100, itemFiber } from './fiber'
import type { FoodEntry, FoodItem } from '../data/types'
import { FOOD_BY_KEY } from '../../supabase/functions/_shared/foodDb.ts'

const item = (name: string, grams: number, per100: FoodItem['per100'], extra: Partial<FoodItem> = {}): FoodItem => {
  const k = grams / 100
  return {
    id: name, name, grams, per100,
    calories: Math.round(per100.kcal * k), protein_g: per100.protein_g * k, fat_g: per100.fat_g * k, carbs_g: per100.carbs_g * k,
    confidence: 0.9, assumptions: [], source: 'manual', ...extra,
  }
}

const entry = (items: FoodItem[], status: FoodEntry['status'] = 'ok'): FoodEntry => ({
  id: 'e', date: '2026-12-01', meal: 'lunch', title: 't', emoji: '🍽️', items,
  totals: { calories: 0, protein_g: 0, fat_g: 0, carbs_g: 0 }, confidence: 0.9, provider: 'test', status,
  created_at: '2026-12-01T12:00:00Z', updated_at: '2026-12-01T12:00:00Z',
} as FoodEntry)

describe('fibre', () => {
  it("uses the item's own per-100 g fibre first", () => {
    expect(itemFiber(item('נודלס', 200, { kcal: 138, protein_g: 4.5, fat_g: 2, carbs_g: 25, fiber_g: 1.8 }))).toBeCloseTo(3.6)
  })

  it('falls back to the curated record (db_key) for items saved without fibre', () => {
    const pita = FOOD_BY_KEY.pita
    expect(pita.fib).toBeDefined()
    const it = item('פיתה', 100, { kcal: 227, protein_g: 8, fat_g: 1.2, carbs_g: 45.5 }, { db_key: 'pita' })
    expect(fiberPer100(it)).toBe(pita.fib)
  })

  it('falls back to a curated food with the exact same name (manual items)', () => {
    const it = item('פיתה', 101, { kcal: 228, protein_g: 7.9, fat_g: 1.2, carbs_g: 45.5 })
    expect(itemFiber(it)).toBeCloseTo((101 * FOOD_BY_KEY.pita.fib!) / 100)
  })

  it('treats foods with almost no carbohydrate (meat, oil) as fibre-free', () => {
    expect(itemFiber(item('חזה עוף מבושל', 150, { kcal: 167, protein_g: 30.7, fat_g: 4, carbs_g: 0 }))).toBe(0)
    expect(itemFiber(item('שמן זית', 13.5, { kcal: 884, protein_g: 0, fat_g: 100, carbs_g: 0 }))).toBe(0)
  })

  it('reports unknown items instead of counting them as zero', () => {
    const mystery = item('מנה מיוחדת', 250, { kcal: 160, protein_g: 10, fat_g: 4, carbs_g: 20 })
    expect(itemFiber(mystery)).toBeNull()
    const t = fiberOf([entry([mystery, item('נודלס', 100, { kcal: 138, protein_g: 4.5, fat_g: 2, carbs_g: 25, fiber_g: 2 })])])
    expect(t).toEqual({ grams: 2, complete: false, unknownItems: 1 })
  })

  it('ignores pending entries and near-zero-calorie items', () => {
    const t = fiberOf([
      entry([item('מנה מיוחדת', 250, { kcal: 160, protein_g: 10, fat_g: 4, carbs_g: 20 })], 'pending'),
      entry([item('קולה זירו', 330, { kcal: 1, protein_g: 0, fat_g: 0, carbs_g: 0.3 })]),
    ])
    expect(t).toEqual({ grams: 0, complete: true, unknownItems: 0 })
  })
})
