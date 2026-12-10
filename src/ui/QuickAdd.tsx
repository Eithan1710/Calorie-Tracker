import { useEffect, useState } from 'react'
import { Check, ChevronRight, Minus, Plus, Zap } from 'lucide-react'
import { FOOD_BY_KEY } from '../../supabase/functions/_shared/foodDb.ts'
import { per100FromRef, scale, totalsOf } from '../../supabase/functions/_shared/nutrition.ts'
import { choicesOf, fiberOf, quickItems, quickMeal, QUICK_CATEGORIES, type QuickCategory, type QuickMeal, type QuickPicks } from '../domain/quickAdd'
import { fmt, haptic, KCAL } from './format'

/** The categories, as big cards (the add sheet's first screen). */
export function QuickAddCards({ onOpen, chips = false, className = '' }: { onOpen: (cat: QuickCategory) => void; chips?: boolean; className?: string }) {
  return (
    <section aria-label="הכנסה מהירה" data-testid="quick-add" className={className}>
      <p className="mb-2 flex items-center gap-1 text-sm font-medium text-ink-3">
        <Zap className="size-3.5 fill-current text-warn" aria-hidden /> הכנסה מהירה · בוחרים רכיבים
      </p>
      <div className={chips ? 'flex flex-wrap gap-2' : 'grid grid-cols-2 gap-2'}>
        {QUICK_CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => {
              haptic()
              onOpen(c)
            }}
            className={
              chips
                ? 'pressable flex min-h-11 items-center gap-1.5 rounded-full bg-surface-2 px-3.5 text-[15px] font-medium'
                : 'pressable flex min-h-16 items-center gap-2.5 rounded-2xl bg-surface-2 px-4 text-start text-[16px] font-semibold'
            }
          >
            <span className={chips ? '' : 'text-2xl'} aria-hidden>
              {c.emoji}
            </span>
            {c.title}
          </button>
        ))}
      </div>
    </section>
  )
}

const DONE = 'done'

/**
 * One category, step by step: a tap picks and moves on; the chips on top show every choice so far
 * and go back to that step; the totals follow every tap; the last screen fine-tunes the amounts.
 * The meal itself is handed up (`onMeal`) — the sheet's button adds it through the usual path.
 */
