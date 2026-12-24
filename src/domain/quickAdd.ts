/**
 * "הכנסה מהירה" — a common meal put together in a few taps: a category (protein yogurt, a meal at
 * Frishman / Aywa / Shivata, a snack, …) is an optional fixed base plus a short list of steps; each
 * step is a choice — one, or several — of foods from the food database, or "none". A step can be a
 * follow-up that only shows after a given choice (popcorn → with butter?).
 *
 * Every part is a curated food (FOOD_BY_KEY): its numbers come from the database, the items are
 * built exactly as the rest of the app builds them (per100FromRef + scale), and the meal is logged
 * through the same path as re-logging a meal. A new category is one more entry in QUICK_CATEGORIES.
 */
import { FOOD_BY_KEY, type FoodRef } from '../../supabase/functions/_shared/foodDb.ts'
import { newId, per100FromRef, provenanceFromRef, scale, totalsOf } from '../../supabase/functions/_shared/nutrition.ts'
import type { FoodItem, Totals } from '../../supabase/functions/_shared/schema.ts'

/** One food of a choice and its default amount. */
export interface QuickPart {
  /** curated food key */
  key: string
  /** default amount, g */
  grams: number
  /** one tap of − / + (default: by size) */
  step?: number
}

export interface QuickChoice {
  id: string
  /** short name on the button ("פאי תפוחים") */
  label: string
  /** the foods it adds — usually one ("משולב" = chicken + schnitzel); none when a follow-up step picks the food */
  parts: QuickPart[]
}

export interface QuickStep {
  id: string
  title: string
  /** false = a choice must be made */
  optional: boolean
  /** several choices at once (salads); otherwise a tap picks and moves on */
  multi?: boolean
  /** the "none" button's text (optional steps) */
  none?: string
  /** a follow-up: only when this choice was picked in that step */
  when?: { step: string; choice: string }
  choices: QuickChoice[]
}

export interface QuickCategory {
  id: string
  /** the button */
  title: string
  emoji: string
  /** the start of the meal's name: "יוגורט חלבון " + the first choice, or the whole head when there is a base */
  name: string
  /** the choices' names follow one another ("פופקורן עם חמאה") instead of "<first> עם <rest>" */
  plainName?: boolean
  /** foods that are always in it (Frishman: the salad and the chicken) */
  base?: QuickPart[]
  steps: QuickStep[]
}

const one = (id: string, label: string, key: string, grams: number, step?: number): QuickChoice => ({ id, label, parts: [{ key, grams, ...(step ? { step } : {}) }] })
const yes = (label: string, key: string, grams: number, step?: number): QuickChoice[] => [one('yes', label, key, grams, step)]
const ask = (id: string, label: string): QuickChoice => ({ id, label, parts: [] })

/** The salads of Aywa and Shivata (several at once). */
const SALADS: QuickStep = {
  id: 'salads',
  title: 'אילו סלטים? (אפשר כמה)',
  optional: true,
  multi: true,
  none: 'בלי סלט',
  choices: [
    one('cucumber_tomato', 'מלפפון ועגבנייה', 'salad_veg', 100),
    one('onion', 'בצל', 'onion', 30),
    one('red_cabbage', 'כרוב סגול', 'red_cabbage', 50),
    one('peanuts', 'בוטנים', 'peanuts', 15, 5),
    one('olive_oil', 'שמן זית', 'olive_oil', 13.5, 4.5),
  ],
}

