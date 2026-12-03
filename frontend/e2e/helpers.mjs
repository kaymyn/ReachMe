// Shared helpers for the browser end-to-end scripts.
// Run these only against the isolated test stack (test DB), never real data:
//   backend:  POSTGRES_DB=reachme_test PUBLIC_APP_URL=http://localhost:5174 uvicorn ... --port 8001
//   frontend: REACHME_API_PROXY_TARGET=http://127.0.0.1:8001 vite --port 5174
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

export const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:5174'
export const SHOT_DIR = process.env.E2E_SHOT_DIR ?? join(process.cwd(), 'e2e', 'screenshots')
mkdirSync(SHOT_DIR, { recursive: true })

export async function assertTestStack() {
  // guard: the seeded data must go to the test database only
  const r = await fetch(`${BASE_URL}/api/health`)
  if (!r.ok) throw new Error(`Test stack not reachable at ${BASE_URL}`)
  if (BASE_URL.includes(':5173')) throw new Error('Refusing to run e2e against the main dev server')
}

export async function launch() {
  const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL ?? 'msedge', headless: true })
  const context = await browser.newContext({
    viewport: { width: 402, height: 874 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  })
  const page = await context.newPage()
  const problems = []
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return
    // the browser logs every 4xx; ignore the ones a test deliberately expects
    const status = Number(msg.text().match(/status of (\d{3})/)?.[1])
    if (status && (page.expectedStatuses ?? []).includes(status)) return
    problems.push(`console: ${msg.text()}`)
  })
  page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`))
  page.on('requestfailed', (req) => {
    if (!req.failure()?.errorText.includes('ERR_ABORTED')) problems.push(`requestfailed: ${req.url()}`)
  })
  page.on('response', (res) => {
    const expected = page.expectedStatuses ?? []
    if (res.status() >= 400 && !expected.includes(res.status())) {
      problems.push(`http ${res.status()}: ${res.request().method()} ${new URL(res.url()).pathname}`)
    }
  })
  return { browser, context, page, problems }
}

/** every painted vehicle on the page has finished rendering */
export async function paintedCarsReady(page) {
  await page.waitForFunction(() => [...document.querySelectorAll('.car-paint')].every((el) => {
    const img = el.querySelector('img.car-paint__photo--ready')
    return img && img.complete && img.naturalWidth > 0
  }), null, { timeout: 15000 })
}

export async function shot(page, name, fullPage = true) {
  await paintedCarsReady(page)
  await page.waitForTimeout(250)
  await page.screenshot({ path: join(SHOT_DIR, `${name}.png`), fullPage })
}

/** Register an owner + vehicle through the API; returns cookie and qr data. */
export async function seedOwner({ password = 'e2e-password-1', vehicleName = 'Silver Sedan', plate } = {}) {
  const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(-7)
  const phone = `415${suffix}`
  const email = `e2e-${suffix}@example.com`
  const headers = { 'Content-Type': 'application/json', Origin: BASE_URL }
  let r = await fetch(`${BASE_URL}/api/owners/register`, {
    method: 'POST', headers,
    body: JSON.stringify({ name: 'Alex Rivera', phoneNumber: phone, emailAddress: email, password }),
  })
  if (r.status !== 201) throw new Error(`register failed: ${r.status} ${await r.text()}`)
  const cookie = r.headers.get('set-cookie').split(';')[0]
  r = await fetch(`${BASE_URL}/api/vehicles`, {
    method: 'POST', headers: { ...headers, Cookie: cookie },
    body: JSON.stringify({ vehicleName, licensePlate: plate ?? `E2E${suffix.slice(-4)}` }),
  })
  if (r.status !== 201) throw new Error(`vehicle failed: ${r.status} ${await r.text()}`)
  const data = await r.json()
  return { phone, email, password, cookie, ...data }
}

export function check(condition, message) {
  if (!condition) throw new Error(`CHECK FAILED: ${message}`)
  console.log(`  ✓ ${message}`)
}
