import { lazy, Suspense, useMemo, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Plus, Trash2, Undo2 } from 'lucide-react'
import { deletePlan, deletePlanWorkout, exercisesForDate, foodForDate, markPlanEaten, markPlanWorkoutDone, unmarkPlanEaten, unmarkPlanWorkoutDone, upsertPlan, upsertPlanWorkout, useStore } from '../../data/store'
import type { Analysis, Meal, PlanItem, PlanWorkout } from '../../data/types'
import { isValidProfile, workoutDisplay } from '../../domain/energy'
import { toExerciseInput } from '../../domain/day'
import { EXERCISE_META } from '../exerciseMeta'
import { summarizeDay } from '../../domain/day'
import { addDays, toDateKey } from '../../domain/goal'
import { targetOn } from '../../domain/goalPeriods'
import { entryFromPlan, exerciseFromPlan, expectedBalance, expectedWorkouts, isEaten, isWorkoutDone, PLAN_MEALS, planDayTotals, planForDate, planGrams, planWorkoutsForDate, type BalanceKind } from '../../domain/plan'
import { routineContextOf } from '../../domain/routine'
import { GhostButton, PrimaryButton, Sheet } from '../primitives'
import { dateLong, dayTitle, fmt, KCAL } from '../format'
import { showToast } from '../toast'
import { MealPicker } from '../sheets/FoodSheet'
import { totalsOf } from '../../../supabase/functions/_shared/nutrition.ts'

const Review = lazy(() => import('../sheets/Review').then((m) => ({ default: m.Review })))

const BALANCE_STYLE: Record<BalanceKind, { label: string; color: string; soft: string }> = {
  deficit: { label: 'גירעון', color: 'var(--good)', soft: 'var(--good-soft)' },
  maintenance: { label: 'איזון', color: 'var(--info)', soft: 'var(--info-soft)' },
  surplus: { label: 'עודף', color: 'var(--surplus)', soft: 'var(--surplus-soft)' },
}

/**
 * תכנון אכילה — plan a day's food and see the expected day before eating it.
 * Planned items never touch the actual totals; "אכלתי" logs one into the regular food log
 * (domain/plan.ts explains why that can't create duplicates).
 */
