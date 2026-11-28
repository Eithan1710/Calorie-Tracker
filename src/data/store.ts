import { useSyncExternalStore } from 'react'
import { getAll, putMany, clearAll, dbNameFor, dropDatabase, LEGACY_DB, selectDatabase } from './idb'
import { DEFAULT_SETTINGS, type Exercise, type FoodEntry, type HealthDay, type PlanItem, type PlanWorkout, type Settings, type WeightEntry } from './types'
import { entryFromPlan, exerciseFromPlan, isEaten, isWorkoutDone } from '../domain/plan'

/**
 * Local-first store. Everything renders from memory; IndexedDB persists
 * records, localStorage persists the tiny settings object (synchronous, so
 * the first paint already knows the profile). The sync engine (sync.ts)
 * pushes `dirty` records to Supabase when configured and online.
 *
 * Each account has its own IndexedDB database and settings key, so accounts
 * sharing a device are isolated locally as well (the server enforces it with
 * RLS). Local mode (no backend configured) uses the original unsuffixed keys.
 */

export interface State {
  ready: boolean
  /** the signed-in account, or null in local mode */
  userId: string | null
  settings: Settings
  food: Record<string, FoodEntry>
  exercise: Record<string, Exercise>
  health: Record<string, HealthDay>
  /** body weight by date */
  weights: Record<string, WeightEntry>
  /** the meal planner's items by id — never part of the actual totals */
  plan: Record<string, PlanItem>
  /** the planner's workouts by id — only in the expected burn until done */
  planWorkouts: Record<string, PlanWorkout>
}

const LEGACY_SETTINGS_KEY = 'maazan:settings'
const settingsKeyFor = (userId: string | null) => (userId ? `maazan:settings:${userId}` : LEGACY_SETTINGS_KEY)
let settingsKey = LEGACY_SETTINGS_KEY

function readSettings(key: string): Settings | null {
  try {
    const raw = localStorage.getItem(key)
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) }
  } catch {
    /* private mode etc. */
  }
  return null
}

function loadSettings(key: string): Settings {
  return readSettings(key) ?? { ...DEFAULT_SETTINGS }
}

let state: State = { ready: false, userId: null, settings: { ...DEFAULT_SETTINGS }, food: {}, exercise: {}, health: {}, weights: {}, plan: {}, planWorkouts: {} }
const listeners = new Set<() => void>()
const changeHooks = new Set<() => void>()

function emit() {
  for (const l of listeners) l()
}

export function getState(): State {
  return state
}

export function subscribe(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Called after any local data change (used by sync to schedule a push). */
export function onLocalChange(fn: () => void): () => void {
  changeHooks.add(fn)
  return () => changeHooks.delete(fn)
}

function localChanged() {
  for (const h of changeHooks) h()
}

/** Ask the sync engine to push soon (e.g. a photo was queued for upload). */
export function notifyLocalChange() {
  localChanged()
}

export function useStore<T>(selector: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state), () => selector(state))
}

const byId = <T extends { id: string }>(arr: T[]) => Object.fromEntries(arr.map((x) => [x.id, x]))

/** Load the local copy for an account (or local mode when userId is null). */
export async function initStore(userId: string | null = null): Promise<void> {
  settingsKey = settingsKeyFor(userId)
  selectDatabase(dbNameFor(userId))
  // render settings immediately; records follow from IndexedDB
  state = { ready: false, userId, settings: loadSettings(settingsKey), food: {}, exercise: {}, health: {}, weights: {}, plan: {}, planWorkouts: {} }
  emit()
  const [food, exercise, health, weights, plan, planWorkouts] = await Promise.all([
    getAll<FoodEntry>('food'),
    getAll<Exercise>('exercise'),
    getAll<HealthDay>('health'),
    getAll<WeightEntry>('weights'),
    getAll<PlanItem>('plan'),
    getAll<PlanWorkout>('planWorkouts'),
  ])
  if (state.userId !== userId) return // account switched meanwhile
  state = {
    ...state,
    ready: true,
    food: byId(food),
    exercise: byId(exercise),
    health: Object.fromEntries(health.map((h) => [h.date, h])),
    weights: Object.fromEntries(weights.map((w) => [w.date, w])),
    plan: byId(plan),
    planWorkouts: byId(planWorkouts),
  }
  emit()
}

