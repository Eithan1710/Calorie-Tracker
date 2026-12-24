import { describe, expect, it } from 'vitest'
import { FOOD_BY_KEY } from '../../supabase/functions/_shared/foodDb.ts'
import { per100FromRef, scale } from '../../supabase/functions/_shared/nutrition.ts'
import { activeSteps, amountKey, categoryById, choicesOf, fiberOf, quickLines, quickMeal, quickTitle, QUICK_CATEGORIES } from './quickAdd'

const kcalOf = (key: string, grams: number) => scale(per100FromRef(FOOD_BY_KEY[key]), grams).calories
const yogurt = categoryById('protein_yogurt')!
const frishman = categoryById('frishman')!
const aywa = categoryById('aywa')!
const shivata = categoryById('shivata')!
const snacks = categoryById('snacks')!

describe('quick add — every category', () => {
  it('every food is in the database (nothing invented)', () => {
    for (const cat of QUICK_CATEGORIES) {
      for (const p of cat.base ?? []) expect(Boolean(FOOD_BY_KEY[p.key])).toBe(true)
      for (const step of cat.steps) expect(choicesOf(step).map((c) => c.id), `${cat.id}/${step.id}`).toEqual(step.choices.map((c) => c.id))
    }
  })
})

describe('quick add — protein yogurt', () => {
  it('offers every protein yogurt of the database', () => {
    expect(yogurt.steps[0].choices.flatMap((c) => c.parts.map((p) => p.key)).sort()).toEqual([
      'protein_yogurt', 'yoplait_go', 'yoplait_go_apple_pie', 'yoplait_go_berries', 'yoplait_go_cherry',
      'yoplait_go_kiwi', 'yoplait_go_mango', 'yoplait_go_peach', 'yoplait_go_pineapple', 'yoplait_go_vanilla',
    ])
  })

  it('no meal before a yogurt is chosen', () => {
    expect(quickMeal(yogurt, {})).toBeNull()
    expect(quickMeal(yogurt, { carb: ['oats'] })).toBeNull()
  })

  it('a yogurt alone ("none" everywhere else) = the database values of the cup', () => {
    const m = quickMeal(yogurt, { yogurt: ['yoplait_go'], carb: null, sweetener: null, chocolate: null })!
    expect(m.items).toHaveLength(1)
    expect(m.totals.calories).toBe(144)
    expect(m.totals.protein_g).toBe(20)
    expect(m.title).toBe('יוגורט חלבון GO טבעי')
  })

  it('apple pie + protein granola 30 g + dark chocolate 10 g — each part from the database, added once', () => {
    const m = quickMeal(yogurt, { yogurt: ['yoplait_go_apple_pie'], carb: ['protein_granola'], sweetener: null, chocolate: ['dark_chocolate'] })!
    expect(m.items.map((i) => i.db_key)).toEqual(['yoplait_go_apple_pie', 'protein_granola', 'dark_chocolate'])
    expect(m.totals.calories).toBe(kcalOf('yoplait_go_apple_pie', 200) + kcalOf('protein_granola', 30) + kcalOf('dark_chocolate', 10))
    expect(m.totals.calories).toBe(142 + 133 + 60)
    expect(fiberOf(m.items)).toBeCloseTo(0 + 5.3 + 1.1, 1)
    expect(m.title).toBe('יוגורט חלבון GO פאי תפוחים עם גרנולה חלבון ושוקולד מריר')
  })

  it('the amount of each part counts (and 0 g drops it)', () => {
    const picks = { yogurt: ['protein_yogurt'], carb: ['oats'] }
    const a = quickMeal(yogurt, picks)!
    const b = quickMeal(yogurt, picks, { [amountKey('carb', 'oats', 0)]: 60 })!
    expect(b.totals.calories - a.totals.calories).toBe(kcalOf('oats', 60) - kcalOf('oats', 30))
    expect(quickMeal(yogurt, picks, { [amountKey('carb', 'oats', 0)]: 0 })!.items).toHaveLength(1)
  })

  it('names three toppings in Hebrew order', () => {
    expect(quickTitle(yogurt, { yogurt: ['yoplait_go_cherry'], carb: ['oats'], sweetener: ['honey'], chocolate: ['milk_chocolate'] })).toBe('יוגורט חלבון GO דובדבן עם שיבולת שועל, דבש ושוקולד חלב')
  })
})

