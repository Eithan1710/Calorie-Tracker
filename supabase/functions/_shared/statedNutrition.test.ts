import { describe, expect, it, vi } from 'vitest'
import { analysisFromStated, applyStatedNutrition, describesWholeMeal, parseStatedNutrition, statedFoodName } from './statedNutrition.ts'
import { analyzeFood, isOilItem } from './pipeline.ts'
import { ProviderError, type NutritionAIProvider } from './providers.ts'

const noEnv = (k: string) => ({ USDA_FDC_DISABLED: 'true' })[k as 'USDA_FDC_DISABLED']
const fake = (reply: string): NutritionAIProvider => ({ id: 'a', supportsVision: true, complete: vi.fn(async () => ({ text: reply, model: 'm' })) })

describe('values the user wrote', () => {
  it('reads dietary fibre too ("סיבים 17.8") — kept on the item, never in the calories', () => {
    const s = parseStatedNutrition('גרנולה\nקלוריות 442\nחלבון 26\nפחמימות 52\nשומן 10.5\nסיבים 17.8')
    expect(s).toEqual({ kcal: 442, protein_g: 26, carbs_g: 52, fat_g: 10.5, fiber_g: 17.8, per100: false })
    expect(parseStatedNutrition('חטיף 200 קלוריות 10 גרם חלבון 5 גרם סיבים תזונתיים')?.fiber_g).toBe(5)
    const a = analysisFromStated('חטיף 200 קלוריות 10 גרם חלבון 20 גרם פחמימות 8 גרם שומן 5 גרם סיבים', parseStatedNutrition('חטיף 200 קלוריות 10 גרם חלבון 20 גרם פחמימות 8 גרם שומן 5 גרם סיבים')!)!
    const it0 = a.items[0]
    expect(Math.round(((it0.per100.fiber_g ?? 0) * it0.grams) / 100)).toBe(5)
    expect(a.totals.calories).toBe(200)
    expect(statedFoodName('חטיף 200 קלוריות 10 גרם חלבון 5 גרם סיבים')).toBe('חטיף')
  })

  it('30.11: one nutrient per line, "כ-" after the name — the number above is never the next nutrient', () => {
    const want = { kcal: 386, protein_g: 35, carbs_g: 49, fat_g: 7, per100: false }
    expect(parseStatedNutrition('קלוריות כ-386\nחלבון כ-35 גרם\nפחמימות כ-49 גרם\nשומן כ-7 גרם\nעוגת שוקלד חלבון')).toEqual(want)
    expect(parseStatedNutrition('עוגת שוקולד חלבון\nקלוריות 386\nחלבון 35 גרם\nפחמימות 49\nשומן 7')).toEqual(want)
    expect(parseStatedNutrition('עוגת שוקלד חלבון קלוריות כ-386 חלבון כ-35 גרם פחמימות כ-49 גרם שומן כ-7 גרם')).toEqual(want)
    expect(statedFoodName('קלוריות כ-386\nחלבון כ-35 גרם\nפחמימות כ-49 גרם\nשומן כ-7 גרם\nעוגת שוקלד חלבון')).toBe('עוגת שוקלד חלבון')
    // the number-first layout on separate lines still works
    expect(parseStatedNutrition('עוגה\n386 קלוריות\n35 גרם חלבון\n49 גרם פחמימות\n7 גרם שומן')).toEqual({ ...want })
  })

  it('reads calories and macros in the ways people write them', () => {
    expect(parseStatedNutrition('טוקיו נודלס 750 קלוריות 45 חלבון 85 פחמימות 25 שומן')).toEqual({ kcal: 750, protein_g: 45, carbs_g: 85, fat_g: 25, per100: false })
    expect(parseStatedNutrition('טוקיו נודלס \n\t•\tקלוריות: 750\n\t•\tחלבון: 45 גרם\n\t•\tפחמימות: 85 גרם\n\t•\tשומן: 25 גרם')).toEqual({ kcal: 750, protein_g: 45, carbs_g: 85, fat_g: 25, per100: false })
    expect(parseStatedNutrition('משקה חלבון של גו בטעם עוגיות 230 קלוריות 25 גרם חלבון')).toEqual({ kcal: 230, protein_g: 25, per100: false })
    expect(parseStatedNutrition('wrap 520 kcal, 30g protein, 18g fat')).toEqual({ kcal: 520, protein_g: 30, fat_g: 18, per100: false })
    expect(parseStatedNutrition('בר 1,200 קק״ל')).toMatchObject({ kcal: 1200 })
    expect(parseStatedNutrition('יוגורט 150 גרם, 60 קלוריות ל-100 גרם')).toMatchObject({ kcal: 60, per100: true })
    // macros only → energy from Atwater
    expect(parseStatedNutrition('סלט 10 חלבון 20 פחמימות 5 שומן')).toMatchObject({ kcal: 165 })
  })

  it('ignores text that only names foods or percentages', () => {
    expect(parseStatedNutrition('משקה חלבון של גו בטעם עוגיות')).toBeNull()
    expect(parseStatedNutrition('200 גרם חזה עוף ויוגורט 0% שומן')).toBeNull()
    expect(parseStatedNutrition('חלב 3 אחוז שומן')).toBeNull()
    expect(parseStatedNutrition('4 חלבונים של ביצה')).toBeNull()
    expect(parseStatedNutrition('קפה 20 קלוריות ועוגה 300 קלוריות')).toBeNull() // two foods, two values
    expect(parseStatedNutrition('750 קלוריות 450 חלבון')).toBeNull() // a misread: protein can't carry that energy
  })

  it('knows when the values are for one dish', () => {
    expect(describesWholeMeal('טוקיו נודלס עם עוף 750 קלוריות')).toBe(true)
    expect(describesWholeMeal('סלט ושניצל 400 קלוריות')).toBe(false)
    expect(describesWholeMeal('סלט, שניצל 400 קלוריות')).toBe(false)
  })

  it('the meal becomes one item with exactly the stated values; unstated macros close the energy', () => {
    const item = (o: object) => ({ id: 'x', name: 'משקה', grams: 340, per100: { kcal: 60, protein_g: 6, fat_g: 1.5, carbs_g: 6 }, calories: 204, protein_g: 20.4, fat_g: 5.1, carbs_g: 20.4, confidence: 0.6, assumptions: [], source: 'ai' as const, basis: 'counted' as const, ...o })
    const a = { title: 'משקה', emoji: '🥤', items: [item({})], totals: { calories: 204, protein_g: 20.4, fat_g: 5.1, carbs_g: 20.4 }, overall_confidence: 0.6, clarification: null, provider: 'a' }
    const r = applyStatedNutrition(a, { kcal: 230, protein_g: 25, per100: false }, { wholeMeal: true })
    expect(r.items).toHaveLength(1)
    expect(r.totals.calories).toBe(230)
    expect(r.totals.protein_g).toBe(25)
    // the rest of the energy (230 − 100) split over fat and carbs in their analysed proportion
    expect(Math.round(r.totals.fat_g * 9 + r.totals.carbs_g * 4)).toBeGreaterThanOrEqual(128)
    expect(Math.round(r.totals.fat_g * 9 + r.totals.carbs_g * 4)).toBeLessThanOrEqual(132)
    expect(r.items[0]).toMatchObject({ origin: 'manual', verification: 'label', source: 'manual', db_key: null, ref_name: 'לפי הערכים שכתבת' })
    expect(r.items[0].per100.kcal).toBeCloseTo(67.6, 1)
    // per 100 g: scales with the portion
    const p = applyStatedNutrition(a, { kcal: 60, protein_g: 10, per100: true }, { wholeMeal: true })
    expect(p.totals.calories).toBe(204)
    expect(p.totals.protein_g).toBe(34)
  })

  it('11.11: "טוקיו נודלס 750 קלוריות…" is logged with those values, not as plain cooked pasta', async () => {
    const reply = JSON.stringify({
      status: 'ok', meal_title_he: 'טוקיו נודלס', emoji: '🍜', overall_confidence: 0.9, clarification_he: null,
      items: [{ name_he: 'טוקיו נודלס', name_en: 'Tokyo noodles', db_key: 'pasta_cooked', grams: 450, state: 'cooked', quantity_basis: 'estimated', confidence: 0.95, assumptions: ['השתמשתי בערכים התזונתיים שהוזנו'] }],
    })
    for (const text of ['טוקיו נודלס 750 קלוריות 45 חלבון 85 פחמימות 25 שומן', 'טוקיו נודלס \n\t•\tקלוריות: 750\n\t•\tחלבון: 45 גרם\n\t•\tפחמימות: 85 גרם\n\t•\tשומן: 25 גרם']) {
      const r = await analyzeFood({ mode: 'analyze', text }, { env: noEnv, providers: [fake(reply)] })
      expect(r.ok).toBe(true)
      if (!r.ok) return
      expect(r.analysis.totals).toEqual({ calories: 750, protein_g: 45, fat_g: 25, carbs_g: 85 })
      expect(r.analysis.items[0].name).toBe('טוקיו נודלס')
      expect(r.analysis.items[0].ref).toBeUndefined()
    }
    // a correction of the amount keeps the values the user wrote
    const c = await analyzeFood({ mode: 'correct', text: 'טוקיו נודלס 750 קלוריות 45 חלבון', correction: 'זה היה 400 גרם', previous: [] }, { env: noEnv, providers: [fake(reply)] })
    expect(c.ok && c.analysis.totals.calories).toBe(750)
    // without stated values the table is used as before
    const plain = await analyzeFood({ mode: 'analyze', text: 'טוקיו נודלס' }, { env: noEnv, providers: [fake(reply)] })
    expect(plain.ok && plain.analysis.items[0].ref).toBe('cur:pasta_cooked')
  })
})