/** Forget the in-memory account (logout). */
export function resetStore() {
  state = { ready: false, userId: null, settings: { ...DEFAULT_SETTINGS }, food: {}, exercise: {}, health: {}, weights: {}, plan: {}, planWorkouts: {} }
  settingsKey = LEGACY_SETTINGS_KEY
  selectDatabase(LEGACY_DB)
  emit()
}

/** True when the account's local copy has changes the server hasn't received. */
export function hasUnsyncedChanges(s: State = state): boolean {
  return [...Object.values(s.food), ...Object.values(s.exercise), ...Object.values(s.health), ...Object.values(s.weights), ...Object.values(s.plan), ...Object.values(s.planWorkouts)].some((r) => r.dirty)
}

/** Delete an account's local copy from this device (after logout, once everything is synced). */
export async function dropLocalAccount(userId: string) {
  await dropDatabase(dbNameFor(userId))
  try {
    localStorage.removeItem(settingsKeyFor(userId))
  } catch {
    /* ignore */
  }
}

// ── one-time import of data saved before accounts existed ─────────────────

const LEGACY_DECIDED_KEY = 'maazan:legacy-decided'

export interface LegacySummary {
  food: number
  exercise: number
  days: number
  hasProfile: boolean
}

/** Data from the single-owner era still on this device, if the user hasn't decided about it yet. */
export async function legacyDataSummary(): Promise<LegacySummary | null> {
  try {
    if (localStorage.getItem(LEGACY_DECIDED_KEY)) return null
  } catch {
    return null
  }
  const [food, exercise, health] = await Promise.all([
    getAll<FoodEntry>('food', LEGACY_DB),
    getAll<Exercise>('exercise', LEGACY_DB),
    getAll<HealthDay>('health', LEGACY_DB),
  ])
  const legacySettings = readSettings(LEGACY_SETTINGS_KEY)
  const summary = {
    food: food.filter((f) => !f.deleted).length,
    exercise: exercise.filter((e) => !e.deleted).length,
    days: health.length,
    hasProfile: Boolean(legacySettings?.profile),
  }
  if (!summary.food && !summary.exercise && !summary.days && !summary.hasProfile) return null
  return summary
}

export function decideLegacy() {
  try {
    localStorage.setItem(LEGACY_DECIDED_KEY, new Date().toISOString())
  } catch {
    /* ignore */
  }
}

/** Copy the pre-account data into the signed-in account (marked dirty so it syncs). */
export async function importLegacyData(): Promise<number> {
  const [food, exercise, health] = await Promise.all([
    getAll<FoodEntry>('food', LEGACY_DB),
    getAll<Exercise>('exercise', LEGACY_DB),
    getAll<HealthDay>('health', LEGACY_DB),
  ])
  const t = now()
  const f = food.map((r) => ({ ...r, updated_at: t, dirty: true }))
  const e = exercise.map((r) => ({ ...r, updated_at: t, dirty: true }))
  // keep the newer copy of a day's steps if the account already has one
  const h = health.filter((r) => !state.health[r.date] || state.health[r.date].updated_at < r.updated_at).map((r) => ({ ...r, dirty: true }))
  await Promise.all([putMany('food', f), putMany('exercise', e), putMany('health', h)])
  state = {
    ...state,
    food: { ...state.food, ...byId(f) },
    exercise: { ...state.exercise, ...byId(e) },
    health: { ...state.health, ...Object.fromEntries(h.map((r) => [r.date, r])) },
  }
  const legacySettings = readSettings(LEGACY_SETTINGS_KEY)
  if (legacySettings?.profile && !state.settings.profile) {
    updateSettings({ profile: legacySettings.profile, proteinTarget: legacySettings.proteinTarget, profileUpdatedAt: t })
  }
  decideLegacy()
  emit()
  localChanged()
  return f.length + e.length + h.length
}

