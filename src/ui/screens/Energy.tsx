import { useState } from 'react'
import { Check, ChevronDown, Footprints, Plus } from 'lucide-react'
import type { DaySummary } from '../../domain/day'
import type { DayEnergy, WorkoutEnergy } from '../../domain/expenditure'
import type { Exercise } from '../../data/types'
import { paceSecPerKm } from '../../domain/energy'
import { useStore } from '../../data/store'
import { AnimatedNumber } from '../primitives'
import { fmt, fmtPace, KCAL } from '../format'
import { EXERCISE_META } from '../exerciseMeta'
import { stepGoalOf, stepProgress } from '../../domain/steps'
import { fmtHM } from '../../domain/routine'

const CONFIDENCE_LABEL = { high: 'גבוהה', medium: 'בינונית', low: 'נמוכה' } as const

const timeHM = (iso: string) => new Date(iso).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })

/** "היום 21:15" / "אתמול 23:50" / "9.10 08:00" */
function whenLabel(iso: string, now = new Date()): string {
  const d = new Date(iso)
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((day(now) - day(d)) / 86_400_000)
  const t = timeHM(iso)
  if (diff === 0) return `היום ${t}`
  if (diff === 1) return `אתמול ${t}`
  return `${d.getDate()}.${d.getMonth() + 1} ${t}`
}

function hoursAgo(iso: string, now = new Date()) {
  return (now.getTime() - new Date(iso).getTime()) / 3_600_000
}

function SourceTag({ apple }: { apple: boolean }) {
  return apple ? (
    <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium text-ink-2">Apple Health</span>
  ) : (
    <span className="rounded-md bg-warn-soft px-1.5 py-0.5 text-[11px] font-medium text-warn">הערכה</span>
  )
}

/**
 * Energy expenditure of the day: resting + active (= total), the workouts inside
 * them, the steps, and where each number comes from. Values add up on screen.
 */