export const QUICK_CATEGORIES: QuickCategory[] = [
  {
    id: 'protein_yogurt',
    title: 'יוגורט חלבון',
    emoji: '🥣',
    name: 'יוגורט חלבון ',
    steps: [
      {
        id: 'yogurt',
        title: 'איזה יוגורט?',
        optional: false,
        choices: [
          one('yoplait_go_apple_pie', 'GO פאי תפוחים', 'yoplait_go_apple_pie', 200, 50),
          one('yoplait_go_cherry', 'GO דובדבן', 'yoplait_go_cherry', 200, 50),
          one('yoplait_go', 'GO טבעי', 'yoplait_go', 200, 50),
          one('yoplait_go_pineapple', 'GO אננס מקורמל', 'yoplait_go_pineapple', 200, 50),
          one('yoplait_go_vanilla', 'GO וניל (אוורירי)', 'yoplait_go_vanilla', 200, 50),
          one('yoplait_go_mango', 'GO מנגו', 'yoplait_go_mango', 200, 50),
          one('yoplait_go_berries', 'GO פירות יער (אוורירי)', 'yoplait_go_berries', 200, 50),
          one('yoplait_go_kiwi', 'GO לייט קיווי', 'yoplait_go_kiwi', 200, 50),
          one('yoplait_go_peach', 'GO אפרסק', 'yoplait_go_peach', 200, 50),
          one('protein_yogurt', 'דנונה PRO', 'protein_yogurt', 200, 50),
        ],
      },
      {
        id: 'carb',
        title: 'תוספת פחמימה',
        optional: true,
        none: 'בלי תוספת',
        choices: [one('oats', 'שיבולת שועל', 'oats', 30, 10), one('protein_granola', 'גרנולה חלבון', 'protein_granola', 30, 10)],
      },
      {
        id: 'sweetener',
        title: 'ממתיק',
        optional: true,
        none: 'בלי ממתיק',
        choices: [
          one('honey', 'דבש', 'honey', 7, 7),
          one('silan', 'סילאן', 'silan', 9, 9),
          one('maple_syrup', 'סירופ מייפל', 'maple_syrup', 15, 5),
          one('sugar', 'סוכר', 'sugar', 5, 5),
        ],
      },
      {
        id: 'chocolate',
        title: 'שוקולד',
        optional: true,
        none: 'בלי שוקולד',
        choices: [
          one('dark_chocolate', 'שוקולד מריר', 'dark_chocolate', 10, 5),
          one('milk_chocolate', 'שוקולד חלב', 'milk_chocolate', 10, 5),
          one('mnms', "M&M's", 'mnms', 15, 5),
        ],
      },
    ],
  },
  {
    id: 'frishman',
    title: 'פרישמן',
    emoji: '🥙',
    name: 'פרישמן: סלט חזה עוף',
    base: [
      { key: 'frishman_salad', grams: 250 },
      { key: 'frishman_chicken', grams: 150 },
    ],
    steps: [
      { id: 'oil', title: 'שמן זית?', optional: true, none: 'בלי שמן', choices: yes('שמן זית (כף)', 'olive_oil', 13.5, 4.5) },
      { id: 'garlic_lemon', title: 'כפית שום לימון?', optional: true, none: 'בלי שום לימון', choices: yes('שום לימון (כפית)', 'garlic_lemon', 5, 5) },
      { id: 'pita', title: 'עם פיתה?', optional: true, none: 'בלי פיתה', choices: yes('פיתה', 'pita', 100, 25) },
      {
        id: 'zaatar',
        title: 'גם פיתה זעתר בשמן זית בצד?',
        optional: true,
        none: 'בלי פיתה זעתר',
        choices: yes('פיתה זעתר בצד', 'zaatar_pita', 30, 10),
      },
      { id: 'lemonade', title: 'לימונדה?', optional: true, none: 'בלי לימונדה', choices: yes('לימונדה', 'lemonade', 250, 50) },
    ],
  },
  {
    id: 'aywa',
    title: 'איווה',
    emoji: '🍛',
    name: 'איווה: ',
    steps: [
      {
        id: 'protein',
        title: 'מה העיקרית?',
        optional: false,
        choices: [
          one('chicken', 'חזה עוף', 'chicken_breast_cooked', 250),
          one('schnitzel', 'שניצל', 'schnitzel', 250),
          {
            id: 'mixed',
            label: 'משולב (עוף + שניצל)',
            parts: [
              { key: 'chicken_breast_cooked', grams: 150 },
              { key: 'schnitzel', grams: 150 },
            ],
          },
        ],
      },
      {
        id: 'carb',
        title: 'איזו תוספת?',
        optional: true,
        none: 'בלי תוספת',
        choices: [
          one('noodles', 'נודלס', 'noodles_stirfry', 200),
          one('rice', 'אורז לבן', 'rice_home', 200),
          {
            id: 'couscous_soup',
            label: 'קוסקוס עם מרק',
            parts: [
              { key: 'couscous_home', grams: 200 },
              { key: 'veg_soup', grams: 250 },
            ],
          },
          one('majadra', 'אורז עם עדשים', 'majadra', 200),
        ],
      },
      SALADS,
      { id: 'bread', title: 'עם לחם?', optional: true, none: 'בלי לחם', choices: yes('לחם', 'bread_white', 70, 10) },
    ],
  },
  {
    id: 'shivata',
    title: 'שבעתה',
    emoji: '🍲',
    name: 'שבעתה: ',
    steps: [
      {
        id: 'protein',
        title: 'מה העיקרית? (אפשר כמה)',
        optional: false,
        multi: true,
        choices: [
          one('chicken', 'עוף', 'chicken_roast', 150),
          one('meatballs', 'קציצות', 'meatballs', 150),
          one('meat_pastry', 'מאפה בשר', 'meat_pastry', 150),
          one('beef', 'בשר בקר', 'beef_stew', 150),
        ],
      },
      {
        id: 'carb',
        title: 'פחמימות (אפשר כמה)',
        optional: true,
        multi: true,
        none: 'בלי פחמימה',
        choices: [
          one('rice', 'אורז לבן', 'rice_home', 200),
          one('noodles', 'נודלס', 'noodles_stirfry', 200),
          one('couscous', 'קוסקוס', 'couscous_home', 200),
          one('mashed', 'תפוחי אדמה מעוכים', 'mashed_potato', 200),
        ],
      },
      SALADS,
      { id: 'drink', title: 'לקחת פטל מוגז?', optional: true, none: 'בלי שתייה', choices: yes('פטל מוגז', 'raspberry_soda', 330, 50) },
    ],
  },
  {
    id: 'nagisa',
    title: 'נגיסה',
    emoji: '🥢',
    name: 'נגיסה: ',
    steps: [
      {
        id: 'dish',
        title: 'איזו מנה?',
        optional: false,
        choices: [
          ask('yakisoba', 'יאקיסובה'),
          {
            id: 'toriteriyaki',
            label: 'טוריטריאקי',
            parts: [
              { key: 'chicken_breast_cooked', grams: 180 },
              { key: 'teriyaki_sauce', grams: 40, step: 10 },
              { key: 'sweet_potato_fried', grams: 25, step: 5 },
            ],
          },
          {
            id: 'pankochick',
            label: "פנקוצ'יק",
            parts: [
              { key: 'schnitzel', grams: 200 },
              { key: 'mayonnaise', grams: 20, step: 5 },
            ],
          },
          one('spicy_chicken', "ספייסי צ'יקן", 'nagisa_spicy_chicken', 560, 50),
          one('lemon_chicken', "צ'יקן לימון", 'nagisa_lemon_chicken', 810, 50),
          {
            id: 'combo_b',
            label: 'קומבינציה B (16 יח׳)',
            parts: [
              { key: 'sushi', grams: 300 },
              { key: 'sushi_avocado', grams: 100 },
            ],
          },
        ],
      },
      {
        id: 'yakisoba_protein',
        title: 'עם מה היאקיסובה?',
        optional: false,
        when: { step: 'dish', choice: 'yakisoba' },
        choices: [
          one('tofu', 'טופו', 'tofu', 150),
          one('chicken', 'עוף', 'chicken_breast_cooked', 150),
          one('beef', 'בקר', 'beef_stirfry', 150),
          one('salmon', 'סלמון', 'salmon_cooked', 150),
        ],
      },
      {
        id: 'yakisoba_base',
        title: 'נודלס או אורז?',
        optional: false,
        when: { step: 'dish', choice: 'yakisoba' },
        choices: [
          {
            id: 'noodles',
            label: 'נודלס',
            parts: [
              { key: 'noodles_stirfry', grams: 350 },
              { key: 'teriyaki_sauce', grams: 40, step: 10 },
            ],
          },
          {
            id: 'rice',
            label: 'אורז',
            parts: [
              { key: 'fried_rice', grams: 300 },
              { key: 'teriyaki_sauce', grams: 40, step: 10 },
            ],
          },
        ],
      },
      {
        id: 'teriyaki_base',
        title: 'על אורז לבן או מוקפץ?',
        optional: false,
        when: { step: 'dish', choice: 'toriteriyaki' },
        choices: [one('white_rice', 'אורז לבן', 'rice_white_cooked', 250), one('stirfry', 'מוקפץ', 'noodles_stirfry', 300)],
      },
      {
        id: 'panko_rice',
        title: 'איזה אורז?',
        optional: false,
        when: { step: 'dish', choice: 'pankochick' },
        choices: [one('white_rice', 'אורז לבן', 'rice_white_cooked', 250), one('fried_rice', 'אורז מוקפץ', 'fried_rice', 250)],
      },
    ],
  },
  {
    id: 'snacks',
    title: 'חטיפים',
    emoji: '🍿',
    name: '',
    plainName: true,
    steps: [
      {
        id: 'snack',
        title: 'איזה חטיף?',
        optional: false,
        choices: [ask('popcorn', 'פופקורן'), ask('cheetos', "צ'יטוס"), ask('doritos', 'דוריטוס'), one('bamba', 'במבה', 'bamba', 25, 5), one('bissli', 'ביסלי', 'bissli', 35, 5)],
      },
      {
        id: 'butter',
        title: 'עם חמאה?',
        optional: false,
        when: { step: 'snack', choice: 'popcorn' },
        choices: [one('butter', 'עם חמאה', 'popcorn_butter', 30, 10), one('plain', 'בלי חמאה', 'popcorn', 30, 10)],
      },
      {
        id: 'cheetos',
        title: "איזה צ'יטוס?",
        optional: false,
        when: { step: 'snack', choice: 'cheetos' },
        choices: [
          one('peanut', 'קלאסי (בוטנים)', 'cheetos', 30, 5),
          one('baked', 'אפוי טעמים', 'cheetos_baked', 30, 5),
          one('crunchy', "קראנצ'י גבינה", 'cheetos_crunchy', 30, 5),
        ],
      },
      {
        id: 'doritos',
        title: 'איזה דוריטוס?',
        optional: false,
        when: { step: 'snack', choice: 'doritos' },
        choices: [one('classic', 'טבעי', 'doritos', 35, 5), one('coconut_curry', 'קוקוס קארי', 'doritos_coconut_curry', 35, 5)],
      },
    ],
  },
]

