import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useStore, foodForDate, exercisesForDate } from '../../data/store'
import { summarizeDay, type DaySummary } from '../../domain/day'
import { addDays, bandLabel, isDayFinal, toDateKey, type DeficitTarget } from '../../domain/goal'
import { periodSpans, periodsIn, PHASE_NAME, targetOn } from '../../domain/goalPeriods'
import { routineContextOf } from '../../domain/routine'
import type { WeightEntry } from '../../data/types'
import { Segmented } from '../primitives'
import { dateLong, dateShort, fmt, fmtBalance, KCAL, weekdayShort } from '../format'
import { STATUS_STYLE } from './Today'

type Range = '7' | '30' | 'phase'

/** longest stretch the "שלב" view shows (a phase that started long ago) */
const MAX_PHASE_DAYS = 120

export function History({ onOpenDay, switcher }: { onOpenDay: (date: string) => void; switcher?: ReactNode }) {
  const [range, setRange] = useState<Range>('7')
  const food = useStore((s) => s.food)
  const exercise = useStore((s) => s.exercise)
  const health = useStore((s) => s.health)
  const settings = useStore((s) => s.settings)
  const weights = useStore((s) => s.weights)
  const today = toDateKey(new Date())

  const spans = useMemo(() => periodSpans(settings), [settings])
  const current = spans[spans.length - 1]
  // "שלב": the current phase from its first day (when there is an earlier phase to tell it from)
  const phaseDays = spans.length > 1 ? Math.min(MAX_PHASE_DAYS, Math.max(1, daysBetween(current.start, today) + 1)) : null
  const length = range === 'phase' ? (phaseDays ?? 30) : Number(range)
  const first = addDays(today, -(length - 1))

  const routine = useMemo(() => routineContextOf(settings, Object.values(exercise)), [settings, exercise])
  const days: DaySummary[] = useMemo(() => {
    const st = { food, exercise }
    return Array.from({ length }, (_, i) => {
      const date = addDays(first, i)
      return summarizeDay({
        date,
        food: foodForDate(st, date),
        exercises: exercisesForDate(st, date),
        steps: health[date]?.steps ?? 0,
        health: health[date],
        profile: settings.profile,
        proteinTarget: settings.proteinTarget,
        // each day is judged by the target of its own phase (a cut day by the cut's deficit, …)
        target: targetOn(settings, date),
        routine,
        weights,
      })
    })
  }, [food, exercise, health, settings, length, first, routine, weights])

  // the phases in this range, newest first — each one's numbers apart from the others
  const periods = periodsIn(settings, first, today)
  const groups = periods.map((p) => ({ period: p, days: days.filter((d) => d.date >= p.from && d.date <= p.to) }))
  const split = groups.length > 1
  const targetHint = split ? 'הפס הירוק = היעד של כל שלב' : `הפס הירוק = היעד שלך (${bandLabel(current.band)})`
  const logged = days.filter((d) => d.hasFood)
  const boundaries = periods.slice(0, -1).map((p) => p.from)

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-36 lg:px-8">
      {switcher && <div className="safe-top mx-auto max-w-xl pb-3">{switcher}</div>}
      <header className={`${switcher ? '' : 'safe-top '}flex items-center justify-between gap-3 pb-4`}>
        <h1 className="text-[28px] leading-tight font-bold tracking-tight">היסטוריה</h1>
        <div className={phaseDays ? 'w-60' : 'w-44'}>
          <Segmented<Range>
            label="טווח"
            size="sm"
            value={range === 'phase' && !phaseDays ? '30' : range}
            onChange={setRange}
            options={[
              { value: '7', label: 'שבוע' },
              { value: '30', label: 'חודש' },
              ...(phaseDays ? [{ value: 'phase' as const, label: 'השלב' }] : []),
            ]}
          />
        </div>
      </header>

      <div className="flex flex-col gap-4">
        {groups.map(({ period, days: ds }) => (
          <section key={period.start} aria-label={split || phaseDays ? `${PHASE_NAME[period.phase]} — סטטיסטיקה` : 'סטטיסטיקה'} data-testid="phase-stats" data-phase={period.phase}>
            {(split || phaseDays) && (
              <h2 className="mb-2 flex flex-wrap items-baseline gap-x-2 text-base font-semibold">
                {PHASE_NAME[period.phase]}
                <span className="text-sm font-normal text-ink-3">
                  {phaseRange(period, today)} · {bandLabel(period.band)} {KCAL}
                </span>
              </h2>
            )}
            <StatGrid days={ds} band={period.band} weights={weights} from={period.from} to={period.to} />
          </section>
        ))}
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <ChartCard title="מאזן יומי" subtitle={`נכנסו פחות נשרפו · ${targetHint}`}>
          <BarChart
            days={days}
            value={(d) => (d.hasFood && d.burn ? d.eaten - d.burned : null)}
            color={(d) => (d.goal ? STATUS_STYLE[d.goal.status].color : 'var(--ink-3)')}
            band={(d) => [-d.target.max, -d.target.min]}
            boundaries={boundaries}
            minDomain={[-500, 200]}
            format={(v) => fmtBalance(-v)}
            tooltip={(d) => (
              <>
                <b>{fmtBalance(d.goal!.deficit)} {KCAL}</b>
                <span>נכנסו {fmt(d.eaten)} · נשרפו {fmt(d.burned)}</span>
                <span>{d.goal!.title}</span>
              </>
            )}
            onSelect={onOpenDay}
          />
        </ChartCard>

        <ChartCard title="חלבון" subtitle={`גרם ליום · קו = יעד ${settings.proteinTarget} ג׳`}>
          <BarChart
            days={days}
            boundaries={boundaries}
            value={(d) => (d.hasFood ? d.protein : null)}
            color={() => 'var(--protein)'}
            refLine={{ value: settings.proteinTarget, label: String(settings.proteinTarget) }}
            minDomain={[0, settings.proteinTarget * 1.2]}
            format={(v) => `${fmt(v)}`}
            tooltip={(d) => (
              <>
                <b>{fmt(d.protein)} ג׳ חלבון</b>
                <span>{d.proteinMet ? '✓ היעד הושג' : `חסרו ${fmt(d.proteinTarget - d.protein)} ג׳`}</span>
              </>
            )}
            onSelect={onOpenDay}
          />
        </ChartCard>

        <ChartCard title="צעדים" subtitle="ליום">
          <BarChart
            days={days}
            boundaries={boundaries}
            value={(d) => (d.steps > 0 ? d.steps : null)}
            color={() => 'var(--ink-2)'}
            minDomain={[0, 8000]}
            format={(v) => fmt(v)}
            tooltip={(d) => <b>{fmt(d.steps)} צעדים</b>}
            onSelect={onOpenDay}
          />
        </ChartCard>

        <section className="card p-2" aria-label="ימים">
          <h2 className="px-3 pt-3 pb-1 text-lg font-semibold">ימים</h2>
          {logged.length === 0 ? (
            <p className="px-3 pb-4 text-ink-3">עוד אין נתונים בטווח הזה.</p>
          ) : (
            <ul>
              {[...logged].reverse().map((d) => {
                const st = STATUS_STYLE[d.goal?.status ?? 'empty']
                const Icon = st.icon
                // newest first: the first day listed of each phase gets the phase's name above it
                const phase = split ? groups.find((g) => d.date >= g.period.from && d.date <= g.period.to) : undefined
                const firstOfPhase = phase && phase.days.filter((x) => x.hasFood).at(-1)?.date === d.date
                return (
                  <li key={d.date}>
                    {firstOfPhase && <p className="px-3 pt-3 pb-1 text-sm font-semibold text-ink-3" data-testid="phase-divider">{PHASE_NAME[phase.period.phase]} · {bandLabel(phase.period.band)}</p>}
                    <button type="button" onClick={() => onOpenDay(d.date)} className="pressable flex min-h-14 w-full items-center gap-3 rounded-2xl px-3 py-2 text-start hover:bg-surface-2">
                      <span className="grid size-9 shrink-0 place-items-center rounded-full" style={{ background: st.soft, color: st.color }}>
                        <Icon className="size-4" strokeWidth={2.6} aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{d.date === today ? 'היום' : dateLong(d.date)}</span>
                        <span className="block text-sm text-ink-3">
                          {fmt(d.eaten)} / {fmt(d.burned)} · חלבון {fmt(d.protein)} ג׳{d.steps ? ` · ${fmt(d.steps)} צעדים` : ''}
                        </span>
                      </span>
                      <span className="ltr num shrink-0 font-semibold">{d.goal ? fmtBalance(d.goal.deficit) : ''}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

/** The numbers of one phase (or of the whole range when there is one phase). */
function StatGrid({ days, band, weights, from, to }: { days: DaySummary[]; band: DeficitTarget; weights: Record<string, WeightEntry>; from: string; to: string }) {
  const logged = days.filter((d) => d.hasFood)
  const finished = logged.filter((d) => isDayFinal(d.date))
  const inTarget = finished.filter((d) => d.goal?.status === 'success').length
  const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null)
  const avgBalance = avg(finished.map((d) => d.eaten - d.burned))
  // a day still being logged (today before the evening) would pull the averages down
  const proteinBase = finished.length ? finished : logged
  const avgProtein = avg(proteinBase.map((d) => d.protein))
  const proteinDays = proteinBase.filter((d) => d.proteinMet).length
  const stepDays = days.filter((d) => d.steps > 0)
  const avgSteps = avg(stepDays.map((d) => d.steps))
  const w = weightChange(weights, from, to)
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <Stat label="ימים ביעד" value={finished.length ? `${inTarget}/${finished.length}` : '—'} hint={bandLabel(band)} />
      {/* only finished days count (today is still going on) — say how many, so it can be compared */}
      <Stat label="מאזן ממוצע" value={avgBalance === null ? '—' : fmtBalance(-avgBalance)} hint={finished.length ? `${KCAL} · ${finished.length} ימים מלאים` : KCAL} ltr />
      <Stat label="חלבון ממוצע" value={avgProtein === null ? '—' : `${fmt(avgProtein)} ג׳`} hint={proteinBase.length ? `ביעד ${proteinDays}/${proteinBase.length} ימים` : ''} />
      <Stat label="צעדים ממוצע" value={avgSteps === null ? '—' : fmt(avgSteps)} hint="ליום" />
      <Stat
        label="שינוי במשקל"
        value={w ? `${w.kg > 0 ? '+' : w.kg < 0 ? '−' : ''}${Math.abs(w.kg).toFixed(1)} ק״ג` : '—'}
        hint={w ? `${w.count} שקילות · ${dateShort(w.first)}–${dateShort(w.last)}` : 'צריך שתי שקילות בשלב'}
        ltr={!!w}
      />
    </div>
  )
}

/** First to last weigh-in within the days (null with fewer than two). */
function weightChange(weights: Record<string, WeightEntry>, from: string, to: string): { kg: number; count: number; first: string; last: string } | null {
  const inside = Object.values(weights)
    .filter((w) => !w.deleted && w.date >= from && w.date <= to)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  if (inside.length < 2) return null
  const a = inside[0]
  const b = inside[inside.length - 1]
  if (a.date === b.date) return null
  return { kg: Math.round((b.weight_kg - a.weight_kg) * 10) / 10, count: inside.length, first: a.date, last: b.date }
}

/** "2.12–היום", "עד 1.12", "5.11–1.12" */
function phaseRange(p: { start: string; end: string | null; from: string; to: string }, today: string): string {
  const end = p.end === null || p.to === today ? 'היום' : dateShort(p.to)
  if (p.start.startsWith('0000')) return p.end === null ? '' : `עד ${dateShort(p.end)}`
  return `\u2066${dateShort(p.start)}–${end}\u2069`
}

function daysBetween(a: string, b: string): number {
  const t = (k: string) => Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10)))
  return Math.round((t(b) - t(a)) / 86_400_000)
}

function Stat({ label, value, hint, ltr }: { label: string; value: string; hint?: string; ltr?: boolean }) {
  return (
    <div className="card px-4 py-3.5">
      <p className="text-sm text-ink-3">{label}</p>
      <p className={`mt-0.5 text-2xl font-semibold tracking-tight ${ltr ? 'ltr text-end' : ''}`}>{value}</p>
      {hint && <p className="text-xs text-ink-3">{hint}</p>}
    </div>
  )
}

function ChartCard({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <section className="card p-4" aria-label={title}>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mb-3 text-sm text-ink-3">{subtitle}</p>
      {children}
    </section>
  )
}

/**
 * Minimal SVG column chart. Single series → no legend (the card title names it).
 * Time runs right→left (RTL): today is the left-most column.
 * Status colours always come with text in the tooltip and the day list.
 */
function BarChart({
  days,
  value,
  color,
  band,
  boundaries,
  refLine,
  minDomain,
  format,
  tooltip,
  onSelect,
}: {
  days: DaySummary[]
  value: (d: DaySummary) => number | null
  color: (d: DaySummary) => string
  /** the target band of each day (it changes where a phase changes) */
  band?: (d: DaySummary) => [number, number]
  /** first days of a new phase: a dashed line before them */
  boundaries?: string[]
  refLine?: { value: number; label: string }
  minDomain: [number, number]
  format: (v: number) => string
  tooltip: (d: DaySummary) => ReactNode
  onSelect: (date: string) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(320)
  const [hover, setHover] = useState<number | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const H = 150
  const padTop = 14
  const padBottom = 22
  const vals = days.map(value)
  const nums = vals.filter((v): v is number => v !== null)
  const bands = band ? days.map(band) : []
  let lo = Math.min(minDomain[0], ...nums, ...bands.map((b) => b[0]), refLine?.value ?? Infinity)
  let hi = Math.max(minDomain[1], ...nums, ...bands.map((b) => b[1]), refLine?.value ?? -Infinity)
  lo = Math.min(lo, 0)
  hi = Math.max(hi, 0)
  const span = hi - lo || 1
  const y = (v: number) => padTop + ((hi - v) / span) * (H - padTop - padBottom)
  const n = days.length
  const slot = w / n
  const barW = Math.min(24, Math.max(4, slot * 0.6))
  // RTL: index 0 (oldest) on the right
  const cx = (i: number) => w - (i + 0.5) * slot
  const today = toDateKey(new Date())
  const labelEvery = n > 10 ? 5 : 1

  return (
    <div ref={ref} className="relative w-full select-none">
      <svg width={w} height={H} role="img" aria-label="תרשים עמודות לפי יום" className="block overflow-visible" direction="ltr">
        {bands.map((b, i) => (
          // one slot per day, so the band steps where the phase changes
          <rect key={`band-${i}`} x={cx(i) - slot / 2} width={slot} y={y(b[1])} height={Math.max(1, y(b[0]) - y(b[1]))} fill="var(--good)" opacity={0.12} />
        ))}
        {boundaries?.map((date) => {
          const i = days.findIndex((d) => d.date === date)
          if (i <= 0) return null
          const x = cx(i) + slot / 2
          return <line key={`b-${date}`} x1={x} x2={x} y1={padTop - 8} y2={H - padBottom} stroke="var(--ink-3)" strokeWidth={1} strokeDasharray="3 3" data-testid="phase-boundary" />
        })}
        <line x1={0} x2={w} y1={y(0)} y2={y(0)} stroke="var(--line)" strokeWidth={1} />
        {refLine && (
          <>
            <line x1={0} x2={w} y1={y(refLine.value)} y2={y(refLine.value)} stroke="var(--ink-3)" strokeWidth={1} />
            <text x={w - 2} y={y(refLine.value) - 4} fontSize={11} fill="var(--ink-3)" textAnchor="end">
              {refLine.label}
            </text>
          </>
        )}
        {days.map((d, i) => {
          const v = vals[i]
          const x = cx(i)
          const isHover = hover === i
          return (
            <g key={d.date}>
              {v !== null ? (
                (() => {
                  const y0 = y(0)
                  const y1 = y(v)
                  const top = Math.min(y0, y1)
                  const h = Math.max(2, Math.abs(y1 - y0))
                  const r = Math.min(4, barW / 2, h)
                  // rounded data-end, square at the baseline
                  const up = v >= 0
                  const path = up
                    ? `M${x - barW / 2},${y0} V${top + r} Q${x - barW / 2},${top} ${x - barW / 2 + r},${top} H${x + barW / 2 - r} Q${x + barW / 2},${top} ${x + barW / 2},${top + r} V${y0} Z`
                    : `M${x - barW / 2},${y0} V${top + h - r} Q${x - barW / 2},${top + h} ${x - barW / 2 + r},${top + h} H${x + barW / 2 - r} Q${x + barW / 2},${top + h} ${x + barW / 2},${top + h - r} V${y0} Z`
                  return <path d={path} fill={color(d)} opacity={d.date === today && !isDayFinal(d.date) ? 0.45 : hover === null || isHover ? 1 : 0.55} style={{ transition: 'opacity 150ms' }} />
                })()
              ) : (
                <circle cx={x} cy={y(0)} r={1.5} fill="var(--ink-3)" opacity={0.5} />
              )}
              {(i % labelEvery === (n - 1) % labelEvery || n <= 10) && (
                <text x={x} y={H - 6} fontSize={11} textAnchor="middle" fill={d.date === today ? 'var(--ink)' : 'var(--ink-3)'} fontWeight={d.date === today ? 600 : 400}>
                  {n <= 10 ? weekdayShort(d.date) : dateShort(d.date)}
                </text>
              )}
              <rect
                x={x - slot / 2}
                width={slot}
                y={0}
                height={H}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onClick={() => (v !== null ? (hover === i ? onSelect(d.date) : setHover(i)) : onSelect(d.date))}
                style={{ cursor: 'pointer' }}
              >
                <title>{v !== null ? `${dateShort(d.date)}: ${format(v)}` : dateShort(d.date)}</title>
              </rect>
            </g>
          )
        })}
      </svg>
      {hover !== null && vals[hover] !== null && (
        <div
          className="pointer-events-none absolute -top-2 z-10 flex -translate-x-1/2 -translate-y-full flex-col gap-0.5 rounded-xl bg-ink px-3 py-2 text-xs whitespace-nowrap text-inverse shadow-[var(--shadow-2)]"
          style={{ left: Math.min(w - 70, Math.max(70, cx(hover))) }}
        >
          <span className="opacity-70">{dateLong(days[hover].date)}</span>
          {tooltip(days[hover])}
        </div>
      )}
    </div>
  )
}
