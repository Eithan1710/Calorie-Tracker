import { expect, test, type Page } from '@playwright/test'
import { MockSupabase } from './mockSupabase'

/**
 * Accounts against a mocked Supabase (see mockSupabase.ts, which enforces
 * owner-only, members-only access like the real RLS policies). Runs on a dev server built
 * with VITE_SUPABASE_URL pointing at the mock.
 */

const hero = (page: Page) => page.getByRole('region', { name: 'מאזן קלורי' })
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

async function login(page: Page, username: string, password: string) {
  await page.getByLabel('שם משתמש').fill(username)
  await page.getByLabel('סיסמה', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'כניסה' }).click()
}

async function onboard(page: Page, weight: string) {
  await page.getByLabel('גיל').fill('32')
  await page.getByLabel('גובה').fill('178')
  await page.getByLabel('משקל').fill(weight)
  await page.getByRole('button', { name: 'בוא נתחיל' }).click()
  await expect(page.getByRole('heading', { name: 'היום' })).toBeVisible()
}

async function logout(page: Page) {
  await page.getByRole('button', { name: 'הגדרות' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'התנתקות' }).click()
  await expect(page.getByRole('button', { name: 'כניסה' })).toBeVisible()
}

async function logFood(page: Page, text: string) {
  await page.getByRole('button', { name: 'הוסף אוכל' }).first().click()
  await page.getByLabel('תיאור האוכל').fill(text)
  await page.getByRole('button', { name: 'חשב' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'אישור' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

// no uncaught exceptions or console errors in any scenario (network 4xx from mocked endpoints aside)
let consoleErrors: string[] = []
test.beforeEach(async ({ page }) => {
  consoleErrors = []
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) consoleErrors.push(m.text())
  })
})
test.afterEach(async () => {
  expect(consoleErrors).toEqual([])
})

let sb: MockSupabase

test.beforeEach(async ({ context, page }) => {
  sb = new MockSupabase()
  await sb.install(context)
  await page.clock.install({ time: new Date('2026-10-06T13:00:00+03:00') })
})

test('login screen is Hebrew, has no sign-up; wrong password gets a clear Hebrew error', async ({ page }) => {
  sb.addUser('זובקוב', 'רוקדסלסהטוב')
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.getByRole('button', { name: 'כניסה' })).toBeDisabled()
  await expect(page.getByText(/משתמש חדש|הרשמה|יצירת חשבון/)).toHaveCount(0)
  // what the app does, for a visitor without an account
  await expect(page.getByRole('list', { name: 'מה מאזן עושה' }).getByRole('listitem')).toHaveCount(4)
  await expect(page.getByText('בהזמנה בלבד')).toBeVisible()
  await page.screenshot({ path: 'docs/screenshots/accounts-login.png', fullPage: true })
  await login(page, 'זובקוב', 'wrong-pass')
  await expect(page.getByRole('alert')).toHaveText('שם משתמש או סיסמה שגויים.')
  await login(page, 'משתמש_לא_קיים', '123456')
  await expect(page.getByRole('alert')).toHaveText('שם משתמש או סיסמה שגויים.')
})

test('nothing is reachable without logging in', async ({ page }) => {
  sb.addUser('איתן', '123456')
  for (const path of ['/', '/?add=1', '/?steps=5000&date=2026-10-06']) {
    await page.goto(path)
    await expect(page.getByRole('button', { name: 'כניסה' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'מאזן קלורי' })).toHaveCount(0)
    await expect(page.getByRole('navigation', { name: 'ניווט ראשי' })).toHaveCount(0)
  }
  expect(sb.rows('mz_health_data')).toHaveLength(0)
})

test('an Auth account that is not a member is refused', async ({ page }) => {
  sb.addUser('זר', 'whatever1', { member: false })
  await page.goto('/')
  await login(page, 'זר', 'whatever1')
  await expect(page.getByRole('alert')).toHaveText('לחשבון הזה אין גישה למאזן.')
  await expect(page.getByRole('button', { name: 'כניסה' })).toBeVisible()
})

test('short passwords work; stays signed in after reload; logout', async ({ page }) => {
  sb.addUser('אמא', 'ליין')
  await page.goto('/')
  await login(page, 'אמא', 'ליין')
  await expect(page.getByRole('heading', { name: 'שלום, אמא' })).toBeVisible()
  await onboard(page, '62')
  await expect.poll(() => sb.rows('mz_profiles').length).toBe(1)
  expect(sb.rows('mz_profiles')[0].user_id).toBe(sb.users[0].id)
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain('ליין')

  await page.reload()
  await expect(page.getByRole('heading', { name: 'היום' })).toBeVisible()
  await logout(page)
  await page.reload()
  await expect(page.getByRole('button', { name: 'כניסה' })).toBeVisible()
})

test('two users on the same device see only their own data', async ({ page }) => {
  sb.addUser('איתן', '123456')
  sb.addUser('אמא', 'ליין')
  await page.goto('/')
  await login(page, 'איתן', '123456')
  await onboard(page, '82')
  await logFood(page, '2 פרוסות לחם')
  await expect(hero(page)).toContainText('158')
  await expect.poll(() => sb.rows('mz_food_entries').length).toBe(1)
  await logout(page)

  await login(page, 'אמא', 'ליין')
  // her own account: no profile, no food — nothing from the first user leaks in
  await onboard(page, '60')
  await expect(page.getByText('עוד לא נרשם כלום.')).toBeVisible()
  await logFood(page, '3 ביצים')
  await expect(hero(page)).toContainText('215')
  await logout(page)

  // back to the first user: their meal and their body weight (82 kg) are back
  await login(page, 'איתן', '123456')
  await expect(page.getByRole('region', { name: 'מה אכלתי' })).toContainText('לחם')
  await expect(page.getByRole('region', { name: 'מה אכלתי' })).not.toContainText('ביצים')
  await page.getByRole('button', { name: 'הגדרות' }).click()
  await expect(page.getByRole('dialog').getByLabel('משקל')).toHaveValue('82')

  const [a, b] = sb.users
  expect(String(sb.rows('mz_food_entries', a.id)[0].title)).toContain('לחם')
  expect(sb.rows('mz_food_entries', a.id)).toHaveLength(1)
  expect(sb.rows('mz_food_entries', b.id)).toHaveLength(1)
  expect(sb.rejectedWrites).toBe(0)
})

test('a new device pulls the profile and history from the account', async ({ page, browser }) => {
  sb.addUser('זובקוב', 'רוקדסלסהטוב')
  await page.goto('/')
  await login(page, 'זובקוב', 'רוקדסלסהטוב')
  await onboard(page, '90')
  await logFood(page, '2 פרוסות לחם')
  await expect.poll(() => sb.rows('mz_food_entries').length).toBe(1)

  // a fresh browser profile = another device
  const other = await browser.newContext()
  await sb.install(other)
  const p2 = await other.newPage()
  await p2.clock.install({ time: new Date('2026-10-06T13:00:00+03:00') })
  await p2.goto('/')
  await login(p2, 'זובקוב', 'רוקדסלסהטוב')
  await expect(p2.getByRole('heading', { name: 'היום' })).toBeVisible() // no onboarding: profile came from the server
  await expect(p2.getByRole('region', { name: 'מה אכלתי' })).toContainText('לחם')
  await other.close()
})

test('photo is uploaded into the user’s own folder and linked to the entry', async ({ page }) => {
  sb.addUser('איתן', '123456')
  await page.goto('/')
  await login(page, 'איתן', '123456')
  await onboard(page, '82')
  await page.getByRole('button', { name: 'הוסף אוכל' }).first().click()
  const d = page.getByRole('dialog')
  await d.getByTestId('food-photo-input').setInputFiles({ name: 'meal.png', mimeType: 'image/png', buffer: PNG })
  await expect(d.getByAltText('התמונה של הארוחה')).toBeVisible()
  await d.getByLabel('תיאור האוכל').fill('2 פרוסות לחם')
  await d.getByRole('button', { name: 'חשב' }).click()
  await d.getByRole('button', { name: 'אישור' }).click()

  const uid = sb.users[0].id
  await expect.poll(() => sb.rows('mz_food_entries').length).toBe(1)
  await expect.poll(() => [...sb.objects.keys()].length).toBe(1)
  const [key] = [...sb.objects.keys()]
  const row = sb.rows('mz_food_entries')[0]
  expect(key.startsWith(`${uid}/${row.id}/`)).toBe(true)
  expect(row.photo_path).toBe(key)
  expect(sb.objects.get(key)!.size).toBeGreaterThan(0)
})

