import { useEffect, useState } from 'react'
import { Check, ChevronRight, Minus, Plus, Zap } from 'lucide-react'
import { per100FromRef, scale, totalsOf } from '../../supabase/functions/_shared/nutrition.ts'
import { activeSteps, choicesOf, fiberOf, quickItems, quickLines, quickMeal, QUICK_CATEGORIES, refOf, type QuickAmounts, type QuickCategory, type QuickChoice, type QuickMeal, type QuickPicks } from '../domain/quickAdd'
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
 * One category, step by step: a tap picks and moves on (a step of several choices has "המשך");
 * the chips on top show every answer so far and go back to that step; the totals follow every tap;
 * the summary fine-tunes the amounts. The meal is handed up (`onMeal`) — the sheet's button adds it
 * through the usual path.
 */
export function QuickAddFlow({ category, onMeal }: { category: QuickCategory; onMeal: (meal: QuickMeal | null) => void }) {
  const [picks, setPicks] = useState<QuickPicks>({})
  const [amounts, setAmounts] = useState<QuickAmounts>({})
  const steps = activeSteps(category, picks)
  const [at, setAt] = useState<string>(steps[0]?.id ?? DONE)
  const meal = quickMeal(category, picks, amounts)
  useEffect(() => {
    onMeal(meal)
  }, [picks, amounts]) // eslint-disable-line react-hooks/exhaustive-deps

  const step = steps.find((s) => s.id === at) ?? null
  const index = step ? steps.indexOf(step) : -1

  /** after answering `stepId` with `next` picks: the next step not answered yet (follow-ups included), else the summary */
  const advance = (stepId: string, next: QuickPicks) => {
    const now = activeSteps(category, next)
    const from = now.findIndex((s) => s.id === stepId)
    const rest = now.slice(from + 1).find((s) => next[s.id] === undefined)
    setAt(rest?.id ?? DONE)
  }
  const answer = (value: string[] | null, move = true) => {
    if (!step) return
    const next = { ...picks, [step.id]: value }
    setPicks(next)
    haptic()
    if (move) advance(step.id, next)
  }
  const tap = (c: QuickChoice) => {
    if (!step) return
    if (!step.multi) return answer([c.id])
    const was = picks[step.id] ?? []
    answer(was.includes(c.id) ? was.filter((x) => x !== c.id) : [...was, c.id], false)
  }

  const items = quickItems(category, picks, amounts)
  const lines = quickLines(category, picks, amounts)
  const fiber = fiberOf(items)
  const totals = totalsOf(items)
  const labelOf = (s: (typeof steps)[number]) => {
    const p = picks[s.id]
    if (p === undefined) return '—'
    if (p === null || !p.length) return 'בלי'
    return p.map((id) => s.choices.find((c) => c.id === id)?.label ?? '').join(' + ')
  }

  return (
    <div className="flex flex-col gap-4" data-testid="quick-flow" data-category={category.id}>
      {/* every step and what was answered in it — tap to change */}
      <ol className="flex flex-wrap gap-1.5" aria-label="השלבים">
        {steps.map((s, i) => {
          const current = s.id === at
          return (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => setAt(s.id)}
                aria-current={current ? 'step' : undefined}
                className={`pressable flex min-h-10 max-w-60 items-center gap-1 rounded-full px-3 text-sm ${current ? 'bg-ink text-inverse' : 'bg-surface-2 text-ink-2'}`}
              >
                <span className="num opacity-70">{i + 1}</span>
                <span className={`truncate ${picks[s.id] === undefined ? 'opacity-60' : 'font-medium'}`}>{labelOf(s)}</span>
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
              <button type="button" onClick={() => setAt(steps[index - 1].id)} className="pressable flex min-h-10 items-center gap-0.5 rounded-full px-2 text-sm text-ink-2">
                <ChevronRight className="size-4" aria-hidden /> הקודם
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {choicesOf(step).map((c) => {
              const chosen = (picks[step.id] ?? []).includes(c.id)
              const kcal = c.parts.reduce((a, p) => a + scale(per100FromRef(refOf(p.key)!), p.grams).calories, 0)
              const grams = c.parts.map((p) => p.grams).join('+')
              const emoji = c.parts.length ? refOf(c.parts[0].key)?.emoji : undefined
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={chosen}
                  onClick={() => tap(c)}
                  className={`pressable flex min-h-16 flex-col items-start justify-center gap-0.5 rounded-2xl px-3.5 py-2 text-start ${chosen ? 'bg-ink text-inverse' : 'bg-surface-2'}`}
                >
                  <span className="flex items-center gap-1.5 text-[16px] font-semibold">
                    {step.multi && <Check className={`size-4 shrink-0 ${chosen ? '' : 'opacity-25'}`} aria-hidden />}
                    {emoji && <span aria-hidden>{emoji}</span>}
                    {c.label}
                  </span>
                  {c.parts.length > 0 && (
                    <span className={`num text-sm ${chosen ? 'opacity-80' : 'text-ink-3'}`}>
                      {grams} ג׳ · {fmt(kcal)} {KCAL}
                    </span>
                  )}
                </button>
              )
            })}
            {step.optional && (
              <button
                type="button"
                aria-pressed={picks[step.id] === null}
                onClick={() => answer(null)}
                className={`pressable flex min-h-16 items-center justify-center rounded-2xl px-3.5 text-[16px] font-medium ${picks[step.id] === null ? 'bg-ink text-inverse' : 'border-2 border-dashed border-line text-ink-2'}`}
              >
                {step.none ?? 'בלי'}
              </button>
            )}
          </div>
          {step.multi && (
            <button
              type="button"
              onClick={() => answer(picks[step.id]?.length ? (picks[step.id] ?? null) : step.optional ? null : (picks[step.id] ?? []))}
              disabled={!step.optional && !picks[step.id]?.length}
              className="pressable mt-2 min-h-12 w-full rounded-2xl bg-surface-2 text-[16px] font-semibold disabled:opacity-40"
            >
              המשך
            </button>
          )}
        </section>
      ) : (
        <section aria-label="סיכום">
          <h3 className="mb-2 text-lg font-semibold">{meal?.title}</h3>
          <ul className="flex flex-col gap-2">
            {lines.map((l) => {
              const setGrams = (g: number) => setAmounts((all) => ({ ...all, [l.amountKey]: Math.max(0, Math.min(1000, Math.round(g * 10) / 10)) }))
              const kcal = l.grams > 0 ? scale(per100FromRef(refOf(l.key)!), l.grams) : null
              return (
                <li key={l.amountKey} className="flex items-center gap-2 rounded-2xl bg-surface-2 p-2 ps-3" data-testid="quick-item">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{l.label}</span>
                    <span className="num text-sm text-ink-3">
                      {kcal ? `${fmt(kcal.calories)} ${KCAL} · ${fmt1(kcal.protein_g)} ג׳ חלבון` : 'לא נספר'}
                    </span>
                  </span>
                  <button type="button" aria-label={`פחות ${l.label}`} onClick={() => setGrams(l.grams - l.step)} className="pressable grid size-11 place-items-center rounded-full bg-surface">
                    <Minus className="size-4" aria-hidden />
                  </button>
                  <span className="num w-16 text-center font-semibold" aria-label={`${l.label} בגרמים`}>
                    {fmt1(l.grams)} ג׳
                  </span>
                  <button type="button" aria-label={`יותר ${l.label}`} onClick={() => setGrams(l.grams + l.step)} className="pressable grid size-11 place-items-center rounded-full bg-surface">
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