describe('quick add — Frishman', () => {
  it('the salad and the chicken are always in it — the same 325 kcal as the favourite', () => {
    const m = quickMeal(frishman, {})!
    expect(m.items.map((i) => i.db_key)).toEqual(['frishman_salad', 'frishman_chicken'])
    expect(m.totals.calories).toBeCloseTo(75 + 250, -1)
    expect(m.totals.protein_g).toBeCloseTo(49, 0)
  })

  it('oil, garlic-lemon and pita: yes / no each', () => {
    const all = quickMeal(frishman, { oil: ['yes'], garlic_lemon: ['yes'], pita: ['yes'], zaatar: ['yes'], lemonade: null })!
    expect(all.items.map((i) => i.db_key)).toEqual(['frishman_salad', 'frishman_chicken', 'olive_oil', 'garlic_lemon', 'pita', 'zaatar_pita'])
    expect(all.items.at(-1)!.grams).toBe(30)
    expect(all.totals.calories).toBeCloseTo(75 + 250 + 120 + 15 + kcalOf('pita', 100) + kcalOf('zaatar_pita', 30), -1)
    expect(all.title).toBe('פרישמן: סלט חזה עוף עם שמן זית (כף), שום לימון (כפית), פיתה ופיתה זעתר בצד')
    const none = quickMeal(frishman, { oil: null, garlic_lemon: null, pita: null, zaatar: null, lemonade: null })!
    expect(none.items).toHaveLength(2)
    expect(none.title).toBe('פרישמן: סלט חזה עוף')
  })
})

describe('quick add — Frishman lemonade', () => {
  it('לימונדה? yes = a 250 ml glass, 160 kcal', () => {
    const m = quickMeal(frishman, { oil: null, garlic_lemon: null, pita: null, zaatar: null, lemonade: ['yes'] })!
    expect(m.items.map((i) => i.db_key)).toEqual(['frishman_salad', 'frishman_chicken', 'lemonade'])
    expect(m.items.at(-1)!.grams).toBe(250)
    expect(m.title).toBe('פרישמן: סלט חזה עוף עם לימונדה')
    expect(kcalOf('lemonade', 250)).toBe(160)
  })
})

describe('quick add — Aywa', () => {
  it('a main is required; "משולב" = 150 g chicken + 150 g schnitzel', () => {
    expect(quickMeal(aywa, { carb: ['rice'] })).toBeNull()
    const m = quickMeal(aywa, { protein: ['mixed'], carb: ['couscous_soup'], salads: null, bread: null })!
    expect(m.items.map((i) => [i.db_key, i.grams])).toEqual([
      ['chicken_breast_cooked', 150],
      ['schnitzel', 150],
      ['couscous_home', 200],
      ['veg_soup', 250],
    ])
  })

  it('several salads at once, each counted once, and bread 70 g', () => {
    const m = quickMeal(aywa, { protein: ['chicken'], carb: ['noodles'], salads: ['cucumber_tomato', 'red_cabbage', 'olive_oil'], bread: ['yes'] })!
    expect(m.items.map((i) => i.db_key)).toEqual(['chicken_breast_cooked', 'noodles_stirfry', 'salad_veg', 'red_cabbage', 'olive_oil', 'bread_white'])
    expect(m.items.find((i) => i.db_key === 'bread_white')!.grams).toBe(70)
    expect(m.totals.calories).toBe(
      ['chicken_breast_cooked:250', 'noodles_stirfry:200', 'salad_veg:100', 'red_cabbage:50', 'olive_oil:13.5', 'bread_white:70']
        .map((s) => s.split(':'))
        .reduce((a, [k, g]) => a + kcalOf(k, Number(g)), 0),
    )
    expect(m.title).toBe('איווה: חזה עוף עם נודלס, מלפפון ועגבנייה, כרוב סגול, שמן זית ולחם')
  })
})

describe('quick add — Shivata', () => {
  it('several mains and carbs, 150 g each main', () => {
    const m = quickMeal(shivata, { protein: ['chicken', 'meatballs'], carb: ['rice', 'mashed'], salads: ['onion'] })!
    expect(m.items.map((i) => [i.db_key, i.grams])).toEqual([
      ['chicken_roast', 150],
      ['meatballs', 150],
      ['rice_home', 200],
      ['mashed_potato', 200],
      ['onion', 30],
    ])
    expect(quickMeal(shivata, { protein: [] })).toBeNull()
    const drink = quickMeal(shivata, { protein: ['beef'], carb: null, salads: null, drink: ['yes'] })!
    expect(drink.items.map((i) => [i.db_key, i.grams])).toEqual([
      ['beef_stew', 150],
      ['raspberry_soda', 330],
    ])
    expect(drink.title).toBe('שבעתה: בשר בקר עם פטל מוגז')
  })
})