test('strength workout with total volume and muscle groups syncs to the account', async ({ page }) => {
  sb.addUser('איתן', '123456')
  await page.goto('/')
  await login(page, 'איתן', '123456')
  await onboard(page, '82')
  await page.getByRole('button', { name: /אימון/ }).click()
  const d = page.getByRole('dialog')
  await d.getByRole('button', { name: '60' }).click()
  await d.getByRole('button', { name: 'רגליים' }).click()
  await d.getByLabel('משקל כולל שהורם באימון (לא חובה)').fill('8000')
  await d.getByRole('button', { name: /הוסף · ~/ }).click()
  await expect.poll(() => sb.rows('mz_exercises').length).toBe(1)
  const ex = sb.rows('mz_exercises')[0]
  expect(ex.volume_kg).toBe(8000)
  expect(ex.muscles).toEqual(['legs'])
})

test('Apple Health: resting + active energy and an imported Strava run, no double counting', async ({ page }) => {
  const u = sb.addUser('איתן', '123456')
  // what the Shortcuts automation wrote at 12:30 (health-ingest → mz_ingest_health)
  ;(sb.tables.mz_health_data ??= []).push({
    user_id: u.id, date: '2026-10-06', steps: 6000, active_kcal: 420, resting_kcal: 1100,
    health_as_of: '2026-10-06T12:30:00+03:00', source: 'shortcut', updated_at: '2026-10-06T09:30:05Z',
  })
  ;(sb.tables.mz_exercises ??= []).push({
    id: '11111111-1111-5111-8111-111111111111', user_id: u.id, date: '2026-10-06', type: 'run', origin: 'apple_health',
    title: 'Running', source_app: 'Strava', started_at: '2026-10-06T07:00:00+03:00', ended_at: '2026-10-06T07:30:00+03:00',
    duration_min: 30, distance_km: 5, reported_kcal: 330, muscles: [], lifts: [], outside_health: false,
    created_at: '2026-10-06T04:00:00Z', updated_at: '2026-10-06T09:30:05Z', deleted_at: null,
  })
  await page.goto('/')
  await login(page, 'איתן', '123456')
  await onboard(page, '82')

  const energy = page.getByRole('region', { name: 'שריפה היום' })
  // no Apple Watch seen (the run came from Strava) → iPhone alone: the everyday energy above rest it can't see
  // is added: self-care like workouts — (MET × 3.5 × 82 / 200 − 1,777.5 / 1,440) × minutes — and the awake time
  // at home (07:00–23:30 minus the run and the walking from 6,000 steps) as a multiple of his own rest: 80% sitting
  // × 1.05, 5% light × 1.5 → 125 for the day (a day off stays within ~50–100 for a lighter body), 75 of it by 12:30
  await expect(energy.getByText('שגרה בלי הטלפון')).toBeVisible()
  await expect(energy.getByTestId('energy-total')).toHaveText(/1,595/) // 1,100 + 420 + 75 so far
  await expect(hero(page)).toContainText('2,657') // 2,112 + 420 + 125
  await energy.getByRole('button', { name: 'מה המספרים אומרים' }).click()
  await expect(energy.getByTestId('routine-explainer')).toContainText('מקלחת')
  await expect(energy.getByTestId('routine-explainer')).toContainText('125')
  await expect(energy.getByTestId('routine-explainer')).toContainText('פי 1.05 מהמנוחה')
  await expect(energy.getByTestId('routine-explainer')).toContainText('ישיבה בבית')
  await expect(energy.getByTestId('energy-confidence')).toContainText('רמת ביטחון')

  // with an Apple Watch the watch measures the routine itself → nothing is added
  await page.getByRole('button', { name: 'הגדרות' }).click()
  await page.getByRole('dialog').getByRole('radio', { name: 'גם Apple Watch' }).click()
  await expect.poll(() => sb.rows('mz_profiles', u.id)[0]?.health_device).toBe('watch')
  await page.keyboard.press('Escape')
  await expect(energy.getByText('שגרה בלי הטלפון')).toHaveCount(0)

  // measured so far = 1,100 resting + 420 active; the run (330) is inside "active", not added
  await expect(energy.getByTestId('energy-total')).toHaveText(/1,520/)
  await expect(energy).toContainText('Apple Health')
  await expect(energy.getByTestId('energy-status')).toContainText('היום 12:30')
  // full-day: resting projected from 12.5 h (1,100 × 24 / 12.5 = 2,112) + 420 active
  await expect(energy.getByTestId('energy-projection')).toContainText('2,530')
  await expect(hero(page)).toContainText('שריפה צפויה היום')
  await expect(hero(page)).toContainText('2,532')

  const workouts = page.getByRole('button', { name: /אימונים היום/ })
  await expect(workouts).toContainText('Strava')
  await expect(workouts).toContainText('5 ק״מ')
  await expect(workouts).toContainText('330')
  await expect(workouts).toContainText('כלול בפעילה')
  await page.screenshot({ path: 'docs/screenshots/accounts-apple-health.png', fullPage: true })

  // a gym session logged by hand is assumed to be in Apple's active energy …
  await workouts.click()
  const d = page.getByRole('dialog')
  await d.getByRole('button', { name: '60' }).click()
  await d.getByRole('button', { name: /הוסף/ }).click()
  await expect(page.getByText(/כלול בשריפה של Apple Health/)).toBeVisible()
  await expect(hero(page)).toContainText('2,532')
  // … unless the user says Apple Health did not measure it: then (only) its estimate is added
  await page.getByRole('button', { name: /אימונים היום/ }).click()
  await page.getByRole('dialog').getByLabel(/בלי שעון/).check()
  await page.keyboard.press('Escape')
  await expect(hero(page)).toContainText('2,888') // + (5.0 MET × 3.5 × 82 / 200 − 1,777.5 / 1,440) × 60 ≈ 356
  await expect.poll(() => sb.rows('mz_exercises').filter((r) => r.outside_health === true).length).toBe(1)
  // the imported run was not pushed back or duplicated
  expect(sb.rows('mz_exercises').filter((r) => r.origin === 'apple_health')).toHaveLength(1)
})

// ── body weight ──────────────────────────────────────────────────────────────

async function openWeight(page: Page) {
  await page.getByRole('navigation', { name: 'ניווט ראשי' }).getByRole('button', { name: 'היסטוריה' }).click()
  await page.getByRole('radio', { name: 'משקל' }).click()
}

const profileRow = (userId: string, extra: Record<string, unknown> = {}) => ({ user_id: userId, sex: 'male', age: 32, height_cm: 178, weight_kg: 62, protein_target_g: 120, deficit_min: 100, deficit_max: 300, updated_at: '2026-10-01T10:00:00Z', ...extra })

test('weight: empty state, quick entry, same-day correction, edit, delete + undo, survives reload', async ({ page }) => {
  const u = sb.addUser('איתן', '123456')
  ;(sb.tables.mz_profiles ??= []).push(profileRow(u.id))
  await page.goto('/')
  await login(page, 'איתן', '123456')
  await expect(page.getByRole('heading', { name: 'היום' })).toBeVisible()
  await openWeight(page)

  // friendly empty state, entry is right there
  await expect(page.getByText('עוד אין שקילות')).toBeVisible()
  await expect(page.getByTestId('weight-chart')).toHaveCount(0)
  const entry = page.getByRole('form', { name: 'שקילה חדשה' })
  const kg = entry.getByLabel('שקילה חדשה')
  await expect(entry.getByRole('button', { name: 'שמור' })).toBeDisabled()
  await kg.fill('5')
  await kg.blur()
  await expect(entry.getByText('משקל בין 20 ל-400 ק״ג')).toBeVisible()

  // first weigh-in (comma decimal, as an iPhone keyboard types it)
  await kg.fill('61,8')
  await entry.getByRole('button', { name: 'שמור' }).click()
  await expect(page.getByTestId('weight-current')).toContainText('61.8')
  await expect(page.getByText('השקילה הראשונה')).toBeVisible()
  await expect.poll(() => sb.rows('mz_weights', u.id).length).toBe(1)
  // the newest weigh-in also feeds the calorie model
  await expect.poll(() => sb.rows('mz_profiles', u.id)[0]?.weight_kg).toBe(61.8)

  // a week earlier, picked with the date control
  await entry.getByLabel('תאריך השקילה').fill('2026-09-29')
  await kg.fill('62.4')
  await entry.getByRole('button', { name: 'שמור' }).click()
  await expect(page.getByTestId('weight-change')).toContainText('−0.6')
  await expect(page.getByTestId('weight-change')).toContainText('29.9')

  // same day again = correction, not a duplicate
  await kg.fill('61.6')
  await expect(entry.getByRole('button', { name: 'עדכן' })).toBeVisible()
  await expect(entry.getByText(/כבר יש שקילה ביום הזה/)).toBeVisible()
  await entry.getByRole('button', { name: 'עדכן' }).click()
  await expect(page.getByTestId('weight-current')).toContainText('61.6')
  await expect.poll(() => sb.rows('mz_weights', u.id).filter((r) => !r.deleted_at).length).toBe(2)

  // edit: change value and move it a day; the list and chart follow
  await page.getByRole('button', { name: /29 בספטמבר.*62\.4/ }).click()
  const d = page.getByRole('dialog', { name: 'עריכת שקילה' })
  await d.getByLabel('משקל').fill('62.2')
  await d.getByLabel('תאריך').fill('2026-09-30')
  await d.getByRole('button', { name: 'שמירה' }).click()
  await expect(page.getByRole('button', { name: /30 בספטמבר.*62\.2/ })).toBeVisible()
  await expect.poll(() => sb.rows('mz_weights', u.id).filter((r) => !r.deleted_at).map((r) => r.date).sort()).toEqual(['2026-09-30', '2026-10-06'])

  // delete with undo
  await page.getByRole('button', { name: /30 בספטמבר/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'מחיקת השקילה' }).click()
  await expect(page.getByTestId('weight-change')).toHaveCount(0)
  await page.getByRole('button', { name: 'ביטול' }).last().click()
  await expect(page.getByTestId('weight-change')).toContainText('−0.6')

  await page.screenshot({ path: 'docs/screenshots/accounts-weight.png', fullPage: true })

  // persisted: reload → same data, still there (local copy + server)
  await page.reload()
  await openWeight(page)
  await expect(page.getByTestId('weight-current')).toContainText('61.6')
  await expect(page.getByTestId('weight-chart')).toBeVisible()
})