/** The choices picked in each step (ids), or null for "none" (undefined = not answered yet). */
export type QuickPicks = Record<string, string[] | null | undefined>
/** Amounts changed on the summary, by amountKey. */
export type QuickAmounts = Record<string, number>

export const categoryById = (id: string) => QUICK_CATEGORIES.find((c) => c.id === id)

/** A food of the database (undefined if it isn't there — then it isn't offered). */
export const refOf = (key: string): FoodRef | undefined => FOOD_BY_KEY[key]

/** The choices of a step whose foods are all in the database. */
export const choicesOf = (step: QuickStep) => step.choices.filter((c) => c.parts.every((p) => refOf(p.key)))

/** The steps that apply now (a follow-up only after its choice). */
export const activeSteps = (cat: QuickCategory, picks: QuickPicks) =>
  cat.steps.filter((s) => !s.when || (picks[s.when.step] ?? []).includes(s.when.choice))

export const amountKey = (stepId: string, choiceId: string, part: number) => `${stepId}/${choiceId}/${part}`
export const stepOf = (p: QuickPart) => p.step ?? (p.grams >= 100 ? 25 : p.grams >= 30 ? 10 : 5)

/** One line of the meal: a food, its amount and where the amount is kept. */
export interface QuickLine {
  amountKey: string
  key: string
  label: string
  grams: number
  step: number
}

