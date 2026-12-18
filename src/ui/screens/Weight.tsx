import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, CloudOff, Minus, Trash2, TrendingUp } from 'lucide-react'
import { deleteWeight, exercisesForDate, foodForDate, restoreWeight, saveWeight, updateSettings, useStore, weightList } from '../../data/store'
import { creatineFullBy, creatineFullKg, creatineProgress, creatineWaterKg, isValidCreatine, resumeCreatine, type Creatine, type CreatineBreak } from '../../domain/creatine'
import { measuredExpenditure, trendWeights, weeklyRate, type TrendPoint } from '../../domain/trend'
import type { WeightEntry } from '../../data/types'
import { addDays, toDateKey } from '../../domain/goal'
import { targetOn } from '../../domain/goalPeriods'
import { summarizeDay } from '../../domain/day'
import { routineContextOf } from '../../domain/routine'
import { balanceBetweenWeighins, balanceVerdict, KCAL_PER_KG_FAT, SCALE_NOISE_KG } from '../../domain/weighinBalance'
import { dayNum, implausibleJump, inRange, parseKg, weighinSwing, smoothPath, summary, xAxis, yAxis, type WeightPoint, type WeightRange } from '../../domain/weight'
import { GhostButton, PrimaryButton, Segmented, Sheet } from '../primitives'
import { dateLong, dateShort, fmt, haptic } from '../format'
import { showToast } from '../toast'
import { pushProfile, pushWeightsNow, type WeightSaveResult } from '../../services/sync'

// as typed: 59.6 → 59.6, 59.65 → 59.65 (never rounded to 59.7)
const kgFmt = new Intl.NumberFormat('he-IL', { minimumFractionDigits: 1, maximumFractionDigits: 2 })
export const fmtKg = (kg: number) => kgFmt.format(kg)
const KG = 'ק״ג'

function fmtChange(change: number): string {
  if (change === 0) return '0.0'
  return `${change > 0 ? '+' : '−'}${kgFmt.format(Math.abs(change))}`
}

function relativeDay(date: string, today: string): string {
  const d = dayNum(today) - dayNum(date)
  if (d === 0) return 'היום'
  if (d === 1) return 'אתמול'
  if (d < 7) return `לפני ${d} ימים`
  return dateShort(date)
}

const toPoints = (list: WeightEntry[]): WeightPoint[] => list.map((w) => ({ date: w.date, kg: w.weight_kg }))

// ── saving to the account ──────────────────────────────────────────────────
// Every change is kept on the device first, then sent to the account at once. The screen
// says "נשמר" only after the database confirmed it; otherwise it says what happened.
type SaveState = { kind: 'idle' } | { kind: 'saving' } | { kind: 'failed'; result: Extract<WeightSaveResult, { ok: false }> }
let saveState: SaveState = { kind: 'idle' }
const saveListeners = new Set<() => void>()
const setSaveState = (s: SaveState) => {
  saveState = s
  saveListeners.forEach((l) => l())
}
function useSaveState(): SaveState {
  const [, force] = useState(0)
  useEffect(() => {
    const l = () => force((n) => n + 1)
    saveListeners.add(l)
    return () => {
      saveListeners.delete(l)
    }
  }, [])
  return saveState
}

/** Send the weight log now; resolves true once the account has it. */
async function commitWeights(success: string, undo?: () => void): Promise<boolean> {
  setSaveState({ kind: 'saving' })
  const r = await pushWeightsNow()
  if (r.ok) {
    setSaveState({ kind: 'idle' })
    showToast(success, undo ? { label: 'ביטול', run: undo } : undefined)
    return true
  }
  setSaveState({ kind: 'failed', result: r })
  return false
}

function SaveStatus() {
  const st = useSaveState()
  const pending = useStore((s) => Object.values(s.weights).some((w) => w.dirty))
  if (st.kind === 'saving') return <p className="mt-2 px-1 text-sm text-ink-3" role="status">שומר בחשבון…</p>
  if (st.kind === 'failed' && pending) {
    return (
      <div role="alert" className={`mt-2 flex items-start gap-2 rounded-2xl px-3 py-2.5 text-sm ${st.result.offline ? 'bg-warn-soft text-warn' : 'bg-surplus-soft text-surplus'}`} data-testid="weight-save-error">
        <CloudOff className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">
          <b>{st.result.offline ? 'עוד לא נשמר בחשבון.' : 'לא נשמר בחשבון.'}</b> {st.result.message}. השקילה שמורה במכשיר הזה ותישלח שוב אוטומטית.
        </span>
        {!st.result.offline && (
          <button type="button" className="pressable min-h-8 shrink-0 rounded-lg px-2 font-semibold underline-offset-4 hover:underline" onClick={() => void commitWeights('נשמר בחשבון')}>
            נסה שוב
          </button>
        )}
      </div>
    )
  }
  return null
}

/**
 * Body weight: the latest weigh-in, the change since the previous one, a quick
 * entry for this week's weigh-in, one trend chart, and the list (tap to fix).
 */
