import { describe, expect, it } from 'vitest'
import { FOOD_BY_KEY } from '../../supabase/functions/_shared/foodDb.ts'
import { per100FromRef, scale } from '../../supabase/functions/_shared/nutrition.ts'
import { categoryById, choicesOf, fiberOf, quickMeal, quickTitle, QUICK_CATEGORIES } from './quickAdd'

const yogurt = categoryById('protein_yogurt')!

describe('quick add — protein yogurt', () => {
  it('every choice is a food in the database (nothing invented)', () => {
    for (const cat of QUICK_CATEGORIES) for (const step of cat.steps) expect(choicesOf(step).map((c) => c.key)).toEqual(step.choices.map((c) => c.key))
  })

  it('offers every protein yogurt of the database', () => {
    const keys = yogurt.steps[0].choices.map((c) => c.key).sort()
    expect(keys).toEqual(['protein_yogurt', 'yoplait_go', 'yoplait_go_apple_pie', 'yoplait_go_cherry'])
  })

  it('no meal before a yogurt is chosen', () => {
    expect(quickMeal(yogurt, {})).toBeNull()
    expect(quickMeal(yogurt, { carb: { key: 'oats', grams: 30 } })).toBeNull()
  })

  it('a yogurt alone ("none" everywhere else) = the database values of the cup', () => {
    const m = quickMeal(yogurt, { yogurt: { key: 'yoplait_go', grams: 200 }, carb: null, sweetener: null, chocolate: null })!
    expect(m.items).toHaveLength(1)
    expect(m.totals.calories).toBe(144)
    expect(m.totals.protein_g).toBe(20)
    expect(m.title).toBe('יוגורט חלבון GO טבעי')
  })

  it('apple pie + protein granola 30 g + dark chocolate 10 g — each part from the database, added once', () => {
    const picks = { yogurt: { key: 'yoplait_go_apple_pie', grams: 200 }, carb: { key: 'protein_granola', grams: 30 }, sweetener: null, chocolate: { key: 'dark_chocolate', grams: 10 } }
    const m = quickMeal(yogurt, picks)!
    const want = (['yoplait_go_apple_pie', 'protein_granola', 'dark_chocolate'] as const).map((k, i) => scale(per100FromRef(FOOD_BY_KEY[k]), [200, 30, 10][i]))
    expect(m.items.map((i) => i.db_key)).toEqual(['yoplait_go_apple_pie', 'protein_granola', 'dark_chocolate'])
    expect(m.totals.calories).toBe(want.reduce((a, w) => a + w.calories, 0))
    expect(m.totals.calories).toBe(142 + 133 + 60)
    expect(m.totals.protein_g).toBeCloseTo(20 + 7.8 + 0.8, 1)
    expect(fiberOf(m.items)).toBeCloseTo(0 + 5.3 + 1.1, 1)
    expect(m.title).toBe('יוגורט חלבון GO פאי תפוחים עם גרנולה חלבון ושוקולד מריר')
  })

  it('the amount of each part counts (and 0 g drops it)', () => {
    const base = { yogurt: { key: 'protein_yogurt', grams: 200 } }
    const a = quickMeal(yogurt, { ...base, carb: { key: 'oats', grams: 30 } })!
    const b = quickMeal(yogurt, { ...base, carb: { key: 'oats', grams: 60 } })!
    expect(b.totals.calories - a.totals.calories).toBe(scale(per100FromRef(FOOD_BY_KEY.oats), 60).calories - scale(per100FromRef(FOOD_BY_KEY.oats), 30).calories)
    expect(quickMeal(yogurt, { ...base, carb: { key: 'oats', grams: 0 } })!.items).toHaveLength(1)
  })

  it('names three toppings in Hebrew order', () => {
    expect(quickTitle(yogurt, { yogurt: { key: 'yoplait_go_cherry', grams: 200 }, carb: { key: 'oats', grams: 30 }, sweetener: { key: 'honey', grams: 7 }, chocolate: { key: 'milk_chocolate', grams: 10 } }))
      .toBe('יוגורט חלבון GO דובדבן עם שיבולת שועל, דבש ושוקולד חלב')
  })
})
