/**
 * Nutrition values the user wrote themselves ("טוקיו נודלס 750 קלוריות 45 חלבון 85 פחמימות 25 שומן",
 * "משקה GO 230 קלוריות 25 גרם חלבון", "קלוריות: 750 • חלבון: 45 גרם").
 *
 * They come from the menu / label the user is looking at, so they beat any database record or AI
 * estimate. Parsed deterministically (the model is not trusted to carry them through) and applied
 * after the analysis: the meal becomes one item with exactly these values.
 */
import type { Analysis, FoodItem, Per100 } from './schema.ts'
import { newId, overallConfidence, totalsOf } from './nutrition.ts'

export interface StatedNutrition {
  kcal: number
  protein_g?: number
  fat_g?: number
  carbs_g?: number
  /** dietary fibre, g ("סיבים 5 גרם") — not part of the calories */
  fiber_g?: number
  /** the values are per 100 g / ml ("60 קלוריות ל-100 גרם"), not for the whole portion */
  per100: boolean
}

const HE = '\\u05D0-\\u05EA'
const NUM = '(\\d+(?:\\.\\d+)?)'
const UNIT = `(?:גרם|גר['׳]?|ג['׳]|g|gr|grams?)?\\.?`
const KEYWORDS = {
  kcal: `(?:קלוריות|קלוריה|קלורי|קק["״']?ל|kcal|calories|cals?)`,
  protein_g: `(?:חלבון|protein)`,
  carbs_g: `(?:פחמימות|פחמימה|פחמ['׳]?|carbs?|carbohydrates?)`,
  fat_g: `(?:שומנים|שומן|fat)`,
  fiber_g: `(?:סיבים(?:\\s+תזונתיים)?|fib(?:er|re)s?)`,
} as const
type Key = keyof typeof KEYWORDS

/** "כ-60", "~60", "בערך 60" */
const APPROX = `(?:כ\\s*-?\\s*|~\\s*|≈\\s*|בערך\\s+|about\\s+)?`
/** the same, required: "קלוריות כ-386" — a number after the keyword with no ":" */
const APPROX_REQ = `(?:כ[ \\t]*-[ \\t]*|כ(?=\\d)|~[ \\t]*|≈[ \\t]*|בערך[ \\t]+|about[ \\t]+)`
const ANY_KEYWORD = `(?:${Object.values(KEYWORDS).join('|')})`
/** start of a line, past any bullet */
const LINE_START = `^[ \\t•*·\\-–]*`
const UNIT_AFTER = `(?:[ \\t]*(?:גרם|גר['׳]?|ג['׳]|g|gr|grams?|kcal)(?![${HE}a-z]))?`
/**
 * "750 קלוריות", "45 גרם חלבון", "25g fat" — and "קלוריות: 750", "חלבון: כ-45 גרם" (separator required).
 * A number that belongs to "<nutrient>: N" is never read as the next nutrient's "N <nutrient>"
 * ("חלבון: 60 גרם פחמימות: 160" — the 60 is protein), and "N <nutrient>" never spans a line break:
 * in "קלוריות כ-386↵חלבון כ-35 גרם" the 386 is calories, not protein (30.11.2026).
 */
const patterns = (k: Key) => [
  new RegExp(
    `(?<!${ANY_KEYWORD}\\s*[:=\\-–]\\s*${APPROX})(?<!${ANY_KEYWORD}[ \\t]+${APPROX_REQ})(?<!${LINE_START}${ANY_KEYWORD}[ \\t]+)(?<![\\d.])${NUM}[ \\t]*${UNIT}[ \\t]*(?:של\\s+)?${KEYWORDS[k]}(?![${HE}a-z])`,
    'gim',
  ),
  new RegExp(`(?<![${HE}a-z])${KEYWORDS[k]}\\s*[:=\\-–]\\s*${APPROX}${NUM}${UNIT_AFTER}`, 'gi'),
  // "קלוריות כ-386", "חלבון ~35 גרם"
  new RegExp(`(?<![${HE}a-z])${KEYWORDS[k]}[ \\t]+${APPROX_REQ}${NUM}${UNIT_AFTER}`, 'gi'),
  // one nutrient per line: "חלבון 35 גרם"
  new RegExp(`${LINE_START}${KEYWORDS[k]}[ \\t]+${NUM}${UNIT_AFTER}`, 'gim'),
]

function normalize(text: string): string {
  return text
    .replace(/(\d),(\d{3})(?!\d)/g, '$1$2') // 1,200 → 1200
    .replace(/(\d),(\d)/g, '$1.$2') // 4,5 → 4.5
}