const now = () => new Date().toISOString()

// ── settings ──────────────────────────────────────────────────────────────

export function updateSettings(patch: Partial<Settings>) {
  state = { ...state, settings: { ...state.settings, ...patch } }
  try {
    localStorage.setItem(settingsKey, JSON.stringify(state.settings))
  } catch {
    /* ignore */
  }
  emit()
}

// ── food ──────────────────────────────────────────────────────────────────

export function upsertFood(entry: FoodEntry, opts: { fromServer?: boolean } = {}) {
  const rec: FoodEntry = opts.fromServer ? { ...entry, dirty: false } : { ...entry, updated_at: now(), dirty: true }
  state = { ...state, food: { ...state.food, [rec.id]: rec } }
  emit()
  void putMany('food', [rec])
  if (!opts.fromServer) localChanged()
}

export function deleteFood(id: string) {
  const cur = state.food[id]
  if (!cur) return
  upsertFood({ ...cur, deleted: true })
}

export function restoreFood(id: string) {
  const cur = state.food[id]
  if (!cur) return
  upsertFood({ ...cur, deleted: false })
}

// ── meal planner ──────────────────────────────────────────────────────────

export function upsertPlan(item: PlanItem, opts: { fromServer?: boolean } = {}) {
  const rec: PlanItem = opts.fromServer ? { ...item, dirty: false } : { ...item, updated_at: now(), dirty: true }
  state = { ...state, plan: { ...state.plan, [rec.id]: rec } }
  emit()
  void putMany('plan', [rec])
  if (!opts.fromServer) localChanged()
}

/** Remove from the plan. What was already eaten stays in the food log. */
export function deletePlan(id: string) {
  const cur = state.plan[id]
  if (cur) upsertPlan({ ...cur, deleted: true })
}

/**
 * "אכלתי": logs the planned item into the food log under the plan item's own id. Idempotent — when
 * the entry is already there and live nothing changes; when it was deleted from the log it's restored.
 * Returns false when there's nothing to do (already eaten / not found).
 */
export function markPlanEaten(id: string): boolean {
  const p = state.plan[id]
  const entry = state.food[id]
  // already in this device's food log (a second tap, a retry): nothing to add
  if (!p || p.deleted || (entry && isEaten(p, state.food))) return false
  const ts = now()
  upsertFood(entryFromPlan(p, ts, state.food[id]))
  upsertPlan({ ...p, eaten_at: ts })
  return true
}

/** Undo "אכלתי": the entry leaves the food log (soft delete), the item is only planned again. */
export function unmarkPlanEaten(id: string) {
  const p = state.plan[id]
  if (!p) return
  if (state.food[id] && !state.food[id].deleted) deleteFood(id)
  upsertPlan({ ...p, eaten_at: null })
}

export function upsertPlanWorkout(w: PlanWorkout, opts: { fromServer?: boolean } = {}) {
  const rec: PlanWorkout = opts.fromServer ? { ...w, dirty: false } : { ...w, updated_at: now(), dirty: true }
  state = { ...state, planWorkouts: { ...state.planWorkouts, [rec.id]: rec } }
  emit()
  void putMany('planWorkouts', [rec])
  if (!opts.fromServer) localChanged()
}

export function deletePlanWorkout(id: string) {
  const cur = state.planWorkouts[id]
  if (cur) upsertPlanWorkout({ ...cur, deleted: true })
}