export function Plan({ date, onDate, onAdd, onAddWorkout }: { date: string; onDate: (d: string) => void; onAdd: (meal: Meal) => void; onAddWorkout: () => void }) {
  const today = toDateKey(new Date())
  const planMap = useStore((s) => s.plan)
  const planWorkoutMap = useStore((s) => s.planWorkouts)
  const foodMap = useStore((s) => s.food)
  const exercise = useStore((s) => s.exercise)
  const health = useStore((s) => s.health)
  const settings = useStore((s) => s.settings)
  const weights = useStore((s) => s.weights)
  const [editing, setEditing] = useState<string | null>(null)

  const view = useMemo(() => {
    const items = planForDate(planMap, date)
    const dayFood = foodForDate({ food: foodMap }, date)
    const totals = planDayTotals(items, dayFood, foodMap)
    // the expected burn comes from the app's one expenditure model (Apple Health when it has the day,
    // otherwise the estimate), fed with the day as planned — so digestion follows the planned food too
    const uneaten = items.filter((p) => !isEaten(p, foodMap)).map((p) => entryFromPlan(p, p.updated_at))
    // planned workouts not done yet are added to the expected burn (they haven't happened, so Apple
    // Health can't have them); a done one is a regular workout and follows the usual rules
    const workouts = planWorkoutsForDate(planWorkoutMap, date)
    const plannedEx = expectedWorkouts(workouts, exercise, new Date().toISOString())
    const profile = settings.profile
    const workoutKcal = isValidProfile(profile) ? Math.round(plannedEx.reduce((s, e) => s + workoutDisplay(toExerciseInput(e), profile).kcal, 0)) : 0
    const expected = summarizeDay({
      date,
      food: [...dayFood, ...uneaten],
      exercises: [...exercisesForDate({ exercise }, date), ...plannedEx],
      steps: health[date]?.steps ?? 0,
      health: health[date],
      profile: settings.profile,
      proteinTarget: settings.proteinTarget,
      target: targetOn(settings, date),
      routine: routineContextOf(settings, Object.values(exercise)),
      weights,
    })
    return { items, workouts, workoutKcal, totals, burn: expected.burned, energy: expected.energy }
  }, [planMap, planWorkoutMap, foodMap, exercise, health, settings, weights, date])

  const isFuture = date > today
  const estimated = isFuture || !view.energy || view.energy.mode === 'estimate' || view.energy.partial
  const { balance, kind } = expectedBalance(view.totals.expected.calories, view.burn)
  const style = BALANCE_STYLE[kind]

  const eat = (p: PlanItem) => {
    if (!markPlanEaten(p.id)) return
    showToast(`נרשם ביומן · ${fmt(p.totals.calories)} ${KCAL}`, { label: 'ביטול', run: () => unmarkPlanEaten(p.id) })
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-36 lg:px-8" data-testid="plan-screen">
      <header className="safe-top flex items-center justify-between gap-2 pb-4">
        <div className="flex items-center gap-1">
          <button type="button" className="pressable grid size-11 place-items-center rounded-full text-ink-3 hover:bg-surface-2" aria-label="יום קודם" onClick={() => onDate(addDays(date, -1))}>
            <ChevronRight className="size-5" />
          </button>
          <div className="min-w-0">
            <p className="text-sm font-medium text-ink-3">תכנון אכילה</p>
            <h1 className="text-[26px] leading-tight font-bold tracking-tight">{dayTitle(date, today)}</h1>
            <p className="text-sm text-ink-3">{dateLong(date)}</p>
          </div>
          <button type="button" className="pressable grid size-11 place-items-center rounded-full text-ink-3 hover:bg-surface-2" aria-label="יום הבא" onClick={() => onDate(addDays(date, 1))}>
            <ChevronLeft className="size-5" />
          </button>
        </div>
        {date !== today && (
          <button type="button" onClick={() => onDate(today)} className="pressable min-h-10 rounded-full bg-surface-2 px-4 text-sm font-medium">
            להיום
          </button>
        )}
      </header>

      <section aria-label="צפי ליום" className="card mb-4 p-4" data-testid="plan-summary">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-ink-3">צפי אכילה ליום</p>
            <p className="num text-[34px] leading-none font-bold" data-testid="plan-expected-kcal">
              {fmt(view.totals.expected.calories)} <span className="text-base font-medium text-ink-3">{KCAL}</span>
            </p>
          </div>
          <p className="text-end text-sm text-ink-3" data-testid="plan-split">
            נאכל <span className="num font-semibold text-ink">{fmt(view.totals.actual.calories)}</span>
            <br />
            מתוכנן עוד <span className="num font-semibold text-ink">{fmt(view.totals.remaining.calories)}</span>
          </p>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center" data-testid="plan-macros">
          <Macro label="חלבון" value={view.totals.expected.protein_g} color="var(--protein)" />
          <Macro label="פחמימות" value={view.totals.expected.carbs_g} color="var(--carbs)" />
          <Macro label="שומן" value={view.totals.expected.fat_g} color="var(--fat)" />
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-2xl bg-surface-2 p-3" data-testid="plan-burn">
            <p className="text-xs text-ink-3">שריפה צפויה{estimated && <span className="ms-1 rounded-full bg-surface px-1.5 py-0.5 text-[11px]">הערכה</span>}</p>
            <p className="num text-xl font-bold">{fmt(view.burn)}</p>
            {view.workoutKcal > 0 && <p className="text-[11px] text-ink-3" data-testid="plan-burn-workouts">כולל ~{fmt(view.workoutKcal)} מאימונים מתוכננים</p>}
          </div>
          <div className="rounded-2xl p-3" style={{ background: style.soft }} data-testid="plan-balance">
            <p className="text-xs" style={{ color: style.color }}>
              מאזן צפוי · <span className="font-semibold">{style.label}</span>
            </p>
            <p className="num text-xl font-bold" style={{ color: style.color }}>
              {balance > 0 ? '+' : balance < 0 ? '−' : ''}
              {fmt(Math.abs(balance))}
            </p>
          </div>
        </div>
        <p className="mt-2 text-xs text-ink-3">התכנון לא נספר ביומן עד שלוחצים ״אכלתי״.</p>
      </section>

      <div className="flex flex-col gap-3">
        {PLAN_MEALS.map((m) => {
          const items = view.items.filter((p) => p.meal === m.id)
          return (
            <section key={m.id} aria-label={m.label} className="card p-3" data-testid={`plan-meal-${m.id}`}>
              <div className="flex items-center justify-between gap-2 px-1">
                <h2 className="font-semibold">
                  <span aria-hidden>{m.emoji}</span> {m.label}
                </h2>
                <button type="button" onClick={() => onAdd(m.id)} className="pressable flex min-h-10 items-center gap-1 rounded-full bg-surface-2 px-3 text-sm font-medium" aria-label={`הוסף ל${m.label}`}>
                  <Plus className="size-4" aria-hidden /> הוסף
                </button>
              </div>
              {items.length === 0 ? (
                <p className="px-1 pt-2 text-sm text-ink-3">עוד לא תוכנן</p>
              ) : (
                <ul className="mt-2 flex flex-col gap-1.5">
                  {items.map((p) => (
                    <PlanRow key={p.id} item={p} eaten={isEaten(p, foodMap)} canEat={!isFuture} onEat={() => eat(p)} onUndo={() => unmarkPlanEaten(p.id)} onOpen={() => setEditing(p.id)} />
                  ))}
                </ul>
              )}
            </section>
          )
        })}
        <section aria-label="אימונים" className="card p-3" data-testid="plan-workouts">
          <div className="flex items-center justify-between gap-2 px-1">
            <h2 className="font-semibold">
              <span aria-hidden>🏋️</span> אימונים
            </h2>
            <button type="button" onClick={onAddWorkout} className="pressable flex min-h-10 items-center gap-1 rounded-full bg-surface-2 px-3 text-sm font-medium" aria-label="הוסף אימון לתכנון">
              <Plus className="size-4" aria-hidden /> הוסף
            </button>
          </div>
          {view.workouts.length === 0 ? (
            <p className="px-1 pt-2 text-sm text-ink-3">אין אימון מתוכנן · אימון שתוסיף ייכנס לשריפה הצפויה</p>
          ) : (
            <ul className="mt-2 flex flex-col gap-1.5">
              {view.workouts.map((w) => (
                <WorkoutRow key={w.id} w={w} done={isWorkoutDone(w, exercise)} canDo={!isFuture} />
              ))}
            </ul>
          )}
        </section>
      </div>

      <PlanItemSheet id={editing} onClose={() => setEditing(null)} />
    </div>
  )
}