test('weight: long history from the server, range filters, honest axis; other accounts see nothing', async ({ page }) => {
  const u = sb.addUser('איתן', '123456')
  const other = sb.addUser('דנה', '654321')
  ;(sb.tables.mz_profiles ??= []).push({ user_id: u.id, sex: 'male', age: 30, height_cm: 162, weight_kg: 61, protein_target_g: 120, deficit_min: 100, deficit_max: 300, updated_at: '2026-10-01T10:00:00Z' })
  // 2 years of weekly weigh-ins drifting 66 → 61 kg
  const start = Date.parse('2024-10-08T12:00:00Z')
  for (let i = 0; i < 105; i++) {
    const date = new Date(start + i * 7 * 86_400_000).toISOString().slice(0, 10)
    ;(sb.tables.mz_weights ??= []).push({ user_id: u.id, date, weight_kg: Math.round((66 - i * 0.048 + (i % 3) * 0.2) * 10) / 10, created_at: `${date}T07:00:00Z`, updated_at: `${date}T07:00:00Z`, deleted_at: null })
  }
  ;(sb.tables.mz_weights ??= []).push({ user_id: other.id, date: '2026-10-05', weight_kg: 77.7, created_at: '2026-10-05T07:00:00Z', updated_at: '2026-10-05T07:00:00Z', deleted_at: null })

  await page.goto('/')
  await login(page, 'איתן', '123456')
  await expect(page.getByRole('heading', { name: 'היום' })).toBeVisible()
  await openWeight(page)
  await expect(page.getByTestId('weight-current')).toBeVisible()
  await expect(page.getByText('77.7')).toHaveCount(0)

  const chart = page.getByTestId('weight-chart')
  // a long history opens on 3 months; one tap target (and tooltip) per weigh-in in range
  const points = chart.locator('rect > title')
  await expect(page.getByRole('radio', { name: '3 חודשים' })).toHaveAttribute('aria-checked', 'true')
  await expect(points).toHaveCount(14) // 3 months ≈ 13–14 weekly points
  await page.getByRole('radio', { name: 'חודש', exact: true }).click()
  await expect(points).toHaveCount(5)
  await expect(chart.locator('circle')).toHaveCount(5)
  await page.getByRole('radio', { name: 'הכל' }).click()
  await expect(points).toHaveCount(105)
  // two years of dots would be a smear: only the newest is drawn, the line carries the rest
  await expect(chart.locator('circle')).toHaveCount(1)
  // axis labels are whole kilograms and span at least 4 kg
  const ticks = (await chart.locator('svg > g > text').allTextContents()).map(Number)
  expect(ticks.every((t) => Number.isInteger(t))).toBe(true)
  expect(Math.max(...ticks) - Math.min(...ticks)).toBeGreaterThanOrEqual(4)
  // the list starts short, can be expanded
  await expect(page.getByRole('button', { name: 'כל השקילות (105)' })).toBeVisible()
  await page.screenshot({ path: 'docs/screenshots/accounts-weight-history.png', fullPage: true })
})

test('weight: the onboarding weight is the first weigh-in, saved to the account', async ({ page }) => {
  const u = sb.addUser('נועה', '123456')
  await page.goto('/')
  await login(page, 'נועה', '123456')
  await onboard(page, '70.5')
  await expect.poll(() => sb.rows('mz_weights', u.id).map((r) => [r.date, r.weight_kg])).toEqual([['2026-10-06', 70.5]])
  await openWeight(page)
  await expect(page.getByTestId('weight-current')).toContainText('70.5')
})

test('weight: a failed database save is shown as failed — never as saved — and is sent once the database accepts it', async ({ page }) => {
  const u = sb.addUser('איתן', '123456')
  ;(sb.tables.mz_profiles ??= []).push(profileRow(u.id))
  await page.goto('/')
  await login(page, 'איתן', '123456')
  await expect(page.getByRole('heading', { name: 'היום' })).toBeVisible()
  await openWeight(page)
  const entry = page.getByRole('form', { name: 'שקילה חדשה' })

  // the database refuses the write (e.g. a permissions problem)
  sb.failWrites.mz_weights = { status: 403, code: '42501', message: 'new row violates row-level security policy for table "mz_weights"' }
  await entry.getByLabel('שקילה חדשה').fill('61.8')
  await entry.getByRole('button', { name: 'שמור' }).click()
  const alert = page.getByTestId('weight-save-error')
  await expect(alert).toBeVisible()
  await expect(alert).toContainText('לא נשמר בחשבון')
  await expect(alert).toContainText('אין הרשאה')
  await expect(page.getByText(/^נשמר · /)).toHaveCount(0) // no success toast
  await expect(page.getByTestId('weight-unsynced')).toHaveCount(1)
  expect(sb.rows('mz_weights', u.id)).toHaveLength(0)
  // the entry is kept on the device, also across a reload
  await page.reload()
  await openWeight(page)
  await expect(page.getByTestId('weight-current')).toContainText('61.8')
  await expect(page.getByTestId('weight-unsynced')).toHaveCount(1)

  // the database works again → "נסה שוב" (or any later sync) sends it; only now "נשמר"
  sb.failWrites.mz_weights = undefined
  await entry.getByLabel('שקילה חדשה').fill('61.6')
  await entry.getByRole('button', { name: 'עדכן' }).click()
  await expect(page.getByText('עודכן · 61.6 ק״ג')).toBeVisible()
  await expect(alert).toHaveCount(0)
  await expect(page.getByTestId('weight-unsynced')).toHaveCount(0)
  expect(sb.rows('mz_weights', u.id).map((r) => [r.date, r.weight_kg, r.deleted_at])).toEqual([['2026-10-06', 61.6, null]])

  // an explicit retry after a failure
  sb.failWrites.mz_weights = { status: 500, code: 'XX000', message: 'internal error' }
  await entry.getByLabel('תאריך השקילה').fill('2026-09-29')
  await entry.getByLabel('שקילה חדשה').fill('62.4')
  await entry.getByRole('button', { name: 'שמור' }).click()
  await expect(alert).toContainText('השמירה לשרת נכשלה')
  sb.failWrites.mz_weights = undefined
  await alert.getByRole('button', { name: 'נסה שוב' }).click()
  await expect(alert).toHaveCount(0)
  await expect.poll(() => sb.rows('mz_weights', u.id).map((r) => r.date).sort()).toEqual(['2026-09-29', '2026-10-06'])
})