/** "עשיתי": logs the planned workout under its own id (idempotent, like markPlanEaten). */
export function markPlanWorkoutDone(id: string): boolean {
  const w = state.planWorkouts[id]
  const ex = state.exercise[id]
  if (!w || w.deleted || (ex && isWorkoutDone(w, state.exercise))) return false
  const ts = now()
  upsertExercise(exerciseFromPlan(w, ts, ex))
  upsertPlanWorkout({ ...w, done_at: ts })
  return true
}

export function unmarkPlanWorkoutDone(id: string) {
  const w = state.planWorkouts[id]
  if (!w) return
  if (state.exercise[id] && !state.exercise[id].deleted) deleteExercise(id)
  upsertPlanWorkout({ ...w, done_at: null })
}

// ── exercise ──────────────────────────────────────────────────────────────

export function upsertExercise(ex: Exercise, opts: { fromServer?: boolean } = {}) {
  const rec: Exercise = opts.fromServer ? { ...ex, dirty: false } : { ...ex, updated_at: now(), dirty: true }
  state = { ...state, exercise: { ...state.exercise, [rec.id]: rec } }
  emit()
  void putMany('exercise', [rec])
  if (!opts.fromServer) localChanged()
}

export function deleteExercise(id: string) {
  const cur = state.exercise[id]
  if (cur) upsertExercise({ ...cur, deleted: true })
}

// ── health ────────────────────────────────────────────────────────────────

export function setSteps(date: string, steps: number, source: HealthDay['source'], opts: { fromServer?: boolean; updatedAt?: string } = {}) {
  const rec: HealthDay = {
    ...state.health[date], // keep the day's Apple Health energy
    date,
    steps: Math.max(0, Math.round(steps)),
    source,
    updated_at: opts.updatedAt ?? now(),
    dirty: !opts.fromServer,
  }
  state = { ...state, health: { ...state.health, [date]: rec } }
  emit()
  void putMany('health', [rec])
  if (!opts.fromServer) localChanged()
}

/** A day's Apple Health row from the server (steps + energy snapshot). */
export function applyHealthRow(row: Omit<HealthDay, 'dirty'>) {
  const rec: HealthDay = { ...state.health[row.date], ...row, dirty: false }
  state = { ...state, health: { ...state.health, [row.date]: rec } }
  emit()
  void putMany('health', [rec])
}

// ── body weight ───────────────────────────────────────────────────────────

/** Live (not deleted) measurements, oldest first. */
export function weightList(s: Pick<State, 'weights'>): WeightEntry[] {
  return Object.values(s.weights)
    .filter((w) => !w.deleted)
    .sort((a, b) => a.date.localeCompare(b.date))
}

function putWeight(rec: WeightEntry, fromServer = false) {
  state = { ...state, weights: { ...state.weights, [rec.date]: rec } }
  emit()
  void putMany('weights', [rec])
  if (!fromServer) localChanged()
}

/** The newest measurement also becomes the weight used for the calorie estimates (BMR). */
function syncProfileWeight() {
  const latest = weightList(state).at(-1)
  const p = state.settings.profile
  if (!latest || !p || Math.abs(p.weightKg - latest.weight_kg) < 0.05) return
  if (latest.weight_kg < 35 || latest.weight_kg > 250) return // outside what the profile (BMR) accepts
  updateSettings({ profile: { ...p, weightKg: latest.weight_kg }, profileUpdatedAt: now() })
}

/**
 * Save a measurement. One per day: saving a day that already has one corrects it.
 * `previousDate` moves an entry to another day (the old day is removed).
 */
export function saveWeight(date: string, weightKg: number, previousDate?: string) {
  const t = now()
  const kg = Math.round(weightKg * 100) / 100 // the scale's 0.05 steps are kept (59.65 stays 59.65)
  if (previousDate && previousDate !== date && state.weights[previousDate] && !state.weights[previousDate].deleted) {
    putWeight({ ...state.weights[previousDate], deleted: true, updated_at: t, dirty: true })
  }
  const cur = state.weights[date]
  putWeight({ date, weight_kg: kg, created_at: cur && !cur.deleted ? cur.created_at : t, updated_at: t, deleted: false, dirty: true })
  syncProfileWeight()
}