function Macro({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="rounded-2xl bg-surface-2 px-2 py-2">
      <p className="text-xs text-ink-3">
        <span className="me-1 inline-block size-2 rounded-full" style={{ background: color }} aria-hidden />
        {label}
      </p>
      <p className="num font-bold">{fmt(value)} ג׳</p>
    </div>
  )
}

function PlanRow({ item, eaten, canEat, onEat, onUndo, onOpen }: { item: PlanItem; eaten: boolean; canEat: boolean; onEat: () => void; onUndo: () => void; onOpen: () => void }) {
  const g = planGrams(item)
  return (
    <li className={`flex items-center gap-2 rounded-2xl p-2 ${eaten ? 'bg-good-soft' : 'bg-surface-2'}`} data-testid="plan-item" data-eaten={eaten ? 'true' : 'false'}>
      <button type="button" onClick={onOpen} className="pressable flex min-w-0 flex-1 items-center gap-2 text-start" aria-label={`עריכה: ${item.title}`}>
        <span className="text-xl" aria-hidden>
          {item.emoji}
        </span>
        <span className="min-w-0">
          <span className="block truncate font-medium">{item.title}</span>
          <span className="block text-xs text-ink-3">
            {g > 0 && <span className="num">{fmt(g)} ג׳ · </span>}
            <span className="num font-semibold text-ink-2">{fmt(item.totals.calories)}</span> {KCAL} · ח׳ <span className="num">{fmt(item.totals.protein_g)}</span> · פ׳ <span className="num">{fmt(item.totals.carbs_g)}</span> · ש׳{' '}
            <span className="num">{fmt(item.totals.fat_g)}</span>
          </span>
        </span>
      </button>
      {eaten ? (
        <div className="flex shrink-0 items-center gap-1">
          <span className="flex items-center gap-1 text-sm font-semibold text-good">
            <Check className="size-4" aria-hidden /> נאכל
          </span>
          <button type="button" onClick={onUndo} className="pressable grid size-10 place-items-center rounded-xl text-ink-3" aria-label={`בטל אכלתי: ${item.title}`}>
            <Undo2 className="size-4" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={onEat}
          disabled={!canEat}
          title={canEat ? undefined : 'אפשר לסמן ביום עצמו'}
          className="pressable min-h-11 shrink-0 rounded-xl bg-ink px-3.5 text-sm font-semibold text-inverse disabled:opacity-40"
          aria-label={`אכלתי: ${item.title}`}
        >
          אכלתי
        </button>
      )}
    </li>
  )
}