describe('quick add — snacks', () => {
  it('popcorn asks about butter; Cheetos and Doritos ask which', () => {
    expect(activeSteps(snacks, {}).map((s) => s.id)).toEqual(['snack'])
    expect(activeSteps(snacks, { snack: ['popcorn'] }).map((s) => s.id)).toEqual(['snack', 'butter'])
    expect(activeSteps(snacks, { snack: ['cheetos'] }).map((s) => s.id)).toEqual(['snack', 'cheetos'])
    expect(activeSteps(snacks, { snack: ['doritos'] }).map((s) => s.id)).toEqual(['snack', 'doritos'])
    expect(quickMeal(snacks, { snack: ['popcorn'] })).toBeNull() // butter or not still open
  })

  it('popcorn with butter', () => {
    const m = quickMeal(snacks, { snack: ['popcorn'], butter: ['butter'] })!
    expect(m.items.map((i) => i.db_key)).toEqual(['popcorn_butter'])
    expect(m.title).toBe('פופקורן עם חמאה')
  })

  it("a follow-up of another snack doesn't count (changed my mind: popcorn → Bamba)", () => {
    const m = quickMeal(snacks, { snack: ['bamba'], butter: ['butter'] })!
    expect(m.items.map((i) => i.db_key)).toEqual(['bamba'])
    expect(m.title).toBe('במבה')
    expect(quickLines(snacks, { snack: ['cheetos'], cheetos: ['crunchy'] }).map((l) => l.key)).toEqual(['cheetos_crunchy'])
  })
})

describe('quick add — Nagisa', () => {
  const nagisa = categoryById('nagisa')!
  it('yakisoba asks the protein and noodles / rice', () => {
    expect(activeSteps(nagisa, { dish: ['yakisoba'] }).map((s) => s.id)).toEqual(['dish', 'yakisoba_protein', 'yakisoba_base'])
    expect(quickMeal(nagisa, { dish: ['yakisoba'], yakisoba_protein: ['salmon'] })).toBeNull()
    const m = quickMeal(nagisa, { dish: ['yakisoba'], yakisoba_protein: ['salmon'], yakisoba_base: ['noodles'] })!
    expect(m.items.map((i) => i.db_key)).toEqual(['salmon_cooked', 'noodles_stirfry', 'teriyaki_sauce'])
    expect(m.title).toBe('נגיסה: יאקיסובה עם סלמון ונודלס')
  })

  it('lemon chicken and spicy chicken are the owner\'s own figures', () => {
    // the per-100 g value is rounded: within a few kcal of the whole dish's figure
    expect(Math.abs(quickMeal(nagisa, { dish: ['lemon_chicken'] })!.totals.calories - 1300)).toBeLessThan(6)
    expect(Math.abs(quickMeal(nagisa, { dish: ['spicy_chicken'] })!.totals.calories - 900)).toBeLessThan(6)
  })

  it('toriteriyaki and pankochick ask the rice; combination B is 16 pieces', () => {
    const t = quickMeal(nagisa, { dish: ['toriteriyaki'], teriyaki_base: ['white_rice'] })!
    expect(t.items.map((i) => i.db_key)).toEqual(['chicken_breast_cooked', 'teriyaki_sauce', 'sweet_potato_fried', 'rice_white_cooked'])
    const p = quickMeal(nagisa, { dish: ['pankochick'], panko_rice: ['fried_rice'] })!
    expect(p.items.map((i) => i.db_key)).toEqual(['schnitzel', 'mayonnaise', 'fried_rice'])
    const c = quickMeal(nagisa, { dish: ['combo_b'] })!
    expect(c.items.reduce((g, i) => g + i.grams, 0)).toBe(400)
  })
})

describe('quick add — more GO flavours and M&M\'s', () => {
  it('pineapple GO with 15 g M&M\'s', () => {
    const m = quickMeal(yogurt, { yogurt: ['yoplait_go_pineapple'], carb: null, sweetener: null, chocolate: ['mnms'] })!
    expect(m.items.map((i) => [i.db_key, i.grams])).toEqual([
      ['yoplait_go_pineapple', 200],
      ['mnms', 15],
    ])
    expect(m.totals.calories).toBe(kcalOf('yoplait_go_pineapple', 200) + kcalOf('mnms', 15))
    expect(kcalOf('yoplait_go_pineapple', 200)).toBe(142)
  })
})

describe('quick add — GO vanilla', () => {
  it('a 200 g cup = 122 kcal, 20 g protein (Tnuva label)', () => {
    const m = quickMeal(yogurt, { yogurt: ['yoplait_go_vanilla'], carb: null, sweetener: null, chocolate: null })!
    expect(m.items.map((i) => [i.db_key, i.grams])).toEqual([['yoplait_go_vanilla', 200]])
    expect(m.totals.calories).toBe(122)
    expect(m.totals.protein_g).toBe(20)
  })
})