export function deleteWeight(date: string) {
  const cur = state.weights[date]
  if (!cur || cur.deleted) return
  putWeight({ ...cur, deleted: true, updated_at: now(), dirty: true })
  syncProfileWeight()
}

export function restoreWeight(date: string) {
  const cur = state.weights[date]
  if (!cur || !cur.deleted) return
  putWeight({ ...cur, deleted: false, updated_at: now(), dirty: true })
  syncProfileWeight()
}

/**
 * A weight typed into the profile (onboarding / settings) is a measurement too: it goes into
 * the weight log as today's weigh-in, so the history and the calorie model never disagree.
 * Nothing is logged when it matches the latest weigh-in.
 */
export function logProfileWeight(kg: number) {
  if (!Number.isFinite(kg) || kg < 20 || kg > 400) return false
  const latest = weightList(state).at(-1)
  if (latest && Math.abs(latest.weight_kg - kg) < 0.05) return false
  const d = new Date()
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  saveWeight(today, kg)
  return true
}

/** A row from the server (newer than the local copy). */
export function applyWeightRow(rec: Omit<WeightEntry, 'dirty'>) {
  putWeight({ ...rec, dirty: false }, true)
}

/**
 * The server confirmed these records. Only the exact version that was sent becomes clean:
 * a record changed again while the request was in flight (a quick correction, an undo)
 * keeps its dirty flag, so the newer version is pushed next — never silently dropped.
 */
export function markClean(kind: 'food' | 'exercise' | 'health' | 'weights' | 'plan' | 'planWorkouts', sent: { key: string; updated_at: string }[]) {
  if (!sent.length) return
  const coll = { ...state[kind] } as Record<string, { dirty?: boolean; updated_at: string }>
  const changed: unknown[] = []
  for (const { key, updated_at } of sent) {
    const cur = coll[key]
    if (cur && cur.dirty && cur.updated_at === updated_at) {
      coll[key] = { ...cur, dirty: false }
      changed.push(coll[key])
    }
  }
  if (!changed.length) return
  state = { ...state, [kind]: coll }
  emit()
  void putMany(kind, changed)
}

/** Weights the server doesn't have (or has an older version of): push them again. */
export function markWeightsDirty(dates: string[]) {
  const recs = dates.map((d) => state.weights[d]).filter((w): w is WeightEntry => !!w && !w.dirty)
  if (!recs.length) return
  const next = { ...state.weights }
  for (const w of recs) next[w.date] = { ...w, dirty: true }
  state = { ...state, weights: next }
  emit()
  void putMany('weights', recs.map((w) => next[w.date]))
  localChanged()
}

export async function wipeLocalData() {
  await clearAll()
  state = { ...state, food: {}, exercise: {}, health: {}, weights: {}, plan: {}, planWorkouts: {} }
  emit()
}

// ── selectors ─────────────────────────────────────────────────────────────

export function foodForDate(s: Pick<State, 'food'>, date: string): FoodEntry[] {
  return Object.values(s.food)
    .filter((f) => f.date === date && !f.deleted)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
}

export function exercisesForDate(s: Pick<State, 'exercise'>, date: string): Exercise[] {
  return Object.values(s.exercise)
    .filter((e) => e.date === date && !e.deleted)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
}

/** Most recent distinct meals (by title) for one-tap re-logging. */
export function recentMeals(s: Pick<State, 'food'>, limit = 6): FoodEntry[] {
  const seen = new Set<string>()
  const out: FoodEntry[] = []
  const all = Object.values(s.food)
    .filter((f) => !f.deleted && f.status === 'ok')
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
  for (const f of all) {
    const k = f.title.trim()
    if (seen.has(k)) continue
    seen.add(k)
    out.push(f)
    if (out.length >= limit) break
  }
  return out
}