export function EnergyCard({ s, isToday }: { s: DaySummary; isToday: boolean }) {
  const e = s.energy
  const [why, setWhy] = useState(false)
  const everConnected = useStore((st) => Object.values(st.health).some((h) => h.active_kcal != null || h.resting_kcal != null))
  if (!e) return null
  const apple = e.mode === 'health'
  // what the rows add up to: measured so far (Apple) / the model's day (estimate)
  const shown = apple ? e.soFar : e.total
  const parts = apple
    ? [
        { key: 'resting', label: 'מנוחה', value: e.resting.kcal, color: 'var(--resting)', apple: e.resting.source === 'apple' },
        { key: 'active', label: 'פעילה', value: e.active.kcal, color: 'var(--active)', apple: e.active.source === 'apple' },
        ...(e.extra > 0 ? [{ key: 'extra', label: 'אימון שלא נמדד', value: e.extra, color: 'var(--warn)', apple: false }] : []),
        ...(e.routine > 0 ? [{ key: 'routine', label: 'שגרה בלי הטלפון', value: e.routineSoFar, color: 'var(--ink-2)', apple: false }] : []),
        ...(e.tef > 0 ? [{ key: 'tef', label: 'עיכול מזון', value: e.tef, color: 'var(--ink-3)', apple: false }] : []),
      ]
    : [
        { key: 'resting', label: 'מנוחה', value: e.resting.kcal, color: 'var(--resting)', apple: false },
        { key: 'active', label: 'פעילה', value: e.active.kcal, color: 'var(--active)', apple: false },
        { key: 'tef', label: 'עיכול מזון', value: e.tef, color: 'var(--ink-3)', apple: false },
      ]
  const sum = parts.reduce((a, p) => a + p.value, 0) || 1
  const counted = e.workouts.filter((w) => w.counting !== 'duplicate')
  const inside = apple ? counted.filter((w) => w.counting === 'included_in_active') : counted
  const insideKnown = inside.filter((w) => w.kcal !== null)
  const insideKcal = apple ? (insideKnown.length ? insideKnown.reduce((a, w) => a + (w.kcal ?? 0), 0) : null) : e.workoutKcal
  const showProjection = apple && e.partial && e.total - e.soFar >= 30
  const stale = apple && isToday && e.asOf && hoursAgo(e.asOf) > 3

  let status: { text: string; tone: 'muted' | 'warn' } | null = null
  if (apple && e.asOf) status = { text: `Apple Health · ${whenLabel(e.asOf)}${stale ? ` · לפני ${Math.floor(hoursAgo(e.asOf))} שעות` : ''}`, tone: stale ? 'warn' : 'muted' }
  else if (apple) status = { text: 'Apple Health', tone: 'muted' }
  else if (everConnected) status = { text: isToday ? 'עוד אין נתוני Apple Health להיום — מוצגת הערכה' : 'אין נתוני Apple Health ליום הזה — מוצגת הערכה', tone: 'warn' }
  else status = { text: 'הערכה לפי הפרופיל, הצעדים והאימונים', tone: 'muted' }

  return (
    <section aria-label="שריפה היום" className="card animate-rise p-5" style={{ animationDelay: '40ms' }}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-ink-3">{apple && e.partial ? (isToday ? 'נשרף עד עכשיו' : 'נשרף (נתונים חלקיים)') : isToday ? 'נשרף היום' : 'נשרף'}</p>
          <p className="mt-0.5 flex items-baseline gap-1.5" data-testid="energy-total">
            <AnimatedNumber value={shown} format={fmt} className="text-[40px] leading-none font-semibold tracking-tight" />
            <span className="text-lg text-ink-3">{KCAL}</span>
          </p>
          {showProjection && (
            <p className="mt-1 text-sm text-ink-2" data-testid="energy-projection">
              צפי לסוף היום <span className="ltr num inline-block font-semibold">~{fmt(Math.round(e.total / 10) * 10)}</span>
            </p>
          )}
        </div>
      </div>

      {/* resting | active (| extra / food) — proportions of what was burned */}
      <div className="ltr mt-4 flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
        {parts.map((p) => (p.value > 0 ? <div key={p.key} style={{ width: `${(p.value / sum) * 100}%`, background: p.color }} className="h-full first:rounded-s-full last:rounded-e-full" /> : null))}
      </div>

      <dl className="mt-3 flex flex-col gap-1.5">
        {parts.map((p) => (
          <div key={p.key} className="flex items-center gap-2">
            <dt className="flex min-w-0 flex-1 items-center gap-2 text-[15px]">
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: p.color }} aria-hidden />
              {p.label}
              {/* a source tag only where a row differs from the card (Apple day with an estimated part) */}
              {apple && !p.apple && p.key !== 'extra' && <SourceTag apple={false} />}
            </dt>
            <dd className="num font-semibold">{fmt(p.value)}</dd>
          </div>
        ))}
        {inside.length > 0 && (
          // Apple mode: only the workouts that are part of "active" — an added (unmeasured) workout has its own row
          <div className="flex items-center gap-2 ps-4.5 text-sm text-ink-3">
            <dt className="min-w-0 flex-1">
              {apple ? 'מתוכה אימונים' : 'כולל אימונים'}
              {insideKcal === null && ' · אין מספיק נתונים'}
            </dt>
            <dd className="num">{insideKcal !== null ? fmt(insideKcal) : '—'}</dd>
          </div>
        )}
      </dl>

      {status && (
        <p className={`mt-3 text-xs ${status.tone === 'warn' ? 'text-warn' : 'text-ink-3'}`} data-testid="energy-status">
          {status.text}
        </p>
      )}

      <p className="mt-1 text-xs text-ink-3" data-testid="energy-confidence">
        {apple && <>מ-Apple Health {fmt(e.sources.apple)} · הערכת האתר {fmt(e.sources.estimated)} · </>}
        רמת ביטחון: <span className={e.confidence === 'low' ? 'font-semibold text-warn' : 'font-medium text-ink-2'}>{CONFIDENCE_LABEL[e.confidence]}</span> (±{fmt(e.uncertainty)} {KCAL} ליום)
      </p>

      <button type="button" onClick={() => setWhy((v) => !v)} className="mt-1 flex min-h-11 items-center gap-1 text-sm text-ink-3" aria-expanded={why}>
        מה המספרים אומרים
        <ChevronDown className={`size-4 transition-transform ${why ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {why && <EnergyExplainer e={e} />}
    </section>
  )
}

/**
 * Steps against the daily goal. The number is the day's health row — Apple Health through the
 * Shortcuts automation, or typed in — so there is one source of truth for steps. "No data yet"
 * is shown as such, never as 0 steps. One tap opens the steps sheet (update / goal).
 */
export function StepsCard({ date, isToday, onOpen }: { date: string; isToday: boolean; onOpen: () => void }) {
  const day = useStore((st) => st.health[date])
  const goal = useStore((st) => stepGoalOf(st.settings))
  const everConnected = useStore((st) => Object.values(st.health).some((h) => h.source === 'shortcut'))
  const p = stepProgress(day, goal)
  const has = p.kind === 'steps'
  const reached = has && p.reached
  const label = has
    ? `צעדים: ${fmt(p.steps)} מתוך ${fmt(goal)}${reached ? '. היעד הושג' : ''}. לעדכון`
    : `צעדים: אין עדיין נתונים, יעד ${fmt(goal)}. לעדכון`
  let note: string
  if (has) {
    const from = p.source === 'shortcut' ? 'Apple Health' : p.source === 'url' ? 'קיצור דרך' : 'הוזן ידנית'
    const over = p.steps - goal
    note = `${reached ? (over > 0 ? `${fmt(over)} מעל היעד` : 'בדיוק ביעד') : `עוד ${fmt(p.remaining)} ליעד`} · ${from} · ${whenLabel(p.asOf)}`
  } else if (everConnected) note = isToday ? 'עוד לא התקבלו צעדים מ-Apple Health היום' : 'לא התקבלו צעדים ליום הזה'
  else note = 'אין עדיין נתוני צעדים — אפשר להזין ידנית או לחבר את Apple Health'

  return (
    <button type="button" onClick={onOpen} className="card pressable animate-rise w-full p-4 text-start" style={{ animationDelay: '60ms' }} aria-label={label} data-testid="steps-card">
      <div className="flex items-center justify-between gap-3 px-1">
        <span className="flex items-center gap-1.5 text-sm font-medium text-ink-3">
          <Footprints className="size-4" aria-hidden />
          צעדים
        </span>
        {reached && (
          <span className="animate-pop flex items-center gap-1 rounded-full bg-good-soft px-2.5 py-1 text-xs font-semibold text-good" data-testid="steps-reached">
            <Check className="size-3.5" strokeWidth={2.8} aria-hidden />
            היעד הושג
          </span>
        )}
      </div>
      <p className="mt-1 flex items-baseline gap-1.5 px-1" data-testid="steps-progress">
        <span className={`num text-[28px] leading-none font-semibold tracking-tight ${has ? '' : 'text-ink-3'}`}>{has ? fmt(p.steps) : '—'}</span>
        <span className="num text-ink-3">/ {fmt(goal)} צעדים</span>
      </p>
      <div
        className="mt-3 h-2 w-full overflow-hidden rounded-full bg-surface-2"
        role="progressbar"
        aria-label="התקדמות ליעד הצעדים"
        aria-valuemin={0}
        aria-valuemax={goal}
        aria-valuenow={has ? Math.min(p.steps, goal) : 0}
        aria-valuetext={has ? `${fmt(p.steps)} מתוך ${fmt(goal)}` : 'אין נתונים'}
      >
        <div className="h-full rounded-full transition-[width] duration-700" data-testid="steps-bar" style={{ width: `${has ? Math.max(p.steps > 0 ? 2 : 0, p.ratio * 100) : 0}%`, background: reached ? 'var(--good)' : 'var(--ink)' }} />
      </div>
      <p className={`mt-2 px-1 text-xs ${!has && everConnected && isToday ? 'text-warn' : 'text-ink-3'}`} data-testid="steps-note">
        {note}
      </p>
    </button>
  )
}

/** How the routine row is calculated (an iPhone alone doesn't see it). */
function RoutineExplainer({ e }: { e: DayEnergy }) {
  const r = e.routineDetail
  if (!r) return null
  const hm = (m: number) => fmtHM(m)
  const dur = (min: number) => (min >= 90 ? `${Math.round((min / 60) * 10) / 10} שעות` : `${min} דק׳`)
  return (
    <div data-testid="routine-explainer">
      <p>
        <b>{e.routine > 0 ? 'שגרה בלי הטלפון' : 'תנועה יומיומית'}</b> — אנרגיה מעל המנוחה שהאייפון לא רואה:{' '}
        {r.noPhoneMinutes > 0 ? `השעות במשרד בלי הטלפון (${r.windows.map(([a, b]) => `${hm(a)}–${hm(b)}`).join(', ')}), הישיבה בהפסקת הצהריים, ` : ''}
        ישיבה ועבודות קלות בבית ({dur(r.homeMinutes)} ער בבית, אחרי שהורדו {r.walkingMinutes} דק׳ הליכה מהצעדים וזמן האימונים), וקימה, צחצוח, מקלחת והתלבשות.
        רק מה שמעל המנוחה, שכבר נספרה: פעולות (מקלחת, משרד) כמו האימונים — (MET × 3.5 × משקל / 200 − המנוחה שלך לדקה) × דקות; הזמן בבית כמכפלה של המנוחה שלך — ישיבה פי 1.05, עבודות קלות פי 1.5, שכיבה פי 1 (לא מוסיפה). ההנחות מחמירות: אין הליכה נוספת מעבר לצעדים; בבית 80% ישיבה, 5% עבודות קלות, 15% שכיבה; שינה 23:30–07:00 לא מוסיפה כלום.
      </p>
      <ul className="mt-1 flex flex-col gap-0.5 ps-1 text-xs text-ink-3">
        {r.lines.map((a) => (
          <li key={a.id} className="flex justify-between gap-3">
            <span>
              {a.label} · {dur(a.minutes)} · {a.vsRest ? `פי ${a.vsRest} מהמנוחה` : `MET ${a.met}`}
            </span>
            <span className="num">{fmt(a.kcal)}</span>
          </li>
        ))}
        <li className="flex justify-between gap-3 font-semibold text-ink-2">
          <span>סה״כ ליום</span>
          <span className="num">{fmt(r.kcal)}</span>
        </li>
      </ul>
      <p className="mt-1 text-xs text-ink-3">את שעות העבודה ואת Apple Watch אפשר לשנות בהגדרות ← צעדים ושגרה.</p>
    </div>
  )
}

function EnergyExplainer({ e }: { e: DayEnergy }) {
  const apple = e.mode === 'health'
  return (
    <div className="mt-1 flex flex-col gap-2 rounded-2xl bg-surface-2 p-3 text-sm leading-relaxed text-ink-2">
      <p>
        <b>מנוחה</b> — האנרגיה שהגוף שורף גם בלי לזוז (נשימה, לב, חום גוף).{' '}
        {e.resting.source === 'apple' ? 'כפי ש-Apple Health מדווח.' : 'מוערך לפי מין, גיל, גובה ומשקל (Mifflin-St Jeor).'}
      </p>
      <p>
        <b>פעילה</b> — כל מה שמעל המנוחה: הליכה, תנועה ואימונים.{' '}
        {e.active.source === 'apple'
          ? e.routine > 0
            ? 'כפי ש-Apple Health מדווח מהאייפון: הליכה (כשהטלפון עליך) והאימונים ש-Hevy / Strava כותבים אליו.'
            : 'כפי ש-Apple Health מדווח מה-Apple Watch — כולל האימונים ותנועות השגרה, כי השעון מודד כל תנועה.'
          : e.routineDetail
            ? 'Apple Health לא שלח אנרגיה פעילה ליום הזה, אז היא מוערכת לפי הצעדים והאימונים שנרשמו. תנועות השגרה נספרות בנפרד (פירוט למטה).'
            : `מוערכת לפי הצעדים והאימונים שנרשמו, ועוד כ-${fmt(e.estimate.baseline)} קק״ל של תנועה יומיומית (כ-5% מהמנוחה).`}
      </p>
      {e.routineDetail && <RoutineExplainer e={e} />}
      <p>
        <b>אימונים</b> —{' '}
        {apple && e.active.source === 'apple'
          ? 'מוצגים לידיעה בלבד ולא מתווספים, כי הם כבר בתוך האנרגיה הפעילה. אימון שסימנת ״לא נמדד ב-Apple Health״ נוסף בנפרד.'
          : 'נספרים פעם אחת בתוך הפעילה. צעדים שנעשו בזמן ריצה/הליכה מנוכים.'}
      </p>
      {apple ? (
        <p>
          <b>עיכול מזון</b> — Apple Health לא סופר אותו, אז הוא מחושב ממה שאכלת: 25% מקלוריות החלבון, 7.5% מהפחמימות ו-2% מהשומן. עולה ככל שנרשם עוד אוכל.
        </p>
      ) : null}
      {apple ? (
        <p>
          <b>סה״כ</b> = מנוחה + פעילה{e.routine > 0 ? ' + שגרה בלי הטלפון' : ''}{e.extra > 0 ? ' + אימון שלא נמדד' : ''} + עיכול מזון. כל רכיב הוא אנרגיה נפרדת — שום דבר לא נספר פעמיים. {e.partial ? 'לאורך היום המנוחה ממשיכה להצטבר, ולכן המאזן מחושב לפי צפי המנוחה לסוף היום + הפעילות עד עכשיו.' : ''}
        </p>
      ) : (
        <p>
          <b>סה״כ</b> = מנוחה + פעילה + ~10% עיכול מזון. זו הערכה (בדרך כלל ±20%); כשמגיעים נתונים מ-Apple Health הם מחליפים אותה.
        </p>
      )}
    </div>
  )
}

export function workoutTitle(ex: Exercise): string {
  const meta = EXERCISE_META[ex.type]
  return meta.label
}

/** "18:05 · 32 דק׳ · 5.1 ק״מ · 5:16/ק״מ" */
export function workoutLine(ex: Exercise): string {
  const parts: string[] = []
  if (ex.started_at) parts.push(timeHM(ex.started_at))
  if (ex.duration_min) parts.push(`${Math.round(ex.duration_min)} דק׳`)
  if ((ex.type === 'run' || ex.type === 'walk' || ex.type === 'cycling') && ex.distance_km) parts.push(`${ex.distance_km} ק״מ`)
  const pace = (ex.type === 'run' || ex.type === 'walk') ? paceSecPerKm({ type: ex.type, distanceKm: ex.distance_km, durationMin: ex.duration_min }) : null
  if (pace) parts.push(`⁦${fmtPace(pace)}⁩/ק״מ`)
  return parts.join(' · ')
}

export function kcalLabel(w: WorkoutEnergy | undefined): { text: string; tag: string | null } {
  if (!w || w.kcal === null) return { text: '—', tag: 'אין מספיק נתונים' }
  if (w.kcalSource === 'imported') return { text: `${fmt(w.kcal)} ${KCAL}`, tag: 'Apple Health' }
  return { text: `~${fmt(w.kcal)} ${KCAL}`, tag: 'הערכה' }
}

/** Today's workouts as clean rows; one tap opens the workout sheet (add / edit). */
export function WorkoutsCard({ s, exercises, onOpen }: { s: DaySummary; exercises: Exercise[]; onOpen: () => void }) {
  const lines = new Map((s.energy?.workouts ?? []).map((w) => [w.id, w]))
  const visible = exercises.filter((ex) => lines.get(ex.id)?.counting !== 'duplicate')
  return (
    <button
      type="button"
      onClick={onOpen}
      className="card pressable animate-rise w-full p-4 text-start"
      style={{ animationDelay: '80ms' }}
      aria-label={`אימון. ${visible.length ? `${visible.length} אימונים היום` : 'אין אימונים היום'}. להוספה או עריכה`}
    >
      <div className="flex items-center justify-between px-1">
        <span className="text-sm font-medium text-ink-3">אימונים</span>
        <span className="flex items-center gap-1 text-sm text-ink-3">
          <Plus className="size-4" aria-hidden /> הוסף
        </span>
      </div>
      {visible.length === 0 ? (
        <p className="px-1 pt-1 text-[15px] text-ink-3">אין אימונים היום</p>
      ) : (
        <ul className="mt-1 flex flex-col">
          {visible.map((ex) => {
            const w = lines.get(ex.id)
            const k = kcalLabel(w)
            return (
              <li key={ex.id} className="flex items-center gap-3 rounded-2xl px-1 py-2">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-xl" aria-hidden>
                  {EXERCISE_META[ex.type].emoji}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {workoutTitle(ex)}
                    {ex.source_app && <span className="font-normal text-ink-3"> · {ex.source_app}</span>}
                  </span>
                  <span className="block truncate text-sm text-ink-3">{workoutLine(ex) || (ex.type === 'strength' ? 'אימון כוח' : '')}</span>
                </span>
                <span className="shrink-0 text-end">
                  <span className="num block font-semibold">{k.text}</span>
                  {k.tag && (
                    <span className="block text-[11px] text-ink-3">
                      {k.tag}
                      {w?.counting === 'included_in_active' ? ' · כלול בפעילה' : ''}
                    </span>
                  )}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </button>
  )
}