describe('stated values without waiting for the AI (19.11)', () => {
  const text = 'ציקן לימון 1,300 קלוריות בסך הכול:\n\n\t•\tחלבון: כ-60 גרם\n\t•\tפחמימות: כ-160 גרם\n\t•\tשומן: כ-40 גרם'

  it('reads "חלבון: כ-60 גרם" and never gives one nutrient the next one\'s number', () => {
    expect(parseStatedNutrition(text)).toEqual({ kcal: 1300, protein_g: 60, carbs_g: 160, fat_g: 40, per100: false })
    expect(parseStatedNutrition('חלבון: 60 גרם פחמימות: 160 גרם שומן: 40 גרם')).toEqual({ kcal: 1240, protein_g: 60, carbs_g: 160, fat_g: 40, per100: false })
    expect(statedFoodName(text)).toBe('ציקן לימון')
    expect(statedFoodName('1,300 קלוריות בסך הכול: חלבון: כ-60 גרם')).toBe('ארוחה')
  })

  it('all four values written → logged at once, the AI is not called', async () => {
    const slow = { id: 'a', supportsVision: true, complete: vi.fn(async () => ({ text: '{}', model: 'm' })) }
    const r = await analyzeFood({ mode: 'analyze', text }, { env: noEnv, providers: [slow] })
    expect(slow.complete).not.toHaveBeenCalled()
    expect(r.ok && r.analysis.totals).toEqual({ calories: 1300, protein_g: 60, fat_g: 40, carbs_g: 160 })
    expect(r.ok && r.analysis.items[0].name).toBe('ציקן לימון')
  })

  it('only calories written and every AI down → still logged with the calories', async () => {
    const down = { id: 'a', supportsVision: true, complete: vi.fn(async () => { throw new ProviderError('timeout', 'timeout') }) }
    const r = await analyzeFood({ mode: 'analyze', text: 'ציקן לימון 1,300 קלוריות' }, { env: noEnv, providers: [down] })
    expect(r.ok && r.analysis.totals.calories).toBe(1300)
  })

  it('a provider that hangs leaves time for the next one', async () => {
    const hang: NutritionAIProvider = { id: 'gemini', supportsVision: true, complete: (_r, signal) => new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new ProviderError('timeout', 'timeout')))) }
    const reply = JSON.stringify({ status: 'ok', meal_title_he: 'תפוח', emoji: '🍎', overall_confidence: 0.9, clarification_he: null, items: [{ name_he: 'תפוח', name_en: 'apple', db_key: 'apple', grams: 150, state: 'raw', quantity_basis: 'estimated', confidence: 0.9, assumptions: [] }] })
    const env = (k: string) => ({ USDA_FDC_DISABLED: 'true', AI_TIMEOUT_MS: '900', AI_FALLBACK_RESERVE_MS: '400' })[k as 'USDA_FDC_DISABLED']
    const t = Date.now()
    const r = await analyzeFood({ mode: 'analyze', text: 'תפוח' }, { env, providers: [hang, fake(reply)] })
    expect(r.ok && r.analysis.provider).toBe('a')
    expect(Date.now() - t).toBeLessThan(800)
  })
})

