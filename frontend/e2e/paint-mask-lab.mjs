// Development tool: screenshot the paint mask lab (red mask overlay + sample
// paints) for each vehicle. Needs the Vite dev server (npm run dev).
// Usage: node e2e/paint-mask-lab.mjs [vehicle-id ...]
import { join } from 'node:path'
import { SHOT_DIR, launch } from './helpers.mjs'

const url = process.env.LAB_URL ?? 'http://localhost:5173/dev/paint-masks'
const { browser, page, problems } = await launch()
await page.setViewportSize({ width: 1500, height: 900 })
await page.goto(url)
await page.waitForFunction(() => {
  const all = [...document.querySelectorAll('.car-paint')]
  return all.length > 0 && all.every((el) => el.querySelector('img.car-paint__photo--ready')?.complete)
}, null, { timeout: 120000 })
const ids = process.argv.slice(2).length
  ? process.argv.slice(2)
  : await page.locator('.lab__row').evaluateAll((rows) => rows.map((r) => r.dataset.vehicle))
for (const id of ids) {
  const row = page.locator(`[data-vehicle="${id}"]`)
  await row.screenshot({ path: join(SHOT_DIR, `lab-${id}.png`) })
  console.log(id, '|', await row.locator('.lab__info').nth(1).innerText())
}
if (problems.length) console.log(problems)
await browser.close()
