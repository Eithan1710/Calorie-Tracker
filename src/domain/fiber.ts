import type { FoodEntry } from '../data/types'
import type { FoodItem } from '../../supabase/functions/_shared/schema.ts'
import { FOOD_BY_KEY, FOODS } from '../../supabase/functions/_shared/foodDb.ts'
import { normFood } from '../../supabase/functions/_shared/foodMatch.ts'

/** Daily fibre goal shown on the Today screen (≈14 g per 1,000 kcal for an active adult). */
export const FIBER_TARGET_G = 30

let nameIndex: Map<string, number> | null = null

/** Curated foods by normalised Hebrew name / alias → fibre per 100 g (only when the source reports it). */
function curatedFiberByName(): Map<string, number> {
  if (nameIndex) return nameIndex
  const m = new Map<string, number>()
  for (const f of FOODS) {
    if (f.fib === undefined) continue
    for (const n of [f.he, ...f.aliases]) {
      const k = normFood(n)
      if (k && !m.has(k)) m.set(k, f.fib)
    }
  }
  nameIndex = m
  return m
}

/**
 * Fibre per 100 g of an item, or null when it isn't known.
 * Order: the item's own numbers → its curated record → a curated food with the exact same name →
 * foods with almost no available carbohydrate (meat, fish, eggs, cheese, oil), which carry no fibre.
 */
export function fiberPer100(item: FoodItem): number | null {
  const own = item.per100?.fiber_g
  if (typeof own === 'number' && Number.isFinite(own) && own >= 0) return own
  const key = item.db_key ?? (item.ref?.startsWith('cur:') ? item.ref.slice(4) : undefined)
  const ref = key ? FOOD_BY_KEY[key] : undefined
  if (ref?.fib !== undefined) return ref.fib
  const byName = curatedFiberByName().get(normFood(item.name))
  if (byName !== undefined) return byName
  if (item.per100 && item.per100.carbs_g < 1) return 0
  return null
}

/** Grams of fibre in an item, or null when it isn't known. Near-zero-calorie items count as 0. */
export function itemFiber(item: FoodItem): number | null {
  const p = fiberPer100(item)
  if (p !== null) return (Math.max(0, item.grams) * p) / 100
  return item.calories <= 15 ? 0 : null
}

export interface FiberTotal {
  /** grams from the items whose fibre is known */
  grams: number
  /** every eaten item has a fibre value (otherwise `grams` is a lower bound) */
  complete: boolean
  unknownItems: number
}

export function fiberOf(entries: FoodEntry[]): FiberTotal {
  let grams = 0
  let unknownItems = 0
  for (const e of entries) {
    if (e.status !== 'ok') continue
    for (const it of e.items ?? []) {
      const g = itemFiber(it)
      if (g === null) unknownItems++
      else grams += g
    }
  }
  return { grams: Math.round(grams * 10) / 10, complete: unknownItems === 0, unknownItems }
}