describe('oil the user wrote, without a catalog key', () => {
  it('29.11: "שמן זית" with no db_key still swaps the oily salad record for the plain one', async () => {
    const reply = JSON.stringify({
      status: 'ok', meal_title_he: 'סלט עם חזה עוף', emoji: '🥗', overall_confidence: 0.8, clarification_he: null,
      items: [
        { name_he: 'סלט ירקות', name_en: 'vegetable salad', db_key: 'salad_oil', grams: 250, state: 'as_sold', quantity_basis: 'estimated', confidence: 0.7, assumptions: [] },
        { name_he: 'שמן זית', name_en: 'olive oil', db_key: null, grams: 10, state: 'as_sold', quantity_basis: 'stated', confidence: 0.9, assumptions: [], est_per100: { kcal: 884, protein_g: 0, fat_g: 100, carbs_g: 0 } },
      ],
    })
    const r = await analyzeFood({ mode: 'analyze', text: 'סלט ירקות עם 10 גרם שמן זית' }, { env: noEnv, providers: [fake(reply)] })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.analysis.items[0].ref).toBe('cur:salad_veg')
    expect(r.analysis.items).toHaveLength(2)
  })

  it('knows oil by name, but not food packed in oil', () => {
    expect(isOilItem({ name_he: 'שמן זית' })).toBe(true)
    expect(isOilItem({ name_he: 'חמאה' })).toBe(true)
    expect(isOilItem({ name_he: 'x', name_en: 'olive oil' })).toBe(true)
    expect(isOilItem({ name_he: 'טונה בשמן' })).toBe(false)
    expect(isOilItem({ name_he: 'שמנת' })).toBe(false)
    expect(isOilItem({ name_he: 'x', db_key: 'olive_oil' })).toBe(true)
  })
})

describe('fibre on every item', () => {
  it("an AI estimate keeps the model's fibre (it never changes the calories)", async () => {
    const reply = JSON.stringify({
      status: 'ok', meal_title_he: 'קערת דגנים', emoji: '🥣', overall_confidence: 0.7, clarification_he: null,
      items: [
        { name_he: 'עוגיית קינואה של סבתא', name_en: 'grandma quinoa cookie', db_key: null, grams: 40, state: 'as_sold', quantity_basis: 'stated', confidence: 0.7, assumptions: [],
          est_per100: { kcal: 380, protein_g: 10, fat_g: 6, carbs_g: 65, fiber_g: 9 } },
      ],
    })
    const r = await analyzeFood({ mode: 'analyze', text: '40 גרם עוגיית קינואה של סבתא' }, { env: noEnv, providers: [fake(reply)] })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.analysis.items[0].per100.fiber_g).toBe(9)
  })
})
