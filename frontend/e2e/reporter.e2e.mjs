// Reporter flow end-to-end (isolated test stack only). Usage: node e2e/reporter.e2e.mjs
import { BASE_URL, assertTestStack, check, launch, seedOwner, shot } from './helpers.mjs'

await assertTestStack()
const owner = await seedOwner()
const qr = owner.qr.qrCode
const ownerHeaders = { Cookie: owner.cookie }
const history = async () =>
  (await (await fetch(`${BASE_URL}/api/vehicles/${owner.vehicle.vehicleID}/reports`, { headers: ownerHeaders })).json()).reports

const { browser, context, page, problems } = await launch()
try {
  console.log('QR URL encodes the public app URL')
  check(owner.qr.qrURL === `${BASE_URL}/report/${qr}`, `qrURL is ${BASE_URL}/report/<token>`)

  console.log('Scan -> category screen')
  await page.goto(owner.qr.qrURL)
  await page.getByRole('heading', { name: 'Report an Issue' }).waitFor()
  check(await page.getByText('Silver Sedan').isVisible(), 'correct vehicle is shown')
  await shot(page, 'r1-home', false)

  console.log('Parking -> additional info -> submit (anonymous)')
  await page.getByRole('button', { name: /Parking/ }).click()
  await page.getByRole('heading', { name: 'Additional Information' }).waitFor()
  await shot(page, 'r2-additional', false)
  await page.getByLabel('Additional information...').fill('Blocking the driveway exit.')

  // refresh keeps the draft
  await page.reload()
  await page.getByRole('heading', { name: 'Additional Information' }).waitFor()
  check(await page.getByLabel('Additional information...').inputValue() === 'Blocking the driveway exit.',
    'draft survives a refresh')

  // double click: only one report
  const submit = page.getByRole('button', { name: 'Submit' })
  await submit.dblclick()
  await page.getByRole('heading', { name: /Thanks For/ }).waitFor()
  await shot(page, 'r3-thanks', false)
  let reports = await history()
  check(reports.length === 1 && reports[0].category === 'Blocked Car', 'one Blocked Car report after double click')

  console.log('Thank-you page cannot be reached without a submission')
  await page.evaluate(() => sessionStorage.clear())
  await page.goto(`${BASE_URL}/report/${qr}/thanks`)
  await page.getByRole('heading', { name: 'Report an Issue' }).waitFor()
  check(true, 'direct /thanks redirects to the start')

  console.log('Damage -> Someone Else -> Hit-and-Run with optional contact')
  await page.getByRole('button', { name: /Damage/ }).click()
  await page.getByRole('heading', { name: 'Who Committed the Damage?' }).waitFor()
  await shot(page, 'r4-damage', false)
  await page.getByRole('button', { name: /Someone Else/ }).click()
  await page.getByLabel('Your contact · Optional').fill('witness@example.net')
  await page.getByRole('button', { name: 'Submit' }).click()
  await page.getByRole('heading', { name: /Thanks For/ }).waitFor()
  reports = await history()
  check(reports[0].category === 'Hit-and-Run', 'Damage/Someone Else is stored as Hit-and-Run')

  console.log('Damage -> Myself -> validation -> insurance details')
  await page.goto(`${BASE_URL}/report/${qr}`)
  await page.getByRole('button', { name: /Damage/ }).click()
  await page.getByRole('button', { name: /Myself/ }).click()
  await page.getByRole('heading', { name: 'Contact & Insurance Details' }).waitFor()
  await shot(page, 'r5-insurance', false)
  const sendInsurance = page.getByRole('button', { name: 'Send Insurance Details' })
  check(await sendInsurance.isDisabled(), 'Send Insurance Details is disabled until name and contact are filled')
  await page.getByLabel('Name', { exact: true }).fill('Sam Driver')
  await page.getByLabel('Contact Information').fill('555-0100')
  await page.getByLabel('Insurance Company Name').fill('Acme Mutual')
  await page.getByLabel('Policy Number').fill('PN-42')
  await sendInsurance.click()
  await page.getByRole('heading', { name: 'Additional Information' }).waitFor()
  await page.getByLabel(/Additional information/).fill('Sorry I accidentally hit your car.')
  await page.getByRole('button', { name: 'Submit' }).click()
  await page.getByRole('heading', { name: /Thanks For/ }).waitFor()
  reports = await history()
  check(reports[0].category === 'Self-Reported Damage', 'Damage/Myself is stored as Self-Reported Damage')

  console.log('Lights and Break-In and Something Else map to API values')
  for (const [label, expected] of [['Lights', 'Lights'], ['Break-In', 'Break-In'], ['Something Else', 'Other']]) {
    await page.goto(`${BASE_URL}/report/${qr}`)
    await page.getByRole('button', { name: new RegExp(label) }).click()
    await page.getByRole('button', { name: 'Submit' }).click()
    await page.getByRole('heading', { name: /Thanks For/ }).waitFor()
    reports = await history()
    check(reports[0].category === expected, `${label} -> ${expected}`)
  }

  console.log('Submission failure keeps the entered information')
  await page.goto(`${BASE_URL}/report/${qr}`)
  await page.getByRole('button', { name: /Break-In/ }).click()
  await page.getByLabel('Additional information...').fill('Window smashed')
  await page.route('**/api/reports', (route) => route.abort('failed'))
  page.expectedStatuses = []
  await page.getByRole('button', { name: 'Submit' }).click()
  await page.getByText(/could not reach ReachMe/).waitFor()
  check(await page.getByLabel('Additional information...').inputValue() === 'Window smashed',
    'details preserved after a network failure')
  check(await page.getByRole('heading', { name: /Thanks For/ }).count() === 0, 'no success shown on failure')
  await shot(page, 'r6-failure', false)
  await page.unroute('**/api/reports')
  problems.length = 0 // the aborted request above was intentional
  await page.getByRole('button', { name: 'Submit' }).click()
  await page.getByRole('heading', { name: /Thanks For/ }).waitFor()
  check(true, 'retry after failure succeeds')

  console.log('Invalid, replaced, and inactive QR codes')
  page.expectedStatuses = [404, 410]
  await page.goto(`${BASE_URL}/report/not-a-real-code`)
  await page.getByText('We don’t recognize this QR code').waitFor()
  await shot(page, 'r7-unknown', false)
  check(true, 'unknown QR shows a clear message')

  const replaced = await fetch(`${BASE_URL}/api/vehicles/${owner.vehicle.vehicleID}/qr/replace`, {
    method: 'POST', headers: { ...ownerHeaders, Origin: BASE_URL },
  })
  const newQr = await replaced.json()
  await page.goto(`${BASE_URL}/report/${qr}`)
  await page.getByText('This QR code was replaced').waitFor()
  check(true, 'old QR shows "replaced" after replacement')
  await page.goto(`${BASE_URL}/report/${newQr.qrCode}`)
  await page.getByRole('heading', { name: 'Report an Issue' }).waitFor()
  check(true, 'new QR works')

  await fetch(`${BASE_URL}/api/vehicles/${owner.vehicle.vehicleID}/qr/deactivate`, {
    method: 'POST', headers: { ...ownerHeaders, Origin: BASE_URL },
  })
  await page.goto(`${BASE_URL}/report/${newQr.qrCode}`)
  await page.getByText('This QR code is inactive').waitFor()
  check(true, 'deactivated QR shows "inactive"')

  console.log('Every reporter screen shows the owner vehicle (Red SUV)')
  const suvOwner = await seedOwner({ vehicleName: 'Family SUV' })
  await fetch(`${BASE_URL}/api/vehicles/${suvOwner.vehicle.vehicleID}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Origin: BASE_URL, Cookie: suvOwner.cookie },
    body: JSON.stringify({ vehicleName: 'Family SUV', licensePlate: suvOwner.vehicle.licensePlate, bodyType: 'SUV', color: 'Red' }),
  })
  page.expectedStatuses = []
  const heroHasVehicle = async (name) => {
    await page.waitForFunction(() => document.querySelector('.hero__car .car-paint img.car-paint__photo--ready, .thanks-art .car-paint img.car-paint__photo--ready')?.complete)
    await page.waitForTimeout(300) // let the fade-in finish before the screenshot
    check(await page.locator('.hero__car .car-paint, .thanks-art .car-paint').count() === 1, `${name}: hero shows the owner vehicle`)
  }
  const suvQr = suvOwner.qr.qrCode
  await page.goto(`${BASE_URL}/report/${suvQr}`)
  await heroHasVehicle('issue choice'); await shot(page, 'rv1-home', false)
  await page.getByRole('button', { name: /Damage/ }).click()
  await page.getByRole('heading', { name: 'Who Committed the Damage?' }).waitFor()
  await heroHasVehicle('damage'); await shot(page, 'rv2-damage', false)
  await page.getByRole('button', { name: /Myself/ }).click()
  await page.getByRole('heading', { name: 'Contact & Insurance Details' }).waitFor()
  await heroHasVehicle('insurance'); await shot(page, 'rv3-insurance', false)
  await page.goto(`${BASE_URL}/report/${suvQr}`)
  await page.getByRole('button', { name: /Lights/ }).click()
  await page.getByRole('heading', { name: 'Additional Information' }).waitFor()
  await heroHasVehicle('additional information'); await shot(page, 'rv4-additional', false)
  await page.getByRole('button', { name: 'Submit' }).click()
  await page.getByRole('heading', { name: /Thanks For/ }).waitFor()
  await heroHasVehicle('thank you'); await shot(page, 'rv5-thanks', false)

  console.log('Reporter pages never request owner data')
  check(!problems.some((p) => p.includes('/api/auth')), 'no owner-session requests on reporter pages')
  check(problems.length === 0, `no console errors or unexpected failed requests (${problems.join('; ') || 'none'})`)
  console.log('\nREPORTER E2E PASSED')
} finally {
  await context.close()
  await browser.close()
}