/** Edit a planned item: quantities (the same review screen as logging), meal, or remove it. */
function PlanItemSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const item = useStore((s) => (id ? s.plan[id] : undefined))
  const eaten = useStore((s) => (item ? isEaten(item, s.food) : false))
  const [draft, setDraft] = useState<{ id: string; analysis: Analysis; meal: Meal } | null>(null)
  const cur = item && draft?.id === item.id ? draft : item ? { id: item.id, analysis: toAnalysis(item), meal: item.meal } : null

  const close = () => {
    setDraft(null)
    onClose()
  }
  const save = () => {
    if (!item || !cur) return
    const a = cur.analysis
    if (!a.items.length) return
    upsertPlan({ ...item, meal: cur.meal, title: a.title, emoji: a.emoji, items: a.items, totals: totalsOf(a.items), confidence: a.overall_confidence })
    close()
  }
  const remove = () => {
    if (!item) return
    deletePlan(item.id)
    close()
    showToast(eaten ? 'הוסר מהתכנון · נשאר ביומן' : 'הוסר מהתכנון', { label: 'ביטול', run: () => upsertPlan({ ...item, deleted: false }) })
  }

  const footer = item ? (
    <div className="flex gap-2">
      {!eaten && (
        <PrimaryButton className="flex-1" onClick={save} disabled={!cur?.analysis.items.length}>
          שמירה
        </PrimaryButton>
      )}
      <GhostButton onClick={remove} aria-label="הסר מהתכנון" className={eaten ? 'flex-1' : 'min-h-14 px-4'}>
        <Trash2 className="size-5" />
        {eaten && <span className="ms-2">הסר מהתכנון</span>}
      </GhostButton>
    </div>
  ) : null

  return (
    <Sheet open={Boolean(item)} onClose={close} title={item?.title ?? ''} footer={footer}>
      {item && cur && (
        <div className="flex flex-col gap-4 pt-1">
          {eaten ? (
            <div className="rounded-2xl bg-good-soft p-4 text-[15px]" data-testid="plan-item-eaten">
              <p className="font-semibold">כבר נאכל — נרשם ביומן של היום הזה.</p>
              <p className="mt-1 text-ink-2">כדי לשנות כמויות, בטל את הסימון ״אכלתי״ קודם.</p>
              <button type="button" onClick={() => unmarkPlanEaten(item.id)} className="pressable mt-3 flex min-h-10 items-center gap-1.5 rounded-xl bg-surface px-3 text-sm font-medium">
                <Undo2 className="size-4" aria-hidden /> בטל ״אכלתי״
              </button>
            </div>
          ) : (
            <>
              <MealPicker value={cur.meal} onChange={(meal) => setDraft({ ...cur, meal })} />
              <Suspense fallback={<div className="skeleton h-24" />}>
                <Review analysis={cur.analysis} onChange={(analysis) => setDraft({ ...cur, analysis })} originalText={item.raw_text} />
              </Suspense>
            </>
          )}
        </div>
      )}
    </Sheet>
  )
}