test('weight: history loads after logout / login and on another device; an entry the server never got is recovered without duplicates', async ({ page, browser }) => {
  const u = sb.addUser('איתן', '123456')
  ;(sb.tables.mz_profiles ??= []).push(profileRow(u.id))
  ;(sb.tables.mz_weights ??= []).push(
    { user_id: u.id, date: '2026-09-22', weight_kg: 63.0, created_at: '2026-09-22T06:00:00Z', updated_at: '2026-09-22T06:00:00Z', deleted_at: null },
    { user_id: u.id, date: '2026-09-29', weight_kg: 62.5, created_at: '2026-09-29T06:00:00Z', updated_at: '2026-09-29T06:00:00Z', deleted_at: null },
  )
  await page.goto('/')
  await login(page, 'איתן', '123456')
  await expect(page.getByRole('heading', { name: 'היום' })).toBeVisible()
  await openWeight(page)
  await expect(page.getByTestId('weight-current')).toContainText('62.5')
  const entry = page.getByRole('form', { name: 'שקילה חדשה' })
  await entry.getByLabel('שקילה חדשה').fill('61.9')
  await entry.getByRole('button', { name: 'שמור' }).click()
  await expect(page.getByText('נשמר · 61.9 ק״ג')).toBeVisible()
  await expect.poll(() => sb.rows('mz_weights', u.id).length).toBe(3)

  // simulate the old bug: the server lost today's row although this device marked it as sent
  sb.tables.mz_weights = sb.rows('mz_weights').filter((r) => r.date !== '2026-10-06')
  await page.reload()
  await expect.poll(() => sb.rows('mz_weights', u.id).map((r) => [r.date, r.weight_kg]).sort()).toEqual([
    ['2026-09-22', 63],
    ['2026-09-29', 62.5],
    ['2026-10-06', 61.9],
  ])

  // logout → login: same history (from the account, not just this device)
  await logout(page)
  await login(page, 'איתן', '123456')
  await openWeight(page)
  await expect(page.getByTestId('weight-current')).toContainText('61.9')
  await expect(page.getByTestId('weight-change')).toContainText('−0.6')

  // another device: the whole history, chart included; a change there reaches the first device
  const other = await browser.newContext()
  await sb.install(other)
  const p2 = await other.newPage()
  await p2.clock.install({ time: new Date('2026-10-06T13:00:00+03:00') })
  await p2.goto('/')
  await login(p2, 'איתן', '123456')
  await expect(p2.getByRole('heading', { name: 'היום' })).toBeVisible()
  await openWeight(p2)
  await expect(p2.getByTestId('weight-current')).toContainText('61.9')
  await expect(p2.getByTestId('weight-chart').locator('rect > title')).toHaveCount(3)
  await p2.getByRole('button', { name: /29 בספטמבר/ }).click()
  await p2.getByRole('dialog').getByLabel('משקל').fill('62.3')
  await p2.getByRole('dialog').getByRole('button', { name: 'שמירה' }).click()
  await expect(p2.getByText('עודכן · 62.3 ק״ג')).toBeVisible()
  await other.close()
  expect(sb.rows('mz_weights', u.id)).toHaveLength(3) // corrections never add rows

  await page.reload()
  await openWeight(page)
  await expect(page.getByRole('button', { name: /29 בספטמבר.*62\.3/ })).toBeVisible()
  // and a stale copy from an old device cannot overwrite the newer weigh-in
  expect(sb.rows('mz_weights', u.id).find((r) => r.date === '2026-09-29')?.weight_kg).toBe(62.3)
})

test('weight: with the app left open past midnight a new weigh-in goes to the new day, yesterday stays', async ({ page }) => {
  const u = sb.addUser('איתן', '123456')
  ;(sb.tables.mz_profiles ??= []).push(profileRow(u.id))
  await page.clock.setSystemTime(new Date('2026-10-06T23:58:00+03:00'))
  await page.goto('/')
  await login(page, 'איתן', '123456')
  await expect(page.getByRole('heading', { name: 'היום' })).toBeVisible()
  await openWeight(page)
  const entry = page.getByRole('form', { name: 'שקילה חדשה' })
  await entry.getByLabel('שקילה חדשה').fill('65')
  await entry.getByRole('button', { name: 'שמור' }).click()
  await expect(page.getByText('נשמר · 65.0 ק״ג')).toBeVisible()
  await page.clock.runFor(5 * 60_000) // 00:03, the screen was never closed
  await entry.getByLabel('שקילה חדשה').fill('64.6')
  await expect(entry.getByRole('button', { name: 'שמור' })).toBeVisible() // not "עדכן": a new day
  await entry.getByRole('button', { name: 'שמור' }).click()
  await expect.poll(() => sb.rows('mz_weights', u.id).map((r) => [r.date, r.weight_kg]).sort()).toEqual([
    ['2026-10-06', 65],
    ['2026-10-07', 64.6],
  ])
})

test('weight: the energy balance between the two weigh-ins uses the same daily numbers; the server copy of each day follows late Apple Health data', async ({ page }) => {
  const u = sb.addUser('איתן', '123456')
  ;(sb.tables.mz_profiles ??= []).push(profileRow(u.id, { weight_kg: 60.1 }))
  const PER100 = { kcal: 160, protein_g: 10, fat_g: 4, carbs_g: 20 } // 1 kg → 1,600 kcal · 100 g P · 200 g C · 40 g F
  const days = ['2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04', '2026-10-05']
  for (const d of days) {
    ;(sb.tables.mz_food_entries ??= []).push(foodRow(u.id, d, '13:00', 'lunch', 'ארוחה', 1000, PER100))
    ;(sb.tables.mz_health_data ??= []).push({ user_id: u.id, date: d, steps: 7000, source: 'shortcut', active_kcal: 300, resting_kcal: 1500, health_as_of: `${d}T23:59:00+03:00`, updated_at: `${d}T21:00:00Z` })
  }
  ;(sb.tables.mz_weights ??= []).push(
    { user_id: u.id, date: '2026-09-29', weight_kg: 60.1, created_at: '2026-09-29T07:10:00Z', updated_at: '2026-09-29T07:10:00Z', deleted_at: null },
    { user_id: u.id, date: '2026-10-06', weight_kg: 59.2, created_at: '2026-10-06T07:20:00Z', updated_at: '2026-10-06T07:20:00Z', deleted_at: null },
  )
  await page.goto('/')
  await login(page, 'איתן', '123456')
  await expect(page.getByRole('heading', { name: 'היום' })).toBeVisible()
  await openWeight(page)
  await page.getByRole('button', { name: /^מאזן מול המשקל/ }).click()
  // each day: 1,500 resting + 300 active + 95 everyday energy the iPhone can't see (self-care + awake time at home
  // at 1.05–1.5 × rest, walking from the steps taken out) + 167 digestion (25% P · 7.5% C · 2% F) = 2,063 burned − 1,600 eaten = 463
  const b = page.getByTestId('weighin-balance')
  await expect(b).toContainText('7 ימים')
  await expect(b).toContainText('גירעון מצטבר של 3,241')
  await expect(b).toContainText('463') // per day
  await expect(b).toContainText('0.42') // ≈ kg of fat at 7,700 kcal/kg
  await expect(b).toContainText('−0.9') // what the scale says
  // −0.42 predicted vs −0.9 on the scale: 0.48 kg apart, within a single weigh-in's ±0.5 → matches
  await expect(page.getByTestId('weighin-verdict')).toHaveText('✓ מתאים למשקל')
  await page.screenshot({ path: 'docs/screenshots/accounts-weighin-balance.png' })

  // the server copy of each day (mz_daily_summaries) matches what the app shows…
  await expect.poll(() => sb.rows('mz_daily_summaries', u.id).find((r) => r.date === '2026-10-05')?.calories_out).toBe(2063)
  // …and follows Apple Health energy that arrives later for a day already logged
  sb.tables.mz_health_data = sb.rows('mz_health_data').map((r) => (r.date === '2026-10-05' ? { ...r, active_kcal: 500, updated_at: '2026-10-06T09:00:00Z' } : r))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect.poll(() => sb.rows('mz_daily_summaries', u.id).find((r) => r.date === '2026-10-05')?.calories_out).toBe(2263)
  await expect(b).toContainText('גירעון מצטבר של 3,441')

  // a day without food is not counted as 0 kcal eaten: no comparison then
  sb.tables.mz_food_entries = sb.rows('mz_food_entries').map((r) => (r.date === '2026-10-02' ? { ...r, deleted_at: '2026-10-06T09:30:00Z', updated_at: '2026-10-06T09:30:00Z' } : r))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(b).toContainText('חסר רישום אוכל ב-1 מתוך 7 ימים')
})

