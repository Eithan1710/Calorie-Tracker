/**
 * "הכנסה מהירה" — a common meal put together in a few taps: a category (protein yogurt, …) is a
 * short list of steps, each a choice of foods from the food database (or "none").
 *
 * Every choice is a curated food (FOOD_BY_KEY): its numbers come from the database, the items are
 * built exactly as the rest of the app builds them (per100FromRef + scale), and the meal is logged
 * through the same path as a favourite. A new category is one more entry in QUICK_CATEGORIES.
 */
import { FOOD_BY_KEY, type FoodRef } from '../../supabase/functions/_shared/foodDb.ts'
import { newId, per100FromRef, provenanceFromRef, scale, totalsOf } from '../../supabase/functions/_shared/nutrition.ts'
import type { FoodItem, Totals } from '../../supabase/functions/_shared/schema.ts'

export interface QuickChoice {
  /** curated food key */
  key: string
  /** short name on the button ("פאי תפוחים") */
  label: string
  /** default amount, g — how much of it the owner usually takes */
  grams: number
  /** one tap of − / + (a teaspoon, a square of chocolate, …) */
  step: number
}

export interface QuickStep {
  id: string
  title: string
  /** false = a choice must be made (the base of the meal) */
  optional: boolean
  /** the "none" button's text (optional steps) */
  none?: string
  choices: QuickChoice[]
  /** how the choice joins the meal's name ("עם", "ו") — the first step is the name itself */
  joiner?: string
}

export interface QuickCategory {
  id: string
  title: string
  emoji: string
  steps: QuickStep[]
}

/** The protein yogurts in the food database, and what goes on them. */
export const QUICK_CATEGORIES: QuickCategory[] = [
  {
    id: 'protein_yogurt',
    title: 'יוגורט חלבון',
    emoji: '🥣',
    steps: [
      {
        id: 'yogurt',
        title: 'איזה יוגורט?',
        optional: false,
        choices: [
          { key: 'yoplait_go_apple_pie', label: 'GO פאי תפוחים', grams: 200, step: 50 },
          { key: 'yoplait_go_cherry', label: 'GO דובדבן', grams: 200, step: 50 },
          { key: 'yoplait_go', label: 'GO טבעי', grams: 200, step: 50 },
          { key: 'protein_yogurt', label: 'דנונה PRO', grams: 200, step: 50 },
        ],
      },
      {
        id: 'carb',
        title: 'תוספת פחמימה',
        optional: true,
        none: 'בלי תוספת',
        choices: [
          { key: 'oats', label: 'שיבולת שועל', grams: 30, step: 10 },
          { key: 'protein_granola', label: 'גרנולה חלבון', grams: 30, step: 10 },
        ],
      },
      {
        id: 'sweetener',
        title: 'ממתיק',
        optional: true,
        none: 'בלי ממתיק',
        choices: [
          { key: 'honey', label: 'דבש', grams: 7, step: 7 },
          { key: 'silan', label: 'סילאן', grams: 9, step: 9 },
          { key: 'maple_syrup', label: 'סירופ מייפל', grams: 15, step: 5 },
          { key: 'sugar', label: 'סוכר', grams: 5, step: 5 },
        ],
      },
      {
        id: 'chocolate',
        title: 'שוקולד',
        optional: true,
        none: 'בלי שוקולד',
        choices: [
          { key: 'dark_chocolate', label: 'שוקולד מריר', grams: 10, step: 5 },
          { key: 'milk_chocolate', label: 'שוקולד חלב', grams: 10, step: 5 },
        ],
      },
    ],
  },
]

/** What was picked in each step: a food and its grams, or null for "none" (undefined = not yet). */
export type QuickPicks = Record<string, { key: string; grams: number } | null | undefined>

export const categoryById = (id: string) => QUICK_CATEGORIES.find((c) => c.id === id)

/** A choice's food (undefined if the database doesn't have it — then it isn't offered). */
export const refOf = (c: QuickChoice): FoodRef | undefined => FOOD_BY_KEY[c.key]

/** The choices of a step that exist in the database. */
export const choicesOf = (step: QuickStep) => step.choices.filter((c) => refOf(c))

/** One picked food as a log item — the same numbers as picking it from the database search. */
export function quickItem(key: string, grams: number): FoodItem | null {
  const ref = FOOD_BY_KEY[key]
  if (!ref) return null
  const per100 = per100FromRef(ref)
  const g = Math.max(0, Math.round(grams))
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

/** The picked foods, in step order (each one once — a step holds one food). */
export function quickItems(cat: QuickCategory, picks: QuickPicks): FoodItem[] {
  const out: FoodItem[] = []
  for (const step of cat.steps) {
    const p = picks[step.id]
    if (!p || p.grams <= 0) continue
    const item = quickItem(p.key, p.grams)
    if (item) out.push(item)
  }
  return out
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

/** "יוגורט GO פאי תפוחים עם שיבולת שועל, דבש ושוקולד מריר" */
export function quickTitle(cat: QuickCategory, picks: QuickPicks): string {
  const names: string[] = []
  for (const step of cat.steps) {
    const p = picks[step.id]
    if (!p) continue
    const c = step.choices.find((x) => x.key === p.key)
    if (c) names.push(c.label)
  }
  if (!names.length) return cat.title
  const [base, ...rest] = names
  const head = `${cat.title} ${base}`
  if (!rest.length) return head
  const tail = rest.length === 1 ? rest[0] : `${rest.slice(0, -1).join(', ')} ו${rest[rest.length - 1]}`
  return `${head} עם ${tail}`
}

export interface QuickMeal {
  title: string
  emoji: string
  items: FoodItem[]
  totals: Totals
  confidence: number
  provider: string
}

/** The meal to log — ready once the required steps are chosen (null before). */
export function quickMeal(cat: QuickCategory, picks: QuickPicks): QuickMeal | null {
  if (cat.steps.some((s) => !s.optional && !picks[s.id])) return null
  const items = quickItems(cat, picks)
  if (!items.length) return null
  return {
    title: quickTitle(cat, picks),
    emoji: FOOD_BY_KEY[picks[cat.steps[0].id]?.key ?? '']?.emoji ?? cat.emoji,
    items,
    totals: totalsOf(items),
    confidence: Math.min(...items.map((i) => i.confidence)),
    provider: 'quick',
  }
}