/** The meal's foods, in order: the base, then each step's choices. */
export function quickLines(cat: QuickCategory, picks: QuickPicks, amounts: QuickAmounts = {}): QuickLine[] {
  const out: QuickLine[] = []
  ;(cat.base ?? []).forEach((p, i) => {
    const k = amountKey('base', '', i)
    const ref = refOf(p.key)
    if (ref) out.push({ amountKey: k, key: p.key, label: ref.he, grams: amounts[k] ?? p.grams, step: stepOf(p) })
  })
  for (const step of activeSteps(cat, picks)) {
    for (const id of picks[step.id] ?? []) {
      const c = step.choices.find((x) => x.id === id)
      if (!c) continue
      c.parts.forEach((p, i) => {
        const k = amountKey(step.id, c.id, i)
        const ref = refOf(p.key)
        if (ref) out.push({ amountKey: k, key: p.key, label: c.parts.length > 1 || step.when ? ref.he : c.label, grams: amounts[k] ?? p.grams, step: stepOf(p) })
      })
    }
  }
  return out
}

/** One food as a log item — the same numbers as picking it from the database search. */
export function quickItem(key: string, grams: number): FoodItem | null {
  const ref = FOOD_BY_KEY[key]
  if (!ref) return null
  const per100 = per100FromRef(ref)
  const g = Math.max(0, Math.round(grams * 10) / 10)
  return {
    id: newId(),
    name: ref.he,
    grams: g,
    per100,
    ...scale(per100, g),
    confidence: ref.verification === 'community' ? 0.75 : ref.verification === 'estimate' ? 0.6 : 0.95,
    assumptions: [],
    source: 'db',
    db_key: ref.key,
    state: ref.state,
    emoji: ref.emoji,
    basis: 'stated',
    ...provenanceFromRef(ref),
  }
}