test('balance vs scale: pick any two weigh-ins', async ({ page }) => {
  const u = sb.addUser('איתן', '123456')
  ;(sb.tables.mz_profiles ??= []).push(profileRow(u.id, { weight_kg: 60.1 }))
  const PER100 = { kcal: 160, protein_g: 10, fat_g: 4, carbs_g: 20 }
  for (const d of ['2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04', '2026-10-05']) {
    ;(sb.tables.mz_food_entries ??= []).push(foodRow(u.id, d, '13:00', 'lunch', 'ארוחה', 1000, PER100))
    ;(sb.tables.mz_health_data ??= []).push({ user_id: u.id, date: d, steps: 7000, source: 'shortcut', active_kcal: 300, resting_kcal: 1500, health_as_of: `${d}T23:59:00+03:00`, updated_at: `${d}T21:00:00Z` })
  }
  ;(sb.tables.mz_weights ??= []).push(
    { user_id: u.id, date: '2026-09-29', weight_kg: 60.1, created_at: '2026-09-29T07:10:00Z', updated_at: '2026-09-29T07:10:00Z', deleted_at: null },
    { user_id: u.id, date: '2026-10-03', weight_kg: 59.65, created_at: '2026-10-03T07:10:00Z', updated_at: '2026-10-03T07:10:00Z', deleted_at: null },
    { user_id: u.id, date: '2026-10-06', weight_kg: 59.2, created_at: '2026-10-06T07:20:00Z', updated_at: '2026-10-06T07:20:00Z', deleted_at: null },
  )
  await page.goto('/')
  await login(page, 'איתן', '123456')
  await expect(page.getByRole('heading', { name: 'היום' })).toBeVisible()
  await openWeight(page)
  // the deeper checks are closed until asked for
  await expect(page.getByTestId('weighin-balance')).toHaveCount(0)
  await page.getByRole('button', { name: /^מאזן מול המשקל/ }).click()
  const sec = page.getByRole('region', { name: 'מאזן מול המשקל' })
  const b = sec.getByTestId('weighin-balance')
  // by default: the latest weigh-in at least a week before the last one → 29.9 → 6.10, 7 days
  await expect(b).toContainText('7 ימים')
  await sec.getByLabel('משקילה').selectOption('2026-10-03')
  await expect(b).toContainText('3 ימים')
  await expect(sec.getByTestId('weighin-verdict')).toHaveText('טווח קצר מדי להשוואה') // under a week: no verdict
  // from the first weigh-in: 7 days × 463 = 3,241 deficit ≈ −0.42 kg; the scale says −0.9 → matches
  await sec.getByLabel('משקילה').selectOption('2026-09-29')
  await expect(b).toContainText('7 ימים')
  await expect(b).toContainText('גירעון מצטבר של 3,241')
  await expect(sec.getByTestId('weighin-verdict')).toHaveText('✓ מתאים למשקל')
  // to the middle weigh-in: 4 days, 1,852 ≈ −0.24 kg; the scale −0.45 (kept to the hundredth)
  await sec.getByLabel('עד שקילה').selectOption('2026-10-03')
  await expect(b).toContainText('4 ימים')
  await expect(b).toContainText('1,852')
  await expect(b).toContainText('−0.45')
  await page.screenshot({ path: 'docs/screenshots/accounts-balance-vs-scale.png', fullPage: true })

  // a typo like 70.0 after 59.2 is asked about before it is saved (and never judged as calories)
  const entry = page.getByRole('form', { name: 'שקילה חדשה' })
  await entry.getByLabel('שקילה חדשה').fill('70')
  await expect(entry.getByTestId('weight-jump')).toContainText('טעות הקלדה?')
  const n = sb.rows('mz_weights', u.id).length
  await entry.locator('button[type=submit]').click()
  await expect(entry.getByRole('button', { name: 'שמור בכל זאת' })).toBeVisible()
  expect(sb.rows('mz_weights', u.id).length).toBe(n) // nothing saved yet
  await entry.getByLabel('שקילה חדשה').fill('59.0')
  await expect(entry.getByTestId('weight-jump')).toHaveCount(0)

  // creatine from 29.9: its water shows under the weight, on the chart and in the comparison (synced)
  await page.getByRole('button', { name: /^קריאטין/ }).click()
  const cr = page.getByRole('region', { name: 'קריאטין' })
  await cr.getByRole('button', { name: 'סמן התחלה' }).click()
  await cr.getByLabel('התחלתי ב-').fill('2026-09-29')
  await cr.getByRole('button', { name: 'שמירה' }).click()
  await expect.poll(() => sb.rows('mz_profiles', u.id)[0]?.creatine).toEqual({ start: '2026-09-29' })
  await expect(page.getByTestId('weight-creatine-now')).toContainText('מים מקריאטין')
  await expect(cr.getByTestId('creatine-note')).toContainText('מים, לא שומן')
  await expect(page.getByTestId('chart-creatine')).toBeVisible()
  await expect(sec.getByTestId('weighin-creatine')).toContainText('מים מקריאטין') // 29.9 → 3.10: ~+0.28 kg of water
  await page.screenshot({ path: 'docs/screenshots/accounts-creatine.png', fullPage: true })
  // stopped and back the same day: no gap
  await cr.getByRole('button', { name: 'הפסקתי היום' }).click()
  await expect.poll(() => sb.rows('mz_profiles', u.id)[0]?.creatine).toEqual({ start: '2026-09-29', stop: '2026-10-06' })
  await cr.getByRole('button', { name: 'חזרתי לקחת' }).click()
  await expect.poll(() => sb.rows('mz_profiles', u.id)[0]?.creatine).toEqual({ start: '2026-09-29' })
  // a pause in the middle is kept as a break (the water drains, then refills) — not erased
  await cr.getByRole('button', { name: 'עריכה' }).click()
  await cr.getByRole('button', { name: '+ הוסף הפסקה' }).click()
  await cr.getByLabel('הפסקה 1 — מתאריך').fill('2026-10-01')
  await cr.getByLabel('הפסקה 1 — עד תאריך').fill('2026-10-03')
  await cr.getByRole('button', { name: 'שמירה' }).click()
  await expect.poll(() => sb.rows('mz_profiles', u.id)[0]?.creatine).toEqual({ start: '2026-09-29', breaks: [{ from: '2026-10-01', to: '2026-10-03' }] })
  await expect(cr.getByTestId('creatine-break')).toContainText('הפסקה')
  await cr.getByRole('button', { name: 'הסרה' }).click()
  await expect.poll(() => sb.rows('mz_profiles', u.id)[0]?.creatine).toBeNull()
  await expect(page.getByTestId('weight-creatine-now')).toHaveCount(0)
})

test('work hours without the phone: saved, estimated once; no quick-completion card', async ({ page }) => {
  const u = sb.addUser('איתן', '123456')
  ;(sb.tables.mz_profiles ??= []).push(profileRow(u.id, { weight_kg: 60.1 }))
  // Tuesday, Apple Health snapshot from 12:30 (phone with him at lunch)
  ;(sb.tables.mz_health_data ??= []).push({ user_id: u.id, date: '2026-10-06', steps: 2400, source: 'shortcut', active_kcal: 90, resting_kcal: 820, health_as_of: '2026-10-06T12:30:00+03:00', updated_at: '2026-10-06T09:30:05Z' })
  await page.goto('/')
  await login(page, 'איתן', '123456')
  await expect(page.getByRole('heading', { name: 'היום' })).toBeVisible()
  const energy = page.getByRole('region', { name: 'שריפה היום' })
  // the full-day burn as the screen reader line states it (not the animated number)
  const burned = async () => Number(/נשרפו ([\d,]+)/.exec((await hero(page).textContent()) ?? '')?.[1].replace(/,/g, ''))
  await expect(energy.getByTestId('energy-status')).toContainText('Apple Health') // the day's Apple data has arrived
  const before = await burned()

  // the weekly work schedule, once: Sun–Thu 09:30–18:00, phone with me 12:00–13:00 (the defaults)
  await page.getByRole('button', { name: 'הגדרות' }).click()
  const d = page.getByRole('dialog')
  await d.getByRole('switch', { name: 'עבודה בלי הטלפון' }).click()
  await expect(d.getByTestId('office-schedule-summary')).toContainText('09:30–12:00')
  await expect(d.getByTestId('office-schedule-summary')).toContainText('13:00–18:00')
  await expect.poll(() => sb.rows('mz_profiles', u.id)[0]?.routine_schedule).toEqual({ days: [0, 1, 2, 3, 4], start: '09:30', end: '18:00', phoneBreaks: [['12:00', '13:00']] })
  // an invalid change is explained and not saved
  await d.getByLabel('סוף העבודה').fill('08:00')
  await expect(d.getByRole('alert')).toContainText('אחרי')
  await d.getByLabel('סוף העבודה').fill('18:00')
  await page.keyboard.press('Escape')

  // the hours without the phone are estimated (7.5 h of desk work) — Apple's numbers stay as they are
  await expect(energy.getByText('שגרה בלי הטלפון')).toBeVisible()
  await energy.getByRole('button', { name: 'מה המספרים אומרים' }).click()
  const rx = energy.getByTestId('routine-explainer')
  await expect(rx).toContainText('09:30–12:00, 13:00–18:00')
  await expect(rx).toContainText('עבודה מול מחשב בלי הטלפון')
  await expect(rx).toContainText('קימות והליכה קצרה במשרד')
  await expect(energy.getByTestId('energy-confidence')).toContainText('מ-Apple Health 910')
  await expect(page.getByTestId('burn-uncertainty')).toContainText('±')
  const after = await burned()
  // 8.5 work hours now count as desk work + lunch instead of home time: desk work (MET 1.3) costs more than
  // sitting at home (1.05 × rest), so the day goes up (≈ +120 at 60 kg) — never the whole work day again
  expect(after - before).toBeGreaterThan(80)
  expect(after - before).toBeLessThan(180)

  // a work day away from the office: one tap → the hours count as home time again (= no schedule), synced
  const office = page.getByTestId('office-day')
  await expect(office).toContainText('יום עבודה במשרד')
  await office.getByRole('button', { name: 'לא במשרד היום' }).click()
  await expect(office).toContainText('לא במשרד')
  await expect.poll(burned).toBe(before)
  await expect.poll(() => (sb.rows('mz_profiles', u.id)[0]?.routine_schedule as { offDays?: string[] })?.offDays).toEqual(['2026-10-06'])
  await expect(energy.getByTestId('routine-explainer')).not.toContainText('עבודה מול מחשב')
  await office.getByRole('button', { name: 'הייתי במשרד' }).click()
  await expect.poll(burned).toBe(after)
  await expect.poll(() => (sb.rows('mz_profiles', u.id)[0]?.routine_schedule as { offDays?: string[] })?.offDays).toBeUndefined()

  // after a reload: the schedule is still there; the old quick-completion card is gone
  await page.reload()
  await expect(page.getByRole('heading', { name: 'היום' })).toBeVisible()
  await expect(energy.getByText('שגרה בלי הטלפון')).toBeVisible()
  await expect(page.getByTestId('activity-check')).toHaveCount(0)
  await expect(page.getByText('השלמה מהירה')).toHaveCount(0)
  await page.screenshot({ path: 'docs/screenshots/accounts-routine-check.png', fullPage: true })
})