function valuesOf(text: string, k: Key): number[] {
  const out: number[] = []
  for (const re of patterns(k)) for (const m of text.matchAll(re)) out.push(Number(m[1]))
  return [...new Set(out)]
}

/** Text with the nutrient phrases removed: what is left describes the food. */
function foodPart(text: string): string {
  let t = text
  for (const k of Object.keys(KEYWORDS) as Key[]) for (const re of patterns(k)) t = t.replace(re, ' ')
  return t
}

export function parseStatedNutrition(raw: string | undefined | null): StatedNutrition | null {
  if (!raw || !/\d/.test(raw)) return null
  const text = normalize(raw)
  const got: Partial<Record<Key, number>> = {}
  for (const k of Object.keys(KEYWORDS) as Key[]) {
    const v = valuesOf(text, k)
    if (v.length > 1) return null // two different calorie numbers: several foods, not one stated value
    if (v.length === 1) got[k] = v[0]
  }
  let kcal = got.kcal
  if (kcal === undefined && got.protein_g !== undefined && got.fat_g !== undefined && got.carbs_g !== undefined) {
    kcal = Math.round(got.protein_g * 4 + got.carbs_g * 4 + got.fat_g * 9)
  }
  if (kcal === undefined || !(kcal > 0) || kcal > 6000) return null
  const per100 = /(?<![א-ת])(?:ל|ב|per\s)\s*-?\s*100\s*(?:גרם|גר|ג['׳]?|g|gr|מ["״]?ל|ml)?(?![\d])/i.test(text)
  const s: StatedNutrition = { kcal, per100 }
  for (const k of ['protein_g', 'fat_g', 'carbs_g'] as const) {
    const v = got[k]
    if (v !== undefined) {
      if (!(v >= 0) || v * (k === 'fat_g' ? 9 : 4) > kcal * 1.5 + 20) return null // a misread number
      s[k] = v
    }
  }
  // fibre (~2 kcal/g) — a number that can't fit in the calories is a misread, not a reason to drop the rest
  const fib = got.fiber_g
  if (fib !== undefined && fib >= 0 && fib * 2 <= kcal + 20) s.fiber_g = fib
  return s
}

/** Do the stated values describe the whole meal (one food), not just one of several foods? */
export function describesWholeMeal(raw: string): boolean {
  const rest = foodPart(normalize(raw)).replace(/[•\t\n\r*·]+/g, ' ')
  // separators left between the removed nutrient phrases ("520 kcal, 30g protein") don't count
  const foods = rest.split(/[,+،;]/).filter((x) => /[א-תa-z]/i.test(x))
  return foods.length <= 1 && !/\sוגם\s|\sו[א-ת]{2,}/.test(rest)
}

const r1 = (n: number) => Math.round(n * 10) / 10

/**
 * The analysis with the user's own values: one item whose calories and macros are exactly the
 * stated ones. A macro that wasn't stated keeps the analysed value, scaled so the energy adds up.
 */
export function applyStatedNutrition(a: Analysis, s: StatedNutrition, opts: { wholeMeal: boolean }): Analysis {
  if (a.items.length !== 1 && (!opts.wholeMeal || s.per100)) return a
  const base = a.items
  const grams = Math.max(1, Math.round(base.reduce((g, i) => g + i.grams, 0))) || 100
  const k = s.per100 ? grams / 100 : 1
  const kcal = s.kcal * k
  const was = { protein_g: 0, fat_g: 0, carbs_g: 0 }
  for (const i of base) {
    was.protein_g += i.protein_g
    was.fat_g += i.fat_g
    was.carbs_g += i.carbs_g
  }
  const energy = { protein_g: 4, fat_g: 9, carbs_g: 4 } as const
  const macros = (['protein_g', 'fat_g', 'carbs_g'] as const)
  let statedEnergy = 0
  let restEnergy = 0
  for (const m of macros) {
    if (s[m] !== undefined) statedEnergy += (s[m] ?? 0) * k * energy[m]
    else restEnergy += was[m] * energy[m]
  }
  const f = restEnergy > 0 ? Math.max(0, kcal - statedEnergy) / restEnergy : 0
  const value = (m: (typeof macros)[number]) => (s[m] !== undefined ? (s[m] ?? 0) * k : was[m] * f)

  const first = base[0]
  const name = a.items.length === 1 ? first.name : a.title
  const totals = { calories: Math.round(kcal), protein_g: r1(value('protein_g')), fat_g: r1(value('fat_g')), carbs_g: r1(value('carbs_g')) }
  // fibre: the stated grams, else the analysed items' fibre when every one of them has it
  const baseFiber = base.every((i) => typeof i.per100.fiber_g === 'number')
    ? base.reduce((g, i) => g + ((i.per100.fiber_g ?? 0) * i.grams) / 100, 0)
    : null
  const fiberGrams = s.fiber_g !== undefined ? s.fiber_g * k : baseFiber
  const per100: Per100 = {
    kcal: r1((totals.calories * 100) / grams),
    protein_g: r1((totals.protein_g * 100) / grams),
    fat_g: r1((totals.fat_g * 100) / grams),
    carbs_g: r1((totals.carbs_g * 100) / grams),
    ...(fiberGrams !== null ? { fiber_g: r1((fiberGrams * 100) / grams) } : {}),
  }
  const item: FoodItem = {
    id: newId(),
    name,
    grams,
    per100,
    ...totals,
    confidence: 0.95,
    assumptions: ['לפי הערכים שכתבת', ...(first.basis === 'estimated' && !s.per100 ? ['המשקל משוער — לא משנה את הקלוריות'] : [])],
    source: 'manual',
    db_key: null,
    state: first.state,
    emoji: first.emoji,
    basis: 'stated',
    origin: 'manual',
    verification: 'label',
    ref_name: 'לפי הערכים שכתבת',
    ...(first.brand ? { brand: first.brand } : {}),
  }
  const items = [item]
  return { ...a, items, totals: totalsOf(items), overall_confidence: overallConfidence(items), clarification: null }
}

/**
 * Parse the request's text and apply when it states values. In a correction, values in the correction
 * win (for a single food); otherwise the original description's values are kept through the re-analysis.
 */
export function withStatedNutrition(a: Analysis, req: { mode?: string; text?: string | null; correction?: string | null }): Analysis {
  if (req.mode === 'correct') {
    const c = parseStatedNutrition(req.correction)
    if (c) return applyStatedNutrition(a, c, { wholeMeal: false })
  }
  const s = parseStatedNutrition(req.text)
  if (!s || !req.text) return a
  return applyStatedNutrition(a, s, { wholeMeal: describesWholeMeal(req.text) })
}

/** The food's name from the text: what's left once the values, bullets and filler words are removed. */
export function statedFoodName(raw: string): string {
  const name = foodPart(normalize(raw))
    .replace(/[•\t\n\r*·:;,()\-–]+/g, ' ')
    .replace(/(?<![א-ת])(?:בסך\s+הכול|בסך\s+הכל|סה["״]?כ|סך\s+הכול|בערך|כ(?=\s|$)|total|about)(?![א-ת])/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return name.length >= 2 ? name.slice(0, 60) : 'ארוחה'
}

/**
 * An analysis made from the stated values alone — no AI needed: the text already has the calories
 * and all three macros ("ציקן לימון 1,300 קלוריות, חלבון 60, פחמימות 160, שומן 40"), or the AI is
 * unavailable. The portion weight is unknown and estimated from a typical meal density (~160 kcal
 * per 100 g); it doesn't change the calories.
 */
export function analysisFromStated(text: string, s: StatedNutrition): Analysis | null {
  if (s.per100 || !describesWholeMeal(text)) return null
  const name = statedFoodName(text)
  const grams = Math.max(50, Math.round(s.kcal / 1.6 / 10) * 10)
  const kcal100 = (s.kcal * 100) / grams
  // unstated macros: a typical mixed meal's energy split (20% protein, 50% carbs, 30% fat)
  const placeholder: FoodItem = {
    id: newId(),
    name,
    grams,
    per100: { kcal: kcal100, protein_g: (kcal100 * 0.2) / 4, fat_g: (kcal100 * 0.3) / 9, carbs_g: (kcal100 * 0.5) / 4 },
    calories: s.kcal,
    protein_g: (s.kcal * 0.2) / 4,
    fat_g: (s.kcal * 0.3) / 9,
    carbs_g: (s.kcal * 0.5) / 4,
    confidence: 0.95,
    assumptions: [],
    source: 'manual',
    basis: 'estimated',
    emoji: '🍽️',
  }
  const base: Analysis = {
    title: name,
    emoji: '🍽️',
    items: [placeholder],
    totals: totalsOf([placeholder]),
    overall_confidence: 0.95,
    clarification: null,
    provider: 'stated',
  }
  return applyStatedNutrition(base, s, { wholeMeal: true })
}

/** All of calories, protein, carbs and fat are written: nothing for an AI to add. */
export const statedIsComplete = (s: StatedNutrition | null): s is StatedNutrition =>
  !!s && !s.per100 && s.protein_g !== undefined && s.carbs_g !== undefined && s.fat_g !== undefined