export function Weight({ switcher }: { switcher: ReactNode }) {
  const weights = useStore((s) => s.weights)
  const list = useMemo(() => weightList({ weights }), [weights])
  // a short history fills the chart ("all" starts at the first weigh-in); a long one opens on 3 months
  const [range, setRange] = useState<WeightRange>(() => {
    const first = list[0]
    return first && dayNum(toDateKey(new Date())) - dayNum(first.date) > 92 ? '3m' : 'all'
  })
  const [editing, setEditing] = useState<WeightEntry | null>(null)
  const [showAll, setShowAll] = useState(false)
  const today = toDateKey(new Date())
  const points = useMemo(() => toPoints(list), [list])
  const trend = useMemo(() => trendWeights(points), [points])
  const rate = weeklyRate(trend)
  const s = summary(points)
  const newestFirst = [...list].reverse()
  const visible = showAll ? newestFirst : newestFirst.slice(0, 5)

  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-36">
      <header className="safe-top flex flex-col gap-4 pb-2">
        {switcher}
        <h1 className="sr-only">משקל</h1>
      </header>

      {/* 1 — where you are: the number, how it moved, which way it's heading */}
      {s.latest ? (
        <section aria-label="משקל נוכחי" className="pt-2 pb-4">
          <p className="text-sm text-ink-3">משקל אחרון · {relativeDay(s.latest.date, today)}</p>
          <p className="mt-1 flex items-baseline gap-2" data-testid="weight-current">
            <span className="num text-[56px] leading-none font-semibold tracking-tight">{fmtKg(s.latest.kg)}</span>
            <span className="text-xl text-ink-3">{KG}</span>
          </p>
          <div className="mt-3 flex flex-wrap gap-2 text-[15px]">
            {s.change !== null && s.previous ? (
              <span className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-surface-2 px-3 text-ink-2" data-testid="weight-change">
                {s.change > 0 ? <ArrowUp className="size-4" aria-hidden /> : s.change < 0 ? <ArrowDown className="size-4" aria-hidden /> : <Minus className="size-4" aria-hidden />}
                <span className="ltr num font-semibold text-ink">{fmtChange(s.change)}</span> {KG}
                <span className="text-ink-3">מאז {dateShort(s.previous.date)}</span>
              </span>
            ) : (
              <span className="text-ink-3">השקילה הראשונה — בשקילה הבאה יופיע השינוי</span>
            )}
            {rate !== null && trend.length >= 5 && (
              <span className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-surface-2 px-3 text-ink-2" data-testid="weight-trend-rate">
                <TrendingUp className={`size-4 ${rate < 0 ? '-scale-y-100' : ''}`} aria-hidden />
                <span className="ltr num font-semibold text-ink">{fmtChange(rate)}</span> {KG} בשבוע
              </span>
            )}
          </div>
          <CreatineNow date={s.latest.date} kg={s.latest.kg} />
        </section>
      ) : (
        <section aria-label="עוד אין שקילות" className="flex flex-col items-center gap-2 pt-6 pb-6 text-center">
          <span className="grid size-14 place-items-center rounded-full bg-surface-2 text-2xl" aria-hidden>
            ⚖️
          </span>
          <p className="text-lg font-semibold">עוד אין שקילות</p>
          <p className="max-w-xs text-[15px] leading-relaxed text-ink-3">שקילה פעם בשבוע, באותו יום ובאותה שעה.</p>
        </section>
      )}

      {/* 2 — add a weigh-in */}
      <QuickEntry latest={s.latest} />
      <SaveStatus />

      {/* 3 — the picture */}
      {points.length > 0 && (
        <section aria-label="מגמת משקל" className="mt-6">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">גרף</h2>
            <div className="w-[15.5rem] shrink-0">
              <Segmented<WeightRange>
                label="טווח"
                size="sm"
                value={range}
                onChange={setRange}
                options={[
                  { value: '1m', label: 'חודש' },
                  { value: '3m', label: <span className="whitespace-nowrap">3 חודשים</span> },
                  { value: 'all', label: 'הכל' },
                ]}
              />
            </div>
          </div>
          <WeightChart points={points} trend={trend} range={range} today={today} />
          {trend.length >= 3 && (
            <p className="mt-1 flex items-center gap-4 text-xs text-ink-3" aria-hidden>
              <span className="inline-flex items-center gap-1.5"><span className="h-[3px] w-5 rounded-full bg-ink" /> מגמה</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-[2px] w-5 rounded-full bg-ink/35" /> שקילות</span>
            </p>
          )}
        </section>
      )}

      {/* 4 — the weigh-ins (tap to fix) */}
      {list.length > 0 && (
        <section aria-label="שקילות" className="mt-6">
          <h2 className="mb-1 text-lg font-semibold">שקילות</h2>
          <ul className="flex flex-col">
            {visible.map((w, i) => {
              const prev = newestFirst[i + 1]
              const d = prev ? Math.round((w.weight_kg - prev.weight_kg) * 100) / 100 : null
              return (
                <li key={w.date}>
                  <button
                    type="button"
                    onClick={() => setEditing(w)}
                    className="pressable -mx-2 flex min-h-13 w-[calc(100%+1rem)] items-center gap-3 rounded-2xl px-2 py-2 text-start hover:bg-surface-2"
                    aria-label={`${dateLong(w.date)}: ${fmtKg(w.weight_kg)} ${KG}${w.dirty ? '. לא נשמר בחשבון עדיין' : ''}. לעריכה`}
                  >
                    <span className="min-w-0 flex-1 text-[15px]">
                      {dateLong(w.date)}
                      {w.dirty && (
                        <span className="ms-2 text-xs text-warn" data-testid="weight-unsynced">
                          לא נשמר בחשבון עדיין
                        </span>
                      )}
                    </span>
                    {d !== null && <span className="ltr num text-sm text-ink-3">{fmtChange(d)}</span>}
                    <span className="num w-16 shrink-0 text-end font-semibold">{fmtKg(w.weight_kg)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
          {!showAll && newestFirst.length > visible.length && (
            <button type="button" onClick={() => setShowAll(true)} className="pressable mt-1 min-h-11 rounded-xl px-2 text-sm font-medium text-ink-2">
              כל השקילות ({newestFirst.length})
            </button>
          )}
        </section>
      )}

      {/* 5 — the deeper checks, closed until asked for */}
      <section aria-label="ניתוח מתקדם" className="mt-6">
        <h2 className="mb-2 text-lg font-semibold">ניתוח מתקדם</h2>
        <div className="card overflow-hidden">
          {points.length > 1 && (
            <More icon="⚖️" title="מאזן מול המשקל" hint="האם הקלוריות שרשמת מתאימות לשינוי במשקל">
              <BalanceVsScale points={points} />
            </More>
          )}
          {trend.length >= 3 && (
            <More icon="🔥" title="כמה אני שורף בפועל" hint="לפי האוכל והמשקל, לא לפי הערכה">
              <MeasuredExpenditureCard trend={trend} />
            </More>
          )}
          <More icon="💊" title="קריאטין" hint="מים שהקריאטין מוסיף למשקל">
            <CreatineField today={today} />
          </More>
        </div>
      </section>

      <EditWeightSheet entry={editing} onClose={() => setEditing(null)} today={today} />
    </div>
  )
}

/** A row that opens in place: title + one line of what's inside. */
function More({ icon, title, hint, children }: { icon: string; title: string; hint: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div className="border-t border-line first:border-t-0">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className="pressable flex min-h-14 w-full items-center gap-3 px-4 py-3 text-start">
        <span className="text-xl" aria-hidden>{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{title}</span>
          <span className="block text-sm text-ink-3">{hint}</span>
        </span>
        <ChevronDown className={`size-5 shrink-0 text-ink-3 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && (
        <div id={id} className="px-4 pb-4">
          {children}
        </div>
      )}
    </div>
  )
}

// ── energy balance between two chosen weigh-ins ───────────────────────────────

/** longest window that is summed (days) */
const MAX_COMPARE_DAYS = 180

/**
 * Pick two weigh-ins → what the logged days between them add up to, next to what the scale says,
 * and whether the two agree. Same daily numbers as the rest of the app (no separate formula); the
 * window is exactly the days between the weigh-ins. Defaults to the last two weigh-ins.
 */
function BalanceVsScale({ points }: { points: WeightPoint[] }) {
  const [fromSel, setFrom] = useState<string | null>(null)
  const [toSel, setTo] = useState<string | null>(null)
  const dates = points.map((p) => p.date)
  const to = toSel && dates.includes(toSel) && dates.indexOf(toSel) > 0 ? toSel : dates.at(-1)!
  const fromOk = fromSel && dates.includes(fromSel) && fromSel < to
  // by default the latest weigh-in at least a week before (else the one just before)
  const weekBefore = dates.filter((d) => d < to && dayNum(to) - dayNum(d) >= 7).at(-1)
  const from = fromOk ? fromSel : (weekBefore ?? dates[Math.max(0, dates.indexOf(to) - 1)])
  const previous = points.find((p) => p.date === from)!
  const latest = points.find((p) => p.date === to)!
  const id = useId()
  const option = (p: WeightPoint) => (
    <option key={p.date} value={p.date}>
      {dateShort(p.date)} · {fmtKg(p.kg)} {KG}
    </option>
  )
  const select = 'min-h-11 w-full rounded-xl bg-surface-2 px-3 text-[15px] outline-none focus:ring-2 focus:ring-info'
  return (
    <section aria-label="מאזן מול המשקל">
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-sm text-ink-2" htmlFor={`${id}-from`}>
          משקילה
          <select
            id={`${id}-from`}
            value={from}
            onChange={(e) => {
              const v = e.target.value
              setFrom(v)
              // keep the later weigh-in after the earlier one
              if (v >= to) setTo(dates[dates.indexOf(v) + 1] ?? null)
            }}
            className={select}
          >
            {points.slice(0, -1).map(option)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm text-ink-2" htmlFor={`${id}-to`}>
          עד שקילה
          <select id={`${id}-to`} value={to} onChange={(e) => setTo(e.target.value)} className={select}>
            {points.filter((p) => p.date > from).map(option)}
          </select>
        </label>
      </div>
      <BalanceResult previous={previous} latest={latest} points={points} />
    </section>
  )
}

function BalanceResult({ previous, latest, points }: { previous: WeightPoint; latest: WeightPoint; points: WeightPoint[] }) {
  const food = useStore((st) => st.food)
  const exercise = useStore((st) => st.exercise)
  const health = useStore((st) => st.health)
  const settings = useStore((st) => st.settings)
  const weights = useStore((st) => st.weights)
  const n = dayNum(latest.date) - dayNum(previous.date)
  const r = useMemo(() => {
    if (n < 1 || n > MAX_COMPARE_DAYS) return null
    const routine = routineContextOf(settings, Object.values(exercise))
    const days = Array.from({ length: n }, (_, i) => {
      const date = addDays(previous.date, i)
      return summarizeDay({
        date,
        food: foodForDate({ food }, date),
        exercises: exercisesForDate({ exercise }, date),
        steps: health[date]?.steps ?? 0,
        health: health[date],
        profile: settings.profile,
        proteinTarget: settings.proteinTarget,
        target: targetOn(settings, date),
        routine,
        weights,
      })
    })
    return balanceBetweenWeighins({ previous, latest, days })
  }, [food, exercise, health, settings, weights, previous, latest, n])
  const box = 'mt-3 rounded-2xl bg-surface-2 px-3.5 py-3 text-sm leading-relaxed text-ink-2'
  if (n > MAX_COMPARE_DAYS) {
    return (
      <p className={box} data-testid="weighin-balance">
        עד {MAX_COMPARE_DAYS} ימים בין השקילות — בחר טווח קצר יותר.
      </p>
    )
  }
  if (!r) return null
  // LTR-isolated so the range reads from → to inside Hebrew text (not "2.10–29.9")
  const range = `\u2066${dateShort(r.from)}–${dateShort(r.through)}\u2069`
  if (r.missingFood.length) {
    return (
      <p className={box} data-testid="weighin-balance">
        בין השקילות ({range}) חסר רישום אוכל ב-{r.missingFood.length} מתוך {r.days} ימים — אין מספיק נתונים להשוואה למאזן הקלורי.
        {r.missingFood.length <= 5 && ` חסר: ${r.missingFood.map(dateShort).join(', ')}.`} אפשר לבחור שקילות אחרות.
      </p>
    )
  }
  // creatine water gained (or lost) between the two weigh-ins — not fat, so not in the calories
  const water = Math.round((creatineWaterKg(settings.creatine, latest.date, latest.kg) - creatineWaterKg(settings.creatine, previous.date, previous.kg)) * 100) / 100
  const v = balanceVerdict(r, water)
  const sign = (kg: number) => (kg > 0 ? '+' : kg < 0 ? '−' : '')
  // the words follow what the scale actually did: "went up more" ≠ "went down less"
  const offTitle =
    v.kind === 'heavier'
      ? r.measuredKg > 0
        ? 'המשקל עלה יותר מהצפוי'
        : 'המשקל ירד פחות מהצפוי'
      : r.measuredKg < 0
        ? 'המשקל ירד יותר מהצפוי'
        : 'המשקל עלה פחות מהצפוי'
  // an end of the range sitting on a one-day water swing (e.g. the morning after a big meal)
  const swing = (['latest', 'previous'] as const)
    .map((k) => ({ k, p: k === 'latest' ? latest : previous, s: weighinSwing(points, (k === 'latest' ? latest : previous).date) }))
    .find((x) => x.s && (v.kind === 'heavier' ? (x.k === 'latest' ? x.s.change > 0 : x.s.change < 0) : v.kind === 'lighter' ? (x.k === 'latest' ? x.s.change < 0 : x.s.change > 0) : false))
  const swingText = swing?.s
    ? `השקילה של ${dateShort(swing.p.date)} (${fmtKg(swing.p.kg)}) ${swing.s.change > 0 ? 'גבוהה' : 'נמוכה'} ב-${kgFmt.format(Math.abs(swing.s.change))} ק״ג מזו של ${dateShort(swing.s.date)} — קפיצה של יום היא כמעט תמיד מים (ארוחה גדולה או מלוחה, פחמימות), לא שומן. בחר שקילה אחרת או בדוק שוב בעוד כמה ימים.`
    : null
  const shortRange = r.days < 14
  return (
    <div className={box} data-testid="weighin-balance">
      <p>
        {range} · {r.days} ימים: {r.deficit >= 0 ? 'גירעון' : 'עודף'} מצטבר של <b className="num">{fmt(Math.abs(r.deficit))}</b> קק״ל (ממוצע{' '}
        <span className="num">{fmt(Math.abs(r.deficit) / r.days)}</span> ליום)
      </p>
      <p className="mt-1">
        לפי החישוב: <b className="ltr num inline-block">{sign(r.predictedKg)}{kgFmt.format(Math.abs(r.predictedKg))}</b> ק״ג · במשקל בפועל:{' '}
        <b className="ltr num inline-block">{fmtChange(r.measuredKg)}</b> ק״ג
      </p>
      {Math.abs(water) >= 0.05 && (
        <p className="mt-1" data-testid="weighin-creatine">
          💧 מים מקריאטין בטווח הזה: <b className="ltr num inline-block">{sign(water)}{kgFmt.format(Math.abs(water))}</b> ק״ג (הערכה) → צפוי במשקל:{' '}
          <b className="ltr num inline-block">{sign(r.predictedKg + water)}{kgFmt.format(Math.abs(Math.round((r.predictedKg + water) * 100) / 100))}</b> ק״ג
        </p>
      )}
      <p className={`mt-2 font-semibold ${v.kind === 'match' ? 'text-good' : v.kind === 'short' ? 'text-ink-2' : 'text-warn'}`} data-testid="weighin-verdict">
        {v.kind === 'implausible'
          ? 'שינוי חריג במשקל — כנראה טעות הקלדה'
          : v.kind === 'short'
            ? 'טווח קצר מדי להשוואה'
            : v.kind === 'match'
              ? '✓ מתאים למשקל'
              : swingText || shortRange
                ? `${offTitle} — כנראה מים`
                : offTitle}
      </p>
      <p className="text-ink-2">
        {v.kind === 'implausible'
          ? `${fmtChange(r.measuredKg)} ק״ג ב-${r.days} ${r.days === 1 ? 'יום' : 'ימים'} — הגוף לא משתנה כל כך מהר. בדוק את השקילות (אפשר לתקן ברשימה למטה).`
          : v.kind === 'short'
            ? `בפחות משבוע המשקל זז בעיקר ממים ומתכולת מעיים. בחר שקילות עם שבוע לפחות ביניהן.`
            : v.kind === 'match'
          ? `הפער ${kgFmt.format(Math.abs(v.gapKg))} ק״ג — בתוך התנודה הרגילה של המשקל (±${kgFmt.format(SCALE_NOISE_KG)}).`
          : swingText
            ? swingText
            : shortRange
              ? `בפחות משבועיים הסבר סביר יותר הוא מים. אם הפער חוזר גם בטווח ארוך, ${v.kind === 'heavier' ? `ייתכן שהשריפה מוערכת ביתר או שחסר ברישום — בערך ${fmt(v.kcalPerDay)} קק״ל ליום` : `ייתכן שאתה שורף בערך ${fmt(v.kcalPerDay)} קק״ל ליום יותר מהחישוב`}.`
              : v.kind === 'heavier'
                ? `כדי להסביר את הפער: השריפה מוערכת ביתר, או שחסר ברישום — בערך ${fmt(v.kcalPerDay)} קק״ל ליום. או מים / מלח (בדוק שוב בשקילה הבאה).`
                : `ייתכן שאתה שורף בערך ${fmt(v.kcalPerDay)} קק״ל ליום יותר מהחישוב — או שזו ירידת מים.`}
      </p>
      <p className="mt-1 text-xs text-ink-3">
        לפי ~{fmt(KCAL_PER_KG_FAT)} קק״ל לק״ג שומן. המשקל זז גם עם מים, גליקוגן ותכולת מעיים — שקילה בודדת יכולה לסטות בחצי ק״ג.
        {shortRange && !swingText && v.kind === 'match' && ' בטווח של פחות משבועיים ההשוואה גסה; טווח ארוך יותר אמין יותר.'}
        {r.estimatedBurn.length > 0 && ` ב-${r.estimatedBurn.length} ימים השריפה היא הערכה (בלי Apple Health).`}
      </p>
    </div>
  )
}

// ── expenditure measured from the scale ───────────────────────────────────────

/**
 * What the body actually burned, from the food logged and the trend weight (MacroFactor-style),
 * next to what the app calculated for the same days — the most direct check of the numbers.
 */
function MeasuredExpenditureCard({ trend }: { trend: TrendPoint[] }) {
  const food = useStore((st) => st.food)
  const exercise = useStore((st) => st.exercise)
  const health = useStore((st) => st.health)
  const settings = useStore((st) => st.settings)
  const weights = useStore((st) => st.weights)
  const last = trend.at(-1)!
  const m = useMemo(() => {
    const routine = routineContextOf(settings, Object.values(exercise))
    const days = Array.from({ length: 28 }, (_, i) => {
      const date = addDays(last.date, -(28 - i))
      const d = summarizeDay({
        date,
        food: foodForDate({ food }, date),
        exercises: exercisesForDate({ exercise }, date),
        steps: health[date]?.steps ?? 0,
        health: health[date],
        profile: settings.profile,
        proteinTarget: settings.proteinTarget,
        target: targetOn(settings, date),
        routine,
        weights,
      })
      return { date, eaten: d.eaten, burned: d.burned, hasFood: d.hasFood }
    })
    return measuredExpenditure({ trend, days, creatine: settings.creatine })
  }, [food, exercise, health, settings, weights, trend, last.date])

  return (
    <section aria-label="הוצאה לפי המשקל" data-testid="measured-expenditure">
      {m ? (
        <div className="rounded-2xl bg-surface-2 px-3.5 py-3 text-sm leading-relaxed text-ink-2">
          <p>
            לפי מה שאכלת ב-{m.days} הימים האחרונים ({`\u2066${dateShort(m.from)}–${dateShort(m.through)}\u2069`}) ומגמת המשקל, הגוף שרף בערך{' '}
            <b className="num text-ink">{fmt(m.expenditure)}</b> קק״ל ליום <span className="ltr num inline-block">(±{fmt(m.plusMinus)})</span>.
          </p>
          <p className="mt-1">
            החישוב של מאזן לאותם ימים: <b className="num text-ink">{fmt(m.appBurn)}</b> ·{' '}
            {Math.abs(m.appBurn - m.expenditure) <= m.plusMinus
              ? 'מתאים ✓'
              : m.appBurn > m.expenditure
                ? `גבוה ב-${fmt(m.appBurn - m.expenditure)}`
                : `נמוך ב-${fmt(m.expenditure - m.appBurn)}`}
          </p>
          <p className="mt-1 text-xs text-ink-3">
            ממוצע אכילה {fmt(m.avgIntake)} · שינוי במגמה בלי מים מקריאטין <span className="ltr num inline-block">{fmtChange(m.tissueKg)}</span> ק״ג
            {Math.abs(m.waterKg) >= 0.05 ? ` (מים מקריאטין ${m.waterKg > 0 ? '+' : '−'}${kgFmt.format(Math.abs(m.waterKg))})` : ''}. זו מדידה עקיפה — היא מתחדדת ככל
            שיש יותר ימים ושקילות; פער קבוע מהחישוב של מאזן מרמז על הערכת שריפה או רישום אוכל לא מדויקים.
          </p>
        </div>
      ) : (
        <p className="text-sm text-ink-3">
          אחרי {14} ימים רצופים עם רישום אוכל ושקילות כל כמה ימים, יופיע כאן כמה הגוף שלך שורף בפועל — לפי המשקל, לא לפי הערכה.
        </p>
      )}
    </section>
  )
}

// ── creatine ──────────────────────────────────────────────────────────────────

/** Under the current weight: how much of it is creatine water right now. */
function CreatineNow({ date, kg }: { date: string; kg: number }) {
  const creatine = useStore((st) => st.settings.creatine)
  const water = creatineWaterKg(creatine, date, kg)
  if (water < 0.05) return null
  return (
    <p className="mt-1 text-sm text-ink-3" data-testid="weight-creatine-now">
      💧 כולל ~<span className="num">{kgFmt.format(water)}</span> ק״ג מים מקריאטין (לא שומן)
    </p>
  )
}

/**
 * Creatine on/off: when it was started (and how), what it does to the scale right now, and when the
 * extra water is complete. Saved with the profile (synced).
 */
function CreatineField({ today }: { today: string }) {
  const settings = useStore((st) => st.settings)
  const c = isValidCreatine(settings.creatine) ? settings.creatine : null
  const [editing, setEditing] = useState(false)
  const [start, setStart] = useState(c?.start ?? today)
  const [loading, setLoading] = useState(c?.loading ?? false)
  const [breaks, setBreaks] = useState<CreatineBreak[]>(c?.breaks ?? [])
  const bodyKg = settings.profile?.weightKg ?? 60
  const draft: Creatine = {
    start,
    ...(loading ? { loading: true } : {}),
    ...(breaks.length ? { breaks: [...breaks].sort((a, b) => a.from.localeCompare(b.from)) } : {}),
    ...(c?.stop && c.stop >= start ? { stop: c.stop } : {}),
  }
  const draftOk = isValidCreatine(draft)
  const dateInput = 'min-h-11 w-full rounded-xl bg-surface-2 px-3 text-[15px] outline-none focus:ring-2 focus:ring-info'
  const save = (next: Creatine | null) => {
    updateSettings({ creatine: next })
    void pushProfile()
    setEditing(false)
    haptic(12)
  }
  const box = ''

  if (editing) {
    return (
      <section aria-label="קריאטין" className={box} data-testid="creatine">
        <label className=" flex flex-col gap-1 text-sm text-ink-2">
          התחלתי ב-
          <input
            type="date"
            value={start}
            max={today}
            onChange={(e) => e.target.value && setStart(e.target.value)}
            className="min-h-11 rounded-xl bg-surface-2 px-3 text-[15px] outline-none focus:ring-2 focus:ring-info"
          />
        </label>
        <div className="mt-3">
          <Segmented<'daily' | 'loading'>
            label="מינון"
            size="sm"
            value={loading ? 'loading' : 'daily'}
            onChange={(v) => setLoading(v === 'loading')}
            options={[
              { value: 'daily', label: '3–5 ג׳ ביום' },
              { value: 'loading', label: 'העמסה (~20 ג׳)' },
            ]}
          />
        </div>
        <div className="mt-4" data-testid="creatine-breaks">
          <p className="text-sm text-ink-2">הפסקות (ימים שלא לקחתי)</p>
          {breaks.map((b, i) => (
            <div key={i} className="mt-2 flex items-end gap-2">
              <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-ink-3">
                מ-
                <input type="date" value={b.from} min={start} max={today} aria-label={`הפסקה ${i + 1} — מתאריך`}
                  onChange={(e) => e.target.value && setBreaks(breaks.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)))} className={dateInput} />
              </label>
              <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-ink-3">
                עד (כולל)
                <input type="date" value={b.to} min={start} max={today} aria-label={`הפסקה ${i + 1} — עד תאריך`}
                  onChange={(e) => e.target.value && setBreaks(breaks.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))} className={dateInput} />
              </label>
              <button type="button" onClick={() => setBreaks(breaks.filter((_, j) => j !== i))} aria-label={`מחק הפסקה ${i + 1}`} className="pressable grid size-11 shrink-0 place-items-center rounded-xl text-ink-3">
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
          <button type="button" onClick={() => setBreaks([...breaks, { from: addDays(today, -7) > start ? addDays(today, -7) : addDays(start, 1), to: addDays(today, -1) }])}
            className="pressable mt-2 min-h-10 rounded-full bg-surface-2 px-3 text-sm font-medium">
            + הוסף הפסקה
          </button>
          {!draftOk && <p className="mt-2 text-xs text-warn" role="alert">ההפסקות צריכות להיות אחרי תאריך ההתחלה, בלי חפיפה, ו״עד״ אחרי ״מ-״.</p>}
        </div>
        <div className="mt-3 flex gap-2">
          <PrimaryButton className="flex-1" disabled={!draftOk} onClick={() => save(draft)}>
            שמירה
          </PrimaryButton>
          <GhostButton onClick={() => setEditing(false)}>ביטול</GhostButton>
        </div>
      </section>
    )
  }

  if (!c) {
    return (
      <section aria-label="קריאטין" className={`${box} flex items-center gap-3`} data-testid="creatine">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">לוקח קריאטין?</p>
          <p className="text-xs text-ink-3">הוא מוסיף לשרירים ~{kgFmt.format(creatineFullKg(bodyKg))} ק״ג מים בשבועות הראשונים — האתר יראה את זה במשקל ובהשוואה לקלוריות.</p>
        </div>
        <button type="button" onClick={() => setEditing(true)} className="pressable min-h-10 shrink-0 rounded-full bg-surface-2 px-3 text-sm font-medium">
          סמן התחלה
        </button>
      </section>
    )
  }

  const water = creatineWaterKg(c, today, bodyKg)
  const full = creatineFullKg(bodyKg)
  const progress = creatineProgress(c, today)
  const fullBy = creatineFullBy(c, today)
  const stopped = !!c.stop && c.stop < today
  const lastBreak = c.breaks?.at(-1)
  return (
    <section aria-label="קריאטין" className={box} data-testid="creatine">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-ink-2">
            {stopped ? `\u2066${dateShort(c.start)}–${dateShort(c.stop!)}\u2069` : `מ-${dateShort(c.start)}`} · {c.loading ? 'העמסה ואז תחזוקה' : '3–5 ג׳ ביום'}
          </p>
          {lastBreak && (
            <p className="text-xs text-ink-3" data-testid="creatine-break">
              הפסקה {`\u2066${dateShort(lastBreak.from)}–${dateShort(lastBreak.to)}\u2069`}
              {(c.breaks?.length ?? 0) > 1 ? ` (ועוד ${(c.breaks?.length ?? 1) - 1})` : ''}
            </p>
          )}
        </div>
        <button type="button" onClick={() => { setStart(c.start); setLoading(!!c.loading); setBreaks(c.breaks ?? []); setEditing(true) }} className="pressable min-h-9 shrink-0 rounded-xl px-2 text-sm text-ink-3">
          עריכה
        </button>
      </div>
      <div className="mt-3">
        <div className="flex items-baseline justify-between text-sm">
          <span className="text-ink-2">מים בשריר עכשיו (הערכה)</span>
          <span>
            <b className="num">~{kgFmt.format(water)}</b> <span className="text-ink-3">/ {kgFmt.format(full)} ק״ג</span>
          </span>
        </div>
        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} aria-label="מים מקריאטין">
          <div className="h-full rounded-full bg-info" style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-ink-3" data-testid="creatine-note">
          {stopped
            ? 'אחרי ההפסקה המים יוצאים בהדרגה תוך ~4 שבועות — המשקל ירד בלי קשר לקלוריות.'
            : !fullBy
              ? 'הגיע למלוא ההשפעה — מעכשיו הקריאטין כבר לא מזיז את המשקל.'
              : `המשקל עולה בהדרגה עד בערך ${dateShort(fullBy)} (מים, לא שומן) — ואז נשאר יציב.`}{' '}
          הטווח משתנה מאדם לאדם (±50%). ההשוואה לקלוריות כבר מורידה את זה.
        </p>
      </div>
      <div className="mt-3 flex gap-2">
        {!c.stop && (
          <button type="button" onClick={() => save({ ...c, stop: today })} className="pressable min-h-10 rounded-full bg-surface-2 px-3 text-sm font-medium">
            הפסקתי היום
          </button>
        )}
        {c.stop && (
          <button type="button" onClick={() => save(resumeCreatine(c, today))} className="pressable min-h-10 rounded-full bg-surface-2 px-3 text-sm font-medium">
            חזרתי לקחת
          </button>
        )}
        <button type="button" onClick={() => save(null)} className="pressable min-h-10 rounded-full px-3 text-sm text-ink-3">
          הסרה
        </button>
      </div>
    </section>
  )
}

// ── quick entry ─────────────────────────────────────────────────────────────

function QuickEntry({ latest }: { latest: WeightPoint | null }) {
  const weights = useStore((s) => s.weights)
  // read on every render (typing re-renders), so an app left open past midnight logs the new day
  const today = toDateKey(new Date())
  const [text, setText] = useState('')
  // the day follows "today" (also past midnight with the app left open) unless one was picked
  const [picked, setPicked] = useState<string | null>(null)
  const date = picked && picked <= today ? picked : today
  const [touched, setTouched] = useState(false)
  const busy = useSaveState().kind === 'saving'
  const id = useId()
  const kg = parseKg(text)
  const existing = weights[date] && !weights[date].deleted ? weights[date] : null
  const invalid = touched && text.trim() !== '' && kg === null
  const jump = kg === null ? null : implausibleJump(toPoints(weightList({ weights })), date, kg)
  // a jump like 59.95 → 70.0 is asked about once before it is saved
  const [confirmed, setConfirmed] = useState<string | null>(null)
  const needsConfirm = jump !== null && confirmed !== `${date}:${kg}`

  function save() {
    setTouched(true)
    if (kg === null || busy) return
    if (needsConfirm) {
      setConfirmed(`${date}:${kg}`)
      return
    }
    const before = existing ? { ...existing } : null
    const day = date
    saveWeight(day, kg)
    haptic(18)
    setText('')
    setTouched(false)
    setPicked(null)
    void commitWeights(before ? `עודכן · ${fmtKg(kg)} ${KG}` : `נשמר · ${fmtKg(kg)} ${KG}`, () => {
      if (before) saveWeight(before.date, before.weight_kg)
      else deleteWeight(day)
      void commitWeights(before ? `הוחזר · ${fmtKg(before.weight_kg)} ${KG}` : 'השקילה בוטלה')
    })
  }

  return (
    <form
      className="card flex flex-col gap-3 p-4"
      aria-label="שקילה חדשה"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <div className="flex items-end gap-2">
        <label htmlFor={id} className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="text-sm font-medium text-ink-2">שקילה חדשה</span>
          <span className={`flex min-h-14 items-center rounded-2xl bg-surface-2 px-4 focus-within:ring-2 ${invalid ? 'ring-2 ring-surplus' : 'focus-within:ring-info'}`}>
            <input
              id={id}
              type="text"
              inputMode="decimal"
              enterKeyHint="done"
              autoComplete="off"
              placeholder={latest ? fmtKg(latest.kg) : '0.0'}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onBlur={() => setTouched(true)}
              aria-invalid={invalid}
              aria-describedby={`${id}-hint`}
              className="num ltr w-full min-w-0 bg-transparent text-end text-2xl font-semibold outline-none placeholder:text-ink-3/50"
            />
            <span className="shrink-0 ps-2 text-ink-3">{KG}</span>
          </span>
        </label>
        <PrimaryButton type="submit" className="min-w-24 px-5" disabled={kg === null || busy}>
          {busy ? 'שומר…' : jump && !needsConfirm ? 'שמור בכל זאת' : existing ? 'עדכן' : 'שמור'}
        </PrimaryButton>
      </div>
      {jump && (
        <p className="text-sm text-warn" role="alert" data-testid="weight-jump">
          <span className="ltr num inline-block">{fmtChange(jump.change)}</span> ק״ג מ-{dateShort(jump.date)} ({fmtKg(jump.kg)}) — טעות הקלדה?
          {!needsConfirm && ' אם זה נכון, לחץ שוב לשמירה.'}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-3" id={`${id}-hint`}>
        <DateChip value={date} max={today} onChange={(d) => setPicked(d === today ? null : d)} />
        {invalid ? (
          <span className="text-surplus">משקל בין 20 ל-400 ק״ג</span>
        ) : existing ? (
          <span>כבר יש שקילה ביום הזה ({fmtKg(existing.weight_kg)}) — השמירה תעדכן אותה</span>
        ) : null}
      </div>
    </form>
  )
}

/** A compact date button over a native date picker (iOS / Android wheel). */
function DateChip({ value, max, onChange }: { value: string; max: string; onChange: (v: string) => void }) {
  const today = toDateKey(new Date())
  return (
    <label className="pressable relative inline-flex min-h-9 cursor-pointer items-center rounded-full bg-surface-2 px-3 font-medium text-ink-2">
      <span>{value === today ? 'היום' : dateShort(value)}</span>
      <input
        type="date"
        aria-label="תאריך השקילה"
        value={value}
        max={max}
        onChange={(e) => e.target.value && onChange(e.target.value > max ? max : e.target.value)}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      />
    </label>
  )
}

// ── edit / delete ───────────────────────────────────────────────────────────

function EditWeightSheet({ entry, onClose, today }: { entry: WeightEntry | null; onClose: () => void; today: string }) {
  const weights = useStore((s) => s.weights)
  const [text, setText] = useState('')
  const [date, setDate] = useState(today)
  const id = useId()
  useEffect(() => {
    if (entry) {
      setText(fmtKg(entry.weight_kg).replace(',', '.'))
      setDate(entry.date)
    }
  }, [entry])
  const kg = parseKg(text)
  const clash = entry && date !== entry.date && weights[date] && !weights[date].deleted ? weights[date] : null
  const others = toPoints(weightList({ weights })).filter((p) => p.date !== entry?.date)
  const jump = kg === null ? null : implausibleJump(others, date, kg)
  const [confirmed, setConfirmed] = useState<string | null>(null)
  const needsConfirm = jump !== null && confirmed !== `${date}:${kg}`

  function save() {
    if (!entry || kg === null) return
    if (needsConfirm) {
      setConfirmed(`${date}:${kg}`)
      return
    }
    saveWeight(date, kg, entry.date)
    haptic(18)
    onClose()
    void commitWeights(`עודכן · ${fmtKg(kg)} ${KG}`)
  }
  function remove() {
    if (!entry) return
    const day = entry.date
    deleteWeight(day)
    onClose()
    void commitWeights('השקילה נמחקה', () => {
      restoreWeight(day)
      void commitWeights('השקילה הוחזרה')
    })
  }

  return (
    <Sheet
      open={entry !== null}
      onClose={onClose}
      title="עריכת שקילה"
      footer={
        <div className="flex gap-2">
          <PrimaryButton className="flex-1" onClick={save} disabled={kg === null}>
            {jump && !needsConfirm ? 'שמור בכל זאת' : 'שמירה'}
          </PrimaryButton>
          <GhostButton onClick={remove} aria-label="מחיקת השקילה" className="min-h-14 px-4 text-surplus">
            <Trash2 className="size-5" />
          </GhostButton>
        </div>
      }
    >
      <div className="flex flex-col gap-4 pt-2 pb-2">
        <label htmlFor={id} className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-ink-2">משקל</span>
          <span className="flex min-h-14 items-center rounded-2xl bg-surface-2 px-4 focus-within:ring-2 focus-within:ring-info">
            <input
              id={id}
              type="text"
              inputMode="decimal"
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="num ltr w-full min-w-0 bg-transparent text-end text-2xl font-semibold outline-none"
            />
            <span className="shrink-0 ps-2 text-ink-3">{KG}</span>
          </span>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-ink-2">תאריך</span>
          <input
            type="date"
            value={date}
            max={today}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className="min-h-14 rounded-2xl bg-surface-2 px-4 text-lg outline-none focus:ring-2 focus:ring-info"
          />
        </label>
        {clash && <p className="text-sm text-warn">ביום הזה כבר יש שקילה ({fmtKg(clash.weight_kg)} {KG}) — היא תוחלף.</p>}
        {jump && (
          <p className="text-sm text-warn" role="alert">
            <span className="ltr num inline-block">{fmtChange(jump.change)}</span> ק״ג מ-{dateShort(jump.date)} ({fmtKg(jump.kg)}) — טעות הקלדה?
            {!needsConfirm && ' אם זה נכון, לחץ שוב לשמירה.'}
          </p>
        )}
      </div>
    </Sheet>
  )
}

// ── chart ───────────────────────────────────────────────────────────────────

/**
 * One line, measured points only, honest axis (≥ 4 kg visible, round-kg gridlines).
 * Time runs right → left like the rest of the app (RTL): the newest weigh-in is on the left.
 */
function WeightChart({ points, trend, range, today }: { points: WeightPoint[]; trend: TrendPoint[]; range: WeightRange; today: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(340)
  const [active, setActive] = useState<number | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useEffect(() => setActive(null), [range])

  const shown = inRange(points, range, today)
  const H = 210
  const padT = 12
  const padB = 26
  const padR = 34 // kg labels (start side in RTL)
  const padL = 10
  const { from, to } = xAxis(shown.length ? shown : points, range, today)
  const { lo, hi, ticks } = yAxis(shown.map((p) => p.kg))
  const innerW = w - padL - padR
  const x = (date: string) => padL + ((to - dayNum(date)) / Math.max(1, to - from)) * innerW
  const y = (kg: number) => padT + ((hi - kg) / (hi - lo || 1)) * (H - padT - padB)
  const px = shown.map((p) => ({ x: x(p.date), y: y(p.kg) })).sort((a, b) => a.x - b.x)
  const line = smoothPath(px)
  // the smoothed trend over the same weigh-ins (drawn only with enough of them to mean something)
  const shownDates = new Set(shown.map((p) => p.date))
  const trendShown = trend.filter((t) => shownDates.has(t.date))
  const tpx = trendShown.length >= 3 ? trendShown.map((t) => ({ x: x(t.date), y: y(t.trend) })).sort((a, b) => a.x - b.x) : []
  const xTicks = [0, 1, 2, 3].map((i) => Math.round(from + ((to - from) * i) / 3))
  const dateOf = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10)
  const first = shown[0]
  const last = shown.at(-1)
  const creatine = useStore((st) => st.settings.creatine)
  const cStart = isValidCreatine(creatine) && dayNum(creatine.start) >= from && dayNum(creatine.start) <= to ? creatine.start : null
  const label = first && last ? `גרף משקל: ${fmtKg(first.kg)} ק״ג ב-${dateShort(first.date)}, ${fmtKg(last.kg)} ק״ג ב-${dateShort(last.date)}` : 'אין שקילות בטווח הזה'

  return (
    <div ref={ref} className="relative w-full select-none" data-testid="weight-chart">
      <svg width={w} height={H} role="img" aria-label={label} className="block overflow-visible" direction="ltr">
        <defs>
          <linearGradient id="wfill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--ink)" stopOpacity="0.08" />
            <stop offset="1" stopColor="var(--ink)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={w - padR} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth={1} />
            <text x={w - 2} y={y(t) + 4} fontSize={11} fill="var(--ink-3)" textAnchor="end">
              {t}
            </text>
          </g>
        ))}
        {xTicks.map((n, i) => (
          <text key={i} x={x(dateOf(n))} y={H - 6} fontSize={11} fill="var(--ink-3)" textAnchor={i === 0 ? 'end' : i === 3 ? 'start' : 'middle'}>
            {dateShort(dateOf(n))}
          </text>
        ))}
        {cStart && (
          <g data-testid="chart-creatine">
            <line x1={x(cStart)} x2={x(cStart)} y1={padT} y2={H - padB} stroke="var(--info)" strokeWidth={1.5} strokeDasharray="3 3" />
            <text x={x(cStart) + 4} y={padT + 8} fontSize={11} fill="var(--info)" textAnchor="start">
              קריאטין
            </text>
          </g>
        )}
        {px.length > 1 && <path d={`${line}L${px.at(-1)!.x},${H - padB}L${px[0].x},${H - padB}Z`} fill="url(#wfill)" />}
        {px.length > 1 && (
          <path d={line} fill="none" stroke="var(--ink)" strokeOpacity={tpx.length ? 0.35 : 1} strokeWidth={tpx.length ? 1.5 : 2.25} strokeLinecap="round" strokeLinejoin="round" />
        )}
        {tpx.length > 1 && <path d={smoothPath(tpx)} fill="none" stroke="var(--ink)" strokeWidth={2.75} strokeLinecap="round" strokeLinejoin="round" data-testid="chart-trend" />}
        {shown.map((p, i) => {
          const newest = i === shown.length - 1
          // dots only while they have room (≥ 9 px apart); the newest weigh-in is always marked
          if (!newest && active !== i && innerW / Math.max(1, shown.length - 1) < 9) return null
          return (
            <circle
              key={p.date}
              cx={x(p.date)}
              cy={y(p.kg)}
              r={newest || active === i ? 5 : 3.25}
              fill={newest || active === i ? 'var(--ink)' : 'var(--surface)'}
              stroke="var(--ink)"
              strokeWidth={2}
            />
          )
        })}
        {/* tap targets: the nearest weigh-in */}
        {shown.map((p, i) => (
          <rect
            key={`t-${p.date}`}
            x={x(p.date) - 18}
            y={0}
            width={36}
            height={H - padB}
            fill="transparent"
            onClick={() => setActive(active === i ? null : i)}
            onMouseEnter={() => setActive(i)}
            onMouseLeave={() => setActive(null)}
          >
            <title>{`${dateShort(p.date)}: ${fmtKg(p.kg)} ק״ג`}</title>
          </rect>
        ))}
      </svg>
      {!shown.length && <p className="absolute inset-x-0 top-1/3 text-center text-sm text-ink-3">אין שקילות בטווח הזה</p>}
      {active !== null && shown[active] && (
        <div
          className="pointer-events-none absolute z-10 flex -translate-x-1/2 -translate-y-full flex-col items-center rounded-xl bg-ink px-3 py-1.5 text-xs whitespace-nowrap text-inverse shadow-[var(--shadow-2)]"
          style={{ left: Math.min(w - 50, Math.max(50, x(shown[active].date))), top: y(shown[active].kg) - 10 }}
        >
          <b className="num text-sm">{fmtKg(shown[active].kg)} ק״ג</b>
          <span className="opacity-70">{dateShort(shown[active].date)}</span>
          {trendShown.length >= 3 && trend.find((t) => t.date === shown[active].date) && (
            <span className="opacity-70">מגמה {kgFmt.format(trend.find((t) => t.date === shown[active].date)!.trend)}</span>
          )}
          {creatineWaterKg(creatine, shown[active].date, shown[active].kg) >= 0.05 && (
            <span className="opacity-70">כולל ~{kgFmt.format(creatineWaterKg(creatine, shown[active].date, shown[active].kg))} מים מקריאטין</span>
          )}
        </div>
      )}
    </div>
  )
}