test('a device that synced the profile with an older app version still gets the work schedule (same timestamp)', async ({ page }) => {
  const u = sb.addUser('איתן', '123456')
  const at = '2026-10-06T07:47:20.222Z'
  ;(sb.tables.mz_profiles ??= []).push(profileRow(u.id, { weight_kg: 59.5, updated_at: at, routine_schedule: { days: [0, 1, 2, 3, 4], start: '09:30', end: '18:00', phoneBreaks: [['12:00', '13:00']] } }))
  ;(sb.tables.mz_health_data ??= []).push({ user_id: u.id, date: '2026-10-06', steps: 3400, source: 'shortcut', active_kcal: 89, resting_kcal: 820, health_as_of: '2026-10-06T12:30:00+03:00', updated_at: '2026-10-06T09:30:05Z' })
  // what the older app left on the phone: the profile with the server's timestamp, but no schedule
  await page.addInitScript(
    ([key, settings]) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, settings)
    },
    [`maazan:settings:${u.id}`, JSON.stringify({ profile: { sex: 'male', age: 32, heightCm: 178, weightKg: 59.5 }, proteinTarget: 120, deficitTarget: { min: 100, max: 300 }, remindersEnabled: false, reminderTime: '21:30', profileUpdatedAt: at, summariesVersion: 5 })] as const,
  )
  await page.goto('/')
  await login(page, 'איתן', '123456')
  await expect(page.getByRole('heading', { name: 'היום' })).toBeVisible()
  const energy = page.getByRole('region', { name: 'שריפה היום' })
  await energy.getByRole('button', { name: 'מה המספרים אומרים' }).click()
  await expect(energy.getByTestId('routine-explainer')).toContainText('09:30–12:00, 13:00–18:00')
  // the server's copy of the day is rewritten with the work hours
  await expect.poll(() => (sb.rows('mz_daily_summaries', u.id).find((r) => r.date === '2026-10-06')?.energy_breakdown as { no_phone_minutes?: number } | undefined)?.no_phone_minutes).toBe(450)
  // and nothing is pushed back over the server's profile
  expect(sb.rows('mz_profiles', u.id)[0].updated_at).toBe(at)
})

// ── daily step goal ──────────────────────────────────────────────────────────

test('step goal: saved to the account, progress from the Apple Health steps already collected, back on another device', async ({ page, browser }) => {
  const u = sb.addUser('איתן', '123456')
  ;(sb.tables.mz_profiles ??= []).push(profileRow(u.id))
  await page.goto('/')
  await login(page, 'איתן', '123456')
  await expect(page.getByRole('heading', { name: 'היום' })).toBeVisible()
  const card = page.getByTestId('steps-card')
  // nothing synced yet: "—", not 0, with the default goal
  await expect(card.getByTestId('steps-progress')).toContainText('—')
  await expect(card.getByTestId('steps-progress')).toContainText('8,000')
  await expect(card.getByTestId('steps-note')).toContainText('אין עדיין נתוני צעדים')

  // a 10,000 goal, saved to the account
  await card.click()
  const d = page.getByRole('dialog')
  await d.getByLabel('יעד צעדים יומי').fill('10000')
  await expect.poll(() => sb.rows('mz_profiles', u.id)[0]?.step_goal).toBe(10000)
  // invalid → explained, not saved
  await d.getByLabel('יעד צעדים יומי').fill('300')
  await expect(d.getByRole('alert')).toContainText('בין')
  await d.getByLabel('יעד צעדים יומי').fill('10000')
  await page.keyboard.press('Escape')

  // the Shortcuts automation delivers steps (the existing ingestion → mz_health_data)
  ;(sb.tables.mz_health_data ??= []).push({ user_id: u.id, date: '2026-10-06', steps: 6500, source: 'shortcut', active_kcal: 310, resting_kcal: 1200, health_as_of: '2026-10-06T12:40:00+03:00', updated_at: '2026-10-06T09:40:05Z' })
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(card.getByTestId('steps-progress')).toContainText('6,500')
  await expect(card.getByTestId('steps-progress')).toContainText('10,000')
  await expect(card.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '6500')
  await expect(card.getByTestId('steps-note')).toContainText('עוד 3,500 ליעד')
  await expect(card.getByTestId('steps-note')).toContainText('Apple Health')
  await expect(card.getByTestId('steps-reached')).toHaveCount(0)

  // a later sync with more steps → goal reached
  sb.tables.mz_health_data = sb.rows('mz_health_data').map((r) => (r.date === '2026-10-06' ? { ...r, steps: 10420, health_as_of: '2026-10-06T19:10:00+03:00', updated_at: '2026-10-06T16:10:05Z' } : r))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(card.getByTestId('steps-reached')).toBeVisible()
  await expect(card.getByTestId('steps-note')).toContainText('420 מעל היעד')
  await expect.poll(() => card.getByTestId('steps-bar').evaluate((el) => el.getBoundingClientRect().width / el.parentElement!.getBoundingClientRect().width), { timeout: 3000 }).toBeGreaterThan(0.99)
  await card.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'docs/screenshots/accounts-step-goal.png' })

  // another device: same goal from the account
  const other = await browser.newContext()
  await sb.install(other)
  const p2 = await other.newPage()
  await p2.clock.install({ time: new Date('2026-10-06T13:00:00+03:00') })
  await p2.goto('/')
  await login(p2, 'איתן', '123456')
  await expect(p2.getByTestId('steps-card').getByTestId('steps-progress')).toContainText('10,420')
  await expect(p2.getByTestId('steps-card').getByTestId('steps-progress')).toContainText('10,000')
  await other.close()
})

// ── food rows for server-side seeding ───────────────────────────────────────

function foodRow(userId: string, day: string, hm: string, meal: string, name: string, grams: number, per100: { kcal: number; protein_g: number; fat_g: number; carbs_g: number }) {
  const k = grams / 100
  const at = new Date(`${day}T${hm}:00+03:00`).toISOString()
  const it = { id: `${name}-${day}`, name, grams, per100, calories: Math.round(per100.kcal * k), protein_g: per100.protein_g * k, fat_g: per100.fat_g * k, carbs_g: per100.carbs_g * k, confidence: 0.85, assumptions: [], source: 'db', db_key: null }
  return {
    id: crypto.randomUUID(), user_id: userId, date: day, meal, title: name, emoji: '🍽️', items: [it],
    calories: it.calories, protein_g: it.protein_g, fat_g: it.fat_g, carbs_g: it.carbs_g, calories_low: null, calories_high: null,
    confidence: 0.85, provider: 'gemini', raw_text: name, status: 'ok', photo_path: null, created_at: at, updated_at: at, deleted_at: null,
  }
}

test('custom deficit band is saved to the account and comes back after logout / on another device', async ({ page, browser }) => {
  const u = sb.addUser('איתן', '123456')
  await page.goto('/')
  await login(page, 'איתן', '123456')
  await onboard(page, '62')
  await page.getByRole('button', { name: 'הגדרות' }).click()
  const d = page.getByRole('dialog')
  await d.getByRole('radiogroup', { name: 'היעד היומי' }).getByRole('radio', { name: /שמירה/ }).click()
  await d.getByRole('radio', { name: 'מותאם אישית' }).click()
  await d.getByRole('radio', { name: 'עודף', exact: true }).click()
  await d.getByLabel(/^מ-/).fill('150')
  await d.getByLabel(/^עד\s?קק/).fill('250')
  await expect
    .poll(() => {
      const r = sb.rows('mz_profiles', u.id)[0]
      return r && [r.goal_phase, r.calorie_mode, r.custom_deficit_min, r.custom_deficit_max, r.deficit_min, r.deficit_max]
    })
    .toEqual(['maintain', 'custom', -250, -150, -100, 100])
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('calorie-target')).toContainText('150–250')

  // log out and back in
  await logout(page)
  await login(page, 'איתן', '123456')
  await expect(page.getByTestId('calorie-target')).toContainText('150–250')

  // another device: pulled from the account
  const other = await browser.newContext()
  await sb.install(other)
  const p2 = await other.newPage()
  await p2.clock.install({ time: new Date('2026-10-06T13:00:00+03:00') })
  await p2.goto('/')
  await login(p2, 'איתן', '123456')
  await expect(p2.getByTestId('calorie-target')).toContainText('150–250')
  await p2.getByRole('button', { name: 'הגדרות' }).click()
  await expect(p2.getByRole('dialog').getByRole('radiogroup', { name: 'היעד היומי' }).getByRole('radio', { name: /שמירה/ })).toHaveAttribute('aria-checked', 'true')
  await expect(p2.getByRole('dialog').getByRole('radio', { name: 'עודף', exact: true })).toHaveAttribute('aria-checked', 'true')
  await expect(p2.getByRole('dialog').getByLabel(/^מ-/)).toHaveValue('150')
  await expect(p2.getByRole('dialog').getByLabel(/^עד\s?קק/)).toHaveValue('250')
  await other.close()
})