const toAnalysis = (p: PlanItem): Analysis => ({ title: p.title, emoji: p.emoji, items: p.items, totals: p.totals, overall_confidence: p.confidence, clarification: null, provider: p.provider })

function WorkoutRow({ w, done, canDo }: { w: PlanWorkout; done: boolean; canDo: boolean }) {
  const profile = useStore((s) => s.settings.profile)
  const meta = EXERCISE_META[w.type]
  const kcal = isValidProfile(profile) ? workoutDisplay(toExerciseInput(exerciseFromPlan(w, w.updated_at)), profile).kcal : 0
  const detail = [w.distance_km ? `${w.distance_km} ק״מ` : '', w.duration_min ? `${Math.round(w.duration_min)} דק׳` : ''].filter(Boolean).join(' · ')
  const doIt = () => {
    if (!markPlanWorkoutDone(w.id)) return
    showToast(`${meta.emoji} נרשם באימונים`, { label: 'ביטול', run: () => unmarkPlanWorkoutDone(w.id) })
  }
  const remove = () => {
    deletePlanWorkout(w.id)
    showToast('הוסר מהתכנון', { label: 'ביטול', run: () => upsertPlanWorkout({ ...w, deleted: false }) })
  }
  return (
    <li className={`flex items-center gap-2 rounded-2xl p-2 ${done ? 'bg-good-soft' : 'bg-surface-2'}`} data-testid="plan-workout" data-done={done ? 'true' : 'false'}>
      <span className="text-xl" aria-hidden>
        {meta.emoji}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{meta.label}</span>
        <span className="block text-xs text-ink-3">
          {detail}
          {kcal > 0 && (
            <>
              {detail ? ' · ' : ''}~<span className="num">{fmt(kcal)}</span> {KCAL}
            </>
          )}
          {w.outside_health ? ' · לא ב-Apple Health' : ''}
        </span>
      </span>
      {done ? (
        <div className="flex shrink-0 items-center gap-1">
          <span className="flex items-center gap-1 text-sm font-semibold text-good">
            <Check className="size-4" aria-hidden /> בוצע
          </span>
          <button type="button" onClick={() => unmarkPlanWorkoutDone(w.id)} className="pressable grid size-10 place-items-center rounded-xl text-ink-3" aria-label={`בטל עשיתי: ${meta.label}`}>
            <Undo2 className="size-4" />
          </button>
        </div>
      ) : (
        <>
          <button type="button" onClick={remove} className="pressable grid size-10 shrink-0 place-items-center rounded-xl text-ink-3" aria-label={`הסר אימון: ${meta.label}`}>
            <Trash2 className="size-4" />
          </button>
          <button
            type="button"
            onClick={doIt}
            disabled={!canDo}
            title={canDo ? undefined : 'אפשר לסמן ביום עצמו'}
            className="pressable min-h-11 shrink-0 rounded-xl bg-ink px-3.5 text-sm font-semibold text-inverse disabled:opacity-40"
            aria-label={`עשיתי: ${meta.label}`}
          >
            עשיתי
          </button>
        </>
      )}
    </li>
  )
}