export function QuickAddFlow({ category, onMeal }: { category: QuickCategory; onMeal: (meal: QuickMeal | null) => void }) {
  const [picks, setPicks] = useState<QuickPicks>({})
  const [at, setAt] = useState<string>(category.steps[0].id)
  const meal = quickMeal(category, picks)
  useEffect(() => {
    onMeal(meal)
  }, [picks]) // eslint-disable-line react-hooks/exhaustive-deps

  const index = category.steps.findIndex((s) => s.id === at)
  const step = index >= 0 ? category.steps[index] : null
  const next = (from: number) => {
    // the next step not chosen yet, else the summary
    const rest = category.steps.slice(from + 1).find((s) => picks[s.id] === undefined)
    setAt(rest?.id ?? DONE)
  }
  const choose = (value: { key: string; grams: number } | null) => {
    if (!step) return
    // keep the amount when the same food is chosen again
    const was = picks[step.id]
    const v = value && was && was.key === value.key ? was : value
    setPicks((p) => ({ ...p, [step.id]: v }))
    haptic()
    next(index)
  }

  const items = quickItems(category, picks)
  const fiber = fiberOf(items)
  const totals = totalsOf(items)

  return (
    <div className="flex flex-col gap-4" data-testid="quick-flow" data-category={category.id}>
      {/* every step and what was chosen in it — tap to change */}
      <ol className="flex flex-wrap gap-1.5" aria-label="השלבים">
        {category.steps.map((s, i) => {
          const p = picks[s.id]
          const label = p === undefined ? '—' : p === null ? 'בלי' : (s.choices.find((c) => c.key === p.key)?.label ?? '')
          const current = s.id === at
          return (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => setAt(s.id)}
                aria-current={current ? 'step' : undefined}
                className={`pressable flex min-h-10 items-center gap-1 rounded-full px-3 text-sm ${current ? 'bg-ink text-inverse' : 'bg-surface-2 text-ink-2'}`}
              >
                <span className="num opacity-70">{i + 1}</span>
                <span className={p === undefined ? 'opacity-60' : 'font-medium'}>{label}</span>
              </button>
            </li>
          )
        })}
        <li>
          <button
            type="button"
            onClick={() => setAt(DONE)}
            disabled={!meal}
            aria-current={at === DONE ? 'step' : undefined}
            className={`pressable flex min-h-10 items-center gap-1 rounded-full px-3 text-sm disabled:opacity-40 ${at === DONE ? 'bg-ink text-inverse' : 'bg-surface-2 text-ink-2'}`}
          >
            <Check className="size-4" aria-hidden /> סיכום
          </button>
        </li>
      </ol>

      {/* live totals */}
      <div className="rounded-2xl bg-surface-2 p-3" data-testid="quick-totals" aria-live="polite">
        <p className="flex items-baseline gap-1.5">
          <span className="num text-2xl font-bold" data-testid="quick-kcal">
            {fmt(totals.calories)}
          </span>
          <span className="text-ink-3">{KCAL}</span>
        </p>
        <p className="num mt-0.5 text-sm text-ink-2">
          חלבון {fmt1(totals.protein_g)} · פחמימות {fmt1(totals.carbs_g)} · שומן {fmt1(totals.fat_g)}
          {fiber !== null && items.length > 0 ? ` · סיבים ${fmt1(fiber)}` : ''} ג׳
        </p>
      </div>

      {step ? (
        <section aria-label={step.title}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-lg font-semibold">{step.title}</h3>
            {index > 0 && (
              <button type="button" onClick={() => setAt(category.steps[index - 1].id)} className="pressable flex min-h-10 items-center gap-0.5 rounded-full px-2 text-sm text-ink-2">
                <ChevronRight className="size-4" aria-hidden /> הקודם
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {choicesOf(step).map((c) => {
              const ref = FOOD_BY_KEY[c.key]
              const chosen = picks[step.id]?.key === c.key
              const kcal = scale(per100FromRef(ref), picks[step.id]?.key === c.key ? (picks[step.id]?.grams ?? c.grams) : c.grams).calories
              return (
                <button
                  key={c.key}
                  type="button"
                  aria-pressed={chosen}
                  onClick={() => choose({ key: c.key, grams: c.grams })}
                  className={`pressable flex min-h-16 flex-col items-start justify-center gap-0.5 rounded-2xl px-3.5 py-2 text-start ${chosen ? 'bg-ink text-inverse' : 'bg-surface-2'}`}
                >
                  <span className="flex items-center gap-1.5 text-[16px] font-semibold">
                    <span aria-hidden>{ref.emoji}</span>
                    {c.label}
                  </span>
                  <span className={`num text-sm ${chosen ? 'opacity-80' : 'text-ink-3'}`}>
                    {c.grams} ג׳ · {fmt(kcal)} {KCAL}
                  </span>
                </button>
              )
            })}
            {step.optional && (
              <button
                type="button"
                aria-pressed={picks[step.id] === null}
                onClick={() => choose(null)}
                className={`pressable flex min-h-16 items-center justify-center rounded-2xl px-3.5 text-[16px] font-medium ${picks[step.id] === null ? 'bg-ink text-inverse' : 'border-2 border-dashed border-line text-ink-2'}`}
              >
                {step.none ?? 'בלי'}
              </button>
            )}
          </div>
        </section>
      ) : (
        <section aria-label="סיכום">
          <h3 className="mb-2 text-lg font-semibold">{meal?.title}</h3>
          <ul className="flex flex-col gap-2">
            {category.steps.map((s) => {
              const p = picks[s.id]
              if (!p) return null
              const c = s.choices.find((x) => x.key === p.key)
              const item = items.find((i) => i.db_key === p.key)
              if (!c || !item) return null
              const setGrams = (g: number) => setPicks((all) => ({ ...all, [s.id]: { key: p.key, grams: Math.max(0, Math.min(1000, g)) } }))
              return (
                <li key={s.id} className="flex items-center gap-2 rounded-2xl bg-surface-2 p-2 ps-3" data-testid="quick-item">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{c.label}</span>
                    <span className="num text-sm text-ink-3">
                      {fmt(item.calories)} {KCAL} · {fmt1(item.protein_g)} ג׳ חלבון
                    </span>
                  </span>
                  <button type="button" aria-label={`פחות ${c.label}`} onClick={() => setGrams(p.grams - c.step)} className="pressable grid size-11 place-items-center rounded-full bg-surface">
                    <Minus className="size-4" aria-hidden />
                  </button>
                  <span className="num w-14 text-center font-semibold" aria-label={`${c.label} בגרמים`}>
                    {p.grams} ג׳
                  </span>
                  <button type="button" aria-label={`יותר ${c.label}`} onClick={() => setGrams(p.grams + c.step)} className="pressable grid size-11 place-items-center rounded-full bg-surface">
                    <Plus className="size-4" aria-hidden />
                  </button>
                </li>
              )
            })}
          </ul>
          <p className="mt-2 text-xs text-ink-3">הערכים מתוך מאגר המזון של האתר, לפי הכמות שבחרת.</p>
        </section>
      )}
    </div>
  )
}

const fmt1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString('he-IL', { maximumFractionDigits: 1 })