test('Apple Health setup: five numbered steps, a personal code, a check button', async ({ page }) => {
  const u = sb.addUser('איתן', '123456')
  ;(sb.tables.mz_profiles ??= []).push(profileRow(u.id))
  await page.goto('/')
  await login(page, 'איתן', '123456')
  await expect(page.getByRole('heading', { name: 'היום' })).toBeVisible()
  await page.getByRole('button', { name: 'הגדרות' }).click()
  const dlg = page.getByRole('dialog')
  await dlg.getByRole('button', { name: 'חיבור ל-Apple Health' }).click()
  const steps = dlg.getByRole('list', { name: 'שלבי חיבור Apple Health' })
  await expect(steps.getByRole('listitem')).toHaveCount(5)
  await expect(steps).toContainText('resting_kcal')
  await expect(steps).toContainText('Get Contents of URL')
  await steps.getByRole('button', { name: 'צור קוד אישי' }).click()
  await expect(dlg.getByTestId('ingest-token')).toBeVisible()
  await expect(steps.getByRole('button', { name: 'בדוק אם הנתונים הגיעו' })).toBeEnabled()
  await dlg.getByTestId('ingest-token').scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'docs/screenshots/accounts-health-setup.png' })
})

test('favourite meals come with the account: one tap logs and syncs; un-starring syncs too', async ({ page }) => {
  const u = sb.addUser('איתן', '123456')
  const coffee = {
    id: 'fav-coffee',
    title: 'קפה עם סוכר',
    emoji: '☕',
    items: [
      { name: 'קפה הפוך', grams: 55, calories: 29, protein_g: 1.5, fat_g: 1.6, carbs_g: 2.4, confidence: 0.9 },
      { name: 'סוכר', grams: 5, calories: 19, protein_g: 0, fat_g: 0, carbs_g: 5, confidence: 0.9 },
    ],
    totals: { calories: 48, protein_g: 1.5, fat_g: 1.6, carbs_g: 7.4 },
    confidence: 0.9,
    provider: 'gemini',
  }
  ;(sb.tables.mz_profiles ??= []).push(profileRow(u.id, { favorites: [coffee] }))
  await page.goto('/')
  await login(page, 'איתן', '123456')
  const log = page.getByRole('region', { name: 'מה אכלתי' })
  await log.getByRole('button', { name: 'הוסף קפה עם סוכר' }).click()
  await expect(log.getByRole('button', { name: /קפה עם סוכר.*48/ }).last()).toBeVisible()
  await expect.poll(() => sb.rows('mz_food_entries', u.id).length).toBe(1)
  expect(sb.rows('mz_food_entries', u.id)[0]).toMatchObject({ title: 'קפה עם סוכר', calories: 48 })

  await log.getByRole('button', { name: /קפה עם סוכר/ }).last().click()
  await page.getByRole('dialog').getByRole('button', { name: 'הסר מהמועדפים' }).click()
  await expect.poll(() => sb.rows('mz_profiles', u.id)[0]?.favorites).toBeNull()
})

test('the routine can be turned off: Apple numbers only, synced, office hours hidden', async ({ page }) => {
  const u = sb.addUser('איתן', '123456')
  ;(sb.tables.mz_profiles ??= []).push(profileRow(u.id, { weight_kg: 60.1, routine_schedule: { days: [0, 1, 2, 3, 4], start: '09:30', end: '18:00', phoneBreaks: [['12:00', '13:00']] } }))
  ;(sb.tables.mz_health_data ??= []).push({ user_id: u.id, date: '2026-10-06', steps: 2400, source: 'shortcut', active_kcal: 90, resting_kcal: 820, health_as_of: '2026-10-06T12:30:00+03:00', updated_at: '2026-10-06T09:30:05Z' })
  await page.goto('/')
  await login(page, 'איתן', '123456')
  const energy = page.getByRole('region', { name: 'שריפה היום' })
  const burned = async () => Number(/נשרפו ([\d,]+)/.exec((await hero(page).textContent()) ?? '')?.[1].replace(/,/g, ''))
  await expect(energy.getByText('שגרה בלי הטלפון')).toBeVisible()
  const before = await burned()

  await page.getByRole('button', { name: 'הגדרות' }).click()
  const d = page.getByRole('dialog')
  await d.getByRole('switch', { name: 'להוסיף שגרה שהטלפון לא רואה' }).click()
  await expect(d.getByRole('switch', { name: 'להוסיף שגרה שהטלפון לא רואה' })).toHaveAttribute('aria-checked', 'false')
  await expect(d.getByTestId('office-schedule')).toHaveCount(0)
  await expect(d.getByTestId('health-device-note')).toContainText('השגרה כבויה')
  await expect.poll(() => sb.rows('mz_profiles', u.id)[0]?.routine_off).toBe(true)
  await page.keyboard.press('Escape')

  await expect(energy.getByText('שגרה בלי הטלפון')).toHaveCount(0)
  await expect(page.getByTestId('office-day')).toHaveCount(0)
  await expect.poll(burned).toBeLessThan(before)
})

