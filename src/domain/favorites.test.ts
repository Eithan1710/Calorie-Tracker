import { describe, expect, it } from 'vitest'
import { entryFromFavorite, favoriteFromEntry, favoriteOnDay, favoritesOf, findFavorite, isValidFavorite, MAX_FAVORITES, toggleFavorite, weekdayOf, withDays, type Favorite } from './favorites'
import type { FoodEntry } from '../data/types'

const coffee = {
  title: 'קפה עם סוכר ',
  emoji: '☕',
  items: [
    { id: 'i1', name: 'קפה הפוך', grams: 55, calories: 29, protein_g: 1.5, fat_g: 1.6, carbs_g: 2.4 },
    { id: 'i2', name: 'סוכר', grams: 5, calories: 19, protein_g: 0, fat_g: 0, carbs_g: 5 },
  ],
  totals: { calories: 48, protein_g: 1.5, fat_g: 1.6, carbs_g: 7.4 },
  confidence: 0.9,
  provider: 'gemini',
} as unknown as FoodEntry

describe('favourite meals', () => {
  it('a favourite is the meal without its per-entry ids; logging it makes a fresh entry', () => {
    const fav = favoriteFromEntry(coffee, 'f1')
    expect(fav.title).toBe('קפה עם סוכר')
    expect(fav.items.every((i) => !('id' in i))).toBe(true)
    let n = 0
    const e = entryFromFavorite(fav, { id: 'e1', itemId: () => `x${++n}`, date: '2026-11-10', meal: 'snack', now: '2026-11-10T11:00:00.000Z' })
    expect(e).toMatchObject({ id: 'e1', date: '2026-11-10', meal: 'snack', title: 'קפה עם סוכר', status: 'ok', dirty: true, deleted: false })
    expect(e.totals.calories).toBe(48)
    expect(e.items.map((i) => i.id)).toEqual(['x1', 'x2'])
    expect(e.items[1].grams).toBe(5)
  })

  it('toggle adds newest first and removes by title', () => {
    const a = favoriteFromEntry(coffee, 'f1')
    const b = { ...a, id: 'f2', title: 'תה' }
    let list = toggleFavorite(undefined, a)
    list = toggleFavorite(list, b)
    expect(list.map((f) => f.title)).toEqual(['תה', 'קפה עם סוכר'])
    expect(findFavorite(list, ' קפה עם סוכר')?.id).toBe('f1')
    list = toggleFavorite(list, { ...a, id: 'other' })
    expect(list.map((f) => f.title)).toEqual(['תה'])
  })

  it('keeps at most the limit and drops invalid stored entries', () => {
    const a = favoriteFromEntry(coffee, 'f')
    let list: Favorite[] = []
    for (let i = 0; i < MAX_FAVORITES + 3; i++) list = toggleFavorite(list, { ...a, id: `f${i}`, title: `מנה ${i}` })
    expect(list).toHaveLength(MAX_FAVORITES)
    expect(list[0].title).toBe(`מנה ${MAX_FAVORITES + 2}`)
    expect(favoritesOf([a, { id: 'x' }, null, { ...a, items: [] }, 'no'])).toEqual([a])
    expect(favoritesOf(null)).toEqual([])
    expect(favoritesOf({ a: 1 })).toEqual([])
  })
})

describe('favourites on chosen weekdays', () => {
  const base = { id: 'f', title: 'ארוחת שניצל בבגט', emoji: '🥖', items: [{ name: 'x', grams: 1, calories: 1, protein_g: 0, fat_g: 0, carbs_g: 0 }], totals: { calories: 1, protein_g: 0, fat_g: 0, carbs_g: 0 }, confidence: 0.9, provider: 'a' } as unknown as Favorite
  it('a Friday-only favourite shows on Fridays only; no days = every day', () => {
    const fri = { ...base, days: [5] }
    expect(weekdayOf('2026-11-20')).toBe(5) // Friday
    expect(favoriteOnDay(fri, '2026-11-20')).toBe(true)
    expect(favoriteOnDay(fri, '2026-11-21')).toBe(false)
    expect(favoriteOnDay(base, '2026-11-21')).toBe(true)
    expect(isValidFavorite(fri)).toBe(true)
    expect(isValidFavorite({ ...base, days: [7] })).toBe(false)
  })
  it('a winter-only favourite (קרמבו) shows in its months only', () => {
    const krembo = { ...base, months: [11, 12, 1, 2, 3] }
    expect(favoriteOnDay(krembo, '2026-12-18')).toBe(true)
    expect(favoriteOnDay(krembo, '2027-03-31')).toBe(true)
    expect(favoriteOnDay(krembo, '2027-04-01')).toBe(false)
    expect(favoriteOnDay(krembo, '2027-07-15')).toBe(false)
    expect(favoriteOnDay({ ...krembo, days: [5] }, '2026-12-18')).toBe(true) // a Friday in December
    expect(favoriteOnDay({ ...krembo, days: [5] }, '2026-12-17')).toBe(false)
    expect(isValidFavorite(krembo)).toBe(true)
    expect(isValidFavorite({ ...base, months: [13] })).toBe(false)
    expect(isValidFavorite({ ...base, months: [0] })).toBe(false)
  })
  it('setting days: sorted and unique; all seven or none clears the limit', () => {
    expect(withDays([base], 'f', [5, 4, 5])[0].days).toEqual([4, 5])
    expect(withDays([base], 'f', [0, 1, 2, 3, 4, 5, 6])[0].days).toBeUndefined()
    expect(withDays([{ ...base, days: [5] }], 'f', [])[0].days).toBeUndefined()
  })
})