/** The log items (a food in two choices — chicken alone and in "משולב" — stays two lines, each counted once). */
export function quickItems(cat: QuickCategory, picks: QuickPicks, amounts: QuickAmounts = {}): FoodItem[] {
  return quickLines(cat, picks, amounts)
    .filter((l) => l.grams > 0)
    .map((l) => quickItem(l.key, l.grams))
    .filter((i): i is FoodItem => i !== null)
}

/** Dietary fibre of the items, g (null when one of them doesn't report it). */
export function fiberOf(items: FoodItem[]): number | null {
  let g = 0
  for (const i of items) {
    if (typeof i.per100.fiber_g !== 'number') return null
    g += (i.per100.fiber_g * i.grams) / 100
  }
  return Math.round(g * 10) / 10
}

const joinHe = (names: string[]) => (names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} ו${names[names.length - 1]}`)

/** "יוגורט חלבון GO פאי תפוחים עם שיבולת שועל ושוקולד מריר", "פרישמן: סלט חזה עוף עם שמן זית (כף) ופיתה", "פופקורן עם חמאה" */
export function quickTitle(cat: QuickCategory, picks: QuickPicks): string {
  const names: string[] = []
  for (const step of activeSteps(cat, picks))
    for (const id of picks[step.id] ?? []) {
      const c = step.choices.find((x) => x.id === id)
      if (c) names.push(c.label)
    }
  if (cat.plainName) return names.length ? `${cat.name}${names.join(' ')}` : cat.title
  const head = cat.base ? cat.name : names.length ? `${cat.name}${names.shift()}` : cat.title
  return names.length ? `${head} עם ${joinHe(names)}` : head
}

export interface QuickMeal {
  title: string
  emoji: string
  items: FoodItem[]
  totals: Totals
  confidence: number
  provider: string
}

/** The meal to log — ready once the required steps are answered (null before). */
export function quickMeal(cat: QuickCategory, picks: QuickPicks, amounts: QuickAmounts = {}): QuickMeal | null {
  if (activeSteps(cat, picks).some((s) => !s.optional && !picks[s.id]?.length)) return null
  const items = quickItems(cat, picks, amounts)
  if (!items.length) return null
  return {
    title: quickTitle(cat, picks),
    emoji: cat.emoji,
    items,
    totals: totalsOf(items),
    confidence: Math.min(...items.map((i) => i.confidence)),
    provider: 'quick',
  }
}