test('meal planner: plan, edit, "אכלתי" logs exactly once, uneaten never logged, persists, future days', async ({ page }) => {
  const u = sb.addUser('איתן', '123456')
  ;(sb.tables.mz_profiles ??= []).push(profileRow(u.id, { weight_kg: 60 }))
  await page.goto('/')
  await login(page, 'איתן', '123456')
  await expect(page.getByRole('heading', { name: 'היום' })).toBeVisible()
  await page.getByRole('button', { name: 'תכנון' }).click()
  const plan = page.getByTestId('plan-screen')
  await expect(plan).toContainText('תכנון אכילה')
  const expected = async () => Number(((await page.getByTestId('plan-expected-kcal').textContent()) ?? '').replace(/[^\d]/g, ''))
  /** the screen's number vs the rows' (rounded to 0.1 kcal each): equal within rounding */
  const near = (want: () => number) => async () => Math.abs((await expected()) - Math.round(want())) <= 1
  await expect.poll(expected).toBe(0)

  const planFood = async (meal: string, text: string) => {
    await plan.getByRole('button', { name: `הוסף ל${meal}` }).click()
    const d = page.getByRole('dialog')
    await expect(d).toContainText('מה מתכננים לאכול?')
    await d.getByLabel('תיאור האוכל').fill(text)
    await d.getByRole('button', { name: 'חשב' }).click()
    await d.getByRole('button', { name: 'הוסף לתכנון' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  await planFood('ארוחת צהריים', '2 פרוסות לחם')
  await planFood('ארוחת ערב', '3 ביצים')
  await planFood('נשנושים', 'תפוח')
  await expect.poll(() => sb.rows('mz_meal_plan_items', u.id).length).toBe(3)
  const rows = () => sb.rows('mz_meal_plan_items', u.id) as { id: string; title: string; meal: string; calories: number; eaten_at: string | null; deleted_at: string | null }[]
  const byMeal = (m: string) => rows().find((r) => r.meal === m)!
  // expected = the sum of the planned items; nothing is in the actual log yet
  const sum = () => rows().filter((r) => !r.deleted_at).reduce((s, r) => s + Number(r.calories), 0)
  await expect.poll(near(sum)).toBe(true)
  expect(sb.rows('mz_food_entries', u.id)).toHaveLength(0)
  await expect(page.getByTestId('plan-split')).toContainText('נאכל 0')
  await expect(page.getByTestId('plan-burn')).toContainText(/\d/)
  await expect(page.getByTestId('plan-balance')).toContainText(/גירעון|איזון|עודף/)

  // edit a quantity: lunch doubled
  const lunchKcal = Number(byMeal('lunch').calories)
  await page.getByTestId('plan-meal-lunch').getByRole('button', { name: /עריכה/ }).click()
  const g = page.getByRole('dialog').getByLabel(/גרמים של/).first()
  const grams = Number(await g.inputValue())
  await g.fill(String(grams * 2))
  await g.press('Enter')
  await page.getByRole('dialog').getByRole('button', { name: 'שמירה' }).click()
  await expect.poll(() => Number(byMeal('lunch').calories)).toBeGreaterThan(lunchKcal * 1.8)
  await expect.poll(near(sum)).toBe(true)

  // "אכלתי" twice in a row → exactly one entry in the food log, with the plan item's id
  const lunch = byMeal('lunch')
  const eatLunch = page.getByTestId('plan-meal-lunch').getByRole('button', { name: /^אכלתי/ })
  // two taps before the screen updates (one event-loop turn): the second must add nothing
  await eatLunch.evaluate((b: HTMLElement) => {
    b.click()
    b.click()
  })
  await expect(page.getByTestId('plan-meal-lunch').getByTestId('plan-item')).toHaveAttribute('data-eaten', 'true')
  await expect.poll(() => sb.rows('mz_food_entries', u.id).length).toBe(1)
  expect(sb.rows('mz_food_entries', u.id)[0]).toMatchObject({ id: lunch.id, date: '2026-10-06', meal: 'lunch' })
  expect(Number(sb.rows('mz_food_entries', u.id)[0].calories)).toBe(Number(lunch.calories))
  await expect.poll(() => byMeal('lunch').eaten_at).not.toBeNull()
  // the expected day is unchanged (moved from "planned" to "eaten"), nothing counted twice
  await expect.poll(near(sum)).toBe(true)
  await expect(page.getByTestId('plan-split')).not.toContainText('נאכל 0')

  // it shows in the regular food log once, and the actual totals include it
  await page.getByRole('button', { name: 'היום', exact: true }).click()
  const log = page.getByRole('region', { name: 'מה אכלתי' })
  await expect(log).toContainText('לחם')
  await expect(log.getByRole('button', { name: /לחם/ })).toHaveCount(1)
  // food eaten outside the plan: the regular flow, untouched
  await logFood(page, '3 ביצים')
  await expect(log).toContainText('ביצ')
  await expect.poll(() => sb.rows('mz_food_entries', u.id).length).toBe(2)

  // second item eaten; the snack stays planned and never reaches the log
  await page.getByRole('button', { name: 'תכנון' }).click()
  await page.getByTestId('plan-meal-dinner').getByRole('button', { name: /^אכלתי/ }).click()
  await expect.poll(() => sb.rows('mz_food_entries', u.id).length).toBe(3)
  const snack = byMeal('snack')
  expect(sb.rows('mz_food_entries', u.id).some((r) => r.id === snack.id)).toBe(false)
  // expected = everything in the log (incl. the unplanned eggs) + the uneaten snack
  const logged = () => sb.rows('mz_food_entries', u.id).filter((r) => !r.deleted_at).reduce((s, r) => s + Number(r.calories), 0)
  await expect.poll(near(() => logged() + Number(snack.calories))).toBe(true)

  // undo "אכלתי" on dinner: the entry leaves the log, the item is planned again
  const dinner = byMeal('dinner')
  await page.getByRole('button', { name: /בטל אכלתי/ }).last().click()
  await expect.poll(() => sb.rows('mz_food_entries', u.id).find((r) => r.id === dinner.id)?.deleted_at).toBeTruthy()
  await expect.poll(() => byMeal('dinner').eaten_at).toBeNull()

  // after a reload everything is still there, with its status
  await page.reload()
  await page.getByRole('button', { name: 'תכנון' }).click()
  await expect(page.getByTestId('plan-item')).toHaveCount(3)
  await expect(page.getByTestId('plan-meal-lunch').getByTestId('plan-item')).toHaveAttribute('data-eaten', 'true')
  await expect(page.getByTestId('plan-meal-dinner').getByTestId('plan-item')).toHaveAttribute('data-eaten', 'false')
  await page.screenshot({ path: 'docs/screenshots/accounts-meal-plan.png', fullPage: true })

  // removing an uneaten item from the plan: it never reaches the log
  await page.getByTestId('plan-meal-snack').getByRole('button', { name: /עריכה/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'הסר מהתכנון' }).click()
  await expect.poll(() => byMeal('snack').deleted_at).toBeTruthy()
  await expect(page.getByTestId('plan-meal-snack')).toContainText('עוד לא תוכנן')
  expect(sb.rows('mz_food_entries', u.id).some((r) => r.id === snack.id)).toBe(false)

  // a future day: plan it, but "אכלתי" waits for the day itself
  await page.getByRole('button', { name: 'יום הבא' }).click()
  await expect(page.getByRole('heading', { name: 'מחר' })).toBeVisible()
  await planFood('ארוחת בוקר', '2 פרוסות לחם')
  await expect.poll(() => rows().filter((r) => (r as unknown as { date: string }).date === '2026-10-07').length).toBe(1)
  await expect(page.getByTestId('plan-meal-breakfast').getByRole('button', { name: /^אכלתי/ })).toBeDisabled()
  await expect(page.getByTestId('plan-burn')).toContainText('הערכה')
  // today's plan isn't shown on tomorrow
  await expect(page.getByTestId('plan-item')).toHaveCount(1)
  expect(sb.rejectedWrites).toBe(0)
})

test('meal planner: planned workouts count in the expected burn only; "עשיתי" logs exactly once', async ({ page }) => {
  const u = sb.addUser('איתן', '123456')
  ;(sb.tables.mz_profiles ??= []).push(profileRow(u.id, { weight_kg: 60 }))
  await page.goto('/')
  await login(page, 'איתן', '123456')
  await expect(page.getByRole('heading', { name: 'היום' })).toBeVisible()
  await page.getByRole('button', { name: 'תכנון' }).click()
  const burn = async () => Number(((await page.getByTestId('plan-burn').locator('.num').first().textContent()) ?? '').replace(/[^\d]/g, ''))
  await expect.poll(burn).toBeGreaterThan(1000)
  const before = await burn()

  // plan a 60-minute strength session
  await page.getByRole('button', { name: 'הוסף אימון לתכנון' }).click()
  const d = page.getByRole('dialog')
  await expect(d).toContainText('אימון מתוכנן')
  await d.getByRole('button', { name: '60', exact: true }).click()
  await d.getByRole('button', { name: /הוסף לתכנון/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect.poll(() => sb.rows('mz_plan_workouts', u.id).length).toBe(1)
  const planned = sb.rows('mz_plan_workouts', u.id)[0] as { id: string; type: string; duration_min: number }
  expect(planned).toMatchObject({ type: 'strength', duration_min: 60 })
  // the expected burn goes up; the actual workouts don't change
  await expect.poll(burn).toBeGreaterThan(before + 100)
  await expect(page.getByTestId('plan-burn-workouts')).toContainText('מאימונים מתוכננים')
  expect(sb.rows('mz_exercises', u.id)).toHaveLength(0)
  const withWorkout = await burn()

  // "עשיתי" twice before the screen updates → exactly one workout, with the planned workout's id
  await page.getByRole('button', { name: 'עשיתי: כוח' }).evaluate((b: HTMLElement) => {
    b.click()
    b.click()
  })
  await expect(page.getByTestId('plan-workout')).toHaveAttribute('data-done', 'true')
  await expect.poll(() => sb.rows('mz_exercises', u.id).length).toBe(1)
  expect(sb.rows('mz_exercises', u.id)[0]).toMatchObject({ id: planned.id, type: 'strength', duration_min: 60, date: '2026-10-06' })
  // now a real workout: the expected burn is the same, counted once (not planned + done)
  await expect.poll(async () => Math.abs((await burn()) - withWorkout)).toBeLessThanOrEqual(2)

  // undo: the workout leaves the log, the plan counts it again as planned
  await page.getByRole('button', { name: 'בטל עשיתי: כוח' }).click()
  await expect.poll(() => sb.rows('mz_exercises', u.id)[0]?.deleted_at).toBeTruthy()
  await expect(page.getByTestId('plan-workout')).toHaveAttribute('data-done', 'false')
  await expect.poll(async () => Math.abs((await burn()) - withWorkout)).toBeLessThanOrEqual(2)

  // removed from the plan: back to the burn without it, never logged
  await page.getByRole('button', { name: 'הסר אימון: כוח' }).click()
  await expect.poll(() => sb.rows('mz_plan_workouts', u.id)[0]?.deleted_at).toBeTruthy()
  await expect.poll(async () => Math.abs((await burn()) - before)).toBeLessThanOrEqual(2)

  // a future day: planned workouts count in its expected burn, "עשיתי" waits for the day
  await page.getByRole('button', { name: 'יום הבא' }).click()
  await page.getByRole('button', { name: 'הוסף אימון לתכנון' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '45', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: /הוסף לתכנון/ }).click()
  await expect(page.getByRole('button', { name: 'עשיתי: כוח' })).toBeDisabled()
  await expect(page.getByTestId('plan-burn-workouts')).toBeVisible()
  expect(sb.rejectedWrites).toBe(0)
})
