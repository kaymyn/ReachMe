// "ReachMe Test Cases – Group 12", step by step (isolated test stack only).
// Needs a freshly migrated database so migration 004 has added Jordan's account
// and Alex Johnson does not exist yet. Usage: node e2e/test-cases.e2e.mjs
import { BASE_URL, assertTestStack, check, launch } from './helpers.mjs'

await assertTestStack()
const PASSWORD = 'ReachMe!Test123'
const { browser, context, page, problems } = await launch()

// the bottom navigation bar (Home, Reports, QR Code, Settings)
function nav(name) {
  return page.locator('.bottom-nav').getByRole('link', { name: new RegExp(`^${name}`) })
}

async function backTo(name) {
  await page.getByRole('link', { name }).click()
}

try {
  // ---------------------------------------------------------------- owner
  console.log('TC-01 Login to pre-existing account')
  await page.goto(`${BASE_URL}/`)
  await page.getByRole('link', { name: /Log In/ }).click()
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
  await page.getByLabel('Email or phone number').fill('Jordan@example.com')
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Log In' }).click()
  await page.getByRole('heading', { name: 'Welcome back, Jordan' }).waitFor()
  check(true, 'TC-01 opens the Dashboard')

  console.log('TC-08 Mark report viewed & return to Reports')
  await nav('Reports').click()
  await page.getByRole('heading', { name: 'Report Notification' }).waitFor()
  await page.getByRole('list', { name: 'Recent reports' }).getByRole('link').filter({ hasText: 'New' }).first().click()
  await page.getByRole('heading', { name: 'Report Details' }).waitFor()
  await page.getByRole('button', { name: 'Mark as Viewed' }).click()
  await page.getByText(/· Viewed/).waitFor()
  await backTo('Back to reports')
  await page.getByRole('heading', { name: 'Report Notification' }).waitFor()
  check(true, 'TC-08 report marked viewed, "<" opens the Reports page')

  await nav('Settings').click()
  await page.getByRole('button', { name: /Log Out/ }).click()
  await page.getByRole('dialog', { name: 'Log out of ReachMe?' }).getByRole('button', { name: 'Log Out' }).click()
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()

  console.log('TC-02 Create new account')
  await page.goto(`${BASE_URL}/`)
  await page.getByRole('link', { name: /Create Account/ }).click()
  await page.getByRole('heading', { name: 'Create Owner Account' }).waitFor()
  await page.getByLabel('Name', { exact: true }).fill('Alex Johnson')
  await page.getByLabel('Phone number').fill('6(060) 606-0606')
  await page.getByLabel('Email address · Optional').fill('alex.johnson@example.com')
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByLabel('Confirm password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('heading', { name: 'Register your vehicle' }).waitFor()
  check(true, 'TC-02 opens Vehicle Registration')

  console.log('TC-03 Enter vehicle information')
  await page.getByLabel('Vehicle license plate · Optional').fill('L1CENSE')
  await page.getByLabel('Vehicle Name · Optional').fill('Alex’s Truck')
  await page.getByRole('button', { name: /Your vehicle: not customized/ }).click()
  await page.getByText('Truck', { exact: true }).click()
  await page.getByText('Green', { exact: true }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: /Your vehicle: Green Truck/ }).waitFor()
  await page.getByRole('button', { name: 'Register Vehicle' }).click()
  await page.getByRole('heading', { name: 'Notification Preferences' }).waitFor()
  check(true, 'TC-03 opens Notification Preferences')

  console.log('TC-04 Select SMS')
  await page.getByText('SMS', { exact: true }).click()
  await page.getByRole('button', { name: 'Save Preferences' }).click()
  await page.getByRole('heading', { name: 'Enable SMS alerts?' }).waitFor()
  check(true, 'TC-04 opens Enable SMS Alerts')

  console.log('TC-06 Agree to SMS charges')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Agree and Enable SMS' }).click()
  await page.getByRole('heading', { name: 'Welcome back, Alex' }).waitFor()
  check(true, 'TC-06 opens the Dashboard')

  console.log('TC-07 Print QR code')
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed += 1 } })
  await nav('QR Code').click()
  await page.getByRole('heading', { name: 'Your vehicle QR code' }).waitFor()
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed += 1 } })
  await page.getByRole('button', { name: 'Print QR Code' }).click()
  check(await page.evaluate(() => window.__printed) === 1, 'TC-07 Print QR Code opens the print page')
  check(await page.locator('.qr-sticker.print-only').count() === 1, 'TC-07 printable QR sticker is on the page')

  console.log('TC-09 Update email & return to Settings')
  await nav('Settings').click()
  await page.getByRole('link', { name: /Update email address/ }).click()
  await page.getByLabel('Email address').fill('AlexJ@example.com')
  await backTo('Back to settings')
  await page.getByRole('heading', { name: 'Account and Vehicle Settings' }).waitFor()
  check(true, 'TC-09 "<" opens the Settings page')

  const session = await page.evaluate(() => fetch('/api/auth/session').then((r) => r.json()))
  const truck = session.owner.vehicles[0]
  check(truck.licensePlate === 'L1CENSE' && truck.vehicleName === 'Alex’s Truck', 'Alex’s Truck / L1CENSE saved')
  check(truck.bodyType === 'Truck' && truck.color === 'Green', 'Green Truck saved')
  check(session.owner.smsEnabled, 'SMS enabled after consent')
  const qr = await page.evaluate((id) => fetch(`/api/vehicles/${id}/qr`).then((r) => r.json()), truck.vehicleID)

  console.log('TC-05 Select Email (second new account)')
  // a separate browser session, so Alex stays logged in on the main page
  const signupContext = await browser.newContext({ viewport: { width: 402, height: 874 }, isMobile: true })
  const signup = await signupContext.newPage()
  await signup.goto(`${BASE_URL}/create-account`)
  await signup.getByLabel('Name', { exact: true }).fill('Casey Email')
  await signup.getByLabel('Phone number').fill('(650) 555-0177')
  await signup.getByLabel('Email address · Optional').fill('casey.email@example.com')
  await signup.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await signup.getByLabel('Confirm password').fill(PASSWORD)
  await signup.getByRole('button', { name: 'Continue' }).click()
  await signup.getByRole('button', { name: 'Register Vehicle' }).click()
  await signup.getByRole('heading', { name: 'Notification Preferences' }).waitFor()
  await signup.getByText('Email', { exact: true }).click()
  await signup.getByRole('button', { name: 'Save Preferences' }).click()
  await signup.getByRole('heading', { name: 'Welcome back, Casey' }).waitFor()
  check(true, 'TC-05 opens the Dashboard')
  await signupContext.close()

  // ------------------------------------------------------------- reporter
  const reporter = await context.newPage()
  const start = async () => {
    await reporter.goto(qr.qrURL)
    await reporter.getByRole('heading', { name: 'Report an Issue' }).waitFor()
  }
  const thanks = () => reporter.getByRole('heading', { name: /Thanks For/ }).waitFor()

  console.log('TC-10 QR link opens Reporter Home for the linked vehicle')
  await start()
  check(await reporter.getByText(/Alex’s Truck/).isVisible(), 'TC-10 Reporter Home shows Alex’s Truck')

  for (const [id, tile, text] of [
    ['TC-11', 'Parking', 'You blocked my car.'],
    ['TC-12', 'Lights', 'You forgot to turn off your light.'],
    ['TC-13', 'Break-In', 'The man just ran away.'],
    ['TC-14', 'Something Else', 'Your car alarm keeps going off.'],
  ]) {
    console.log(`${id} Report ${tile}`)
    await start()
    await reporter.getByRole('button', { name: new RegExp(tile) }).click()
    await reporter.getByRole('heading', { name: 'Additional Information' }).waitFor()
    await reporter.getByLabel(/Additional information/).fill(text)
    await reporter.getByRole('button', { name: 'Submit' }).click()
    await thanks()
    check(true, `${id} opens the Thank You page`)
  }

  console.log('TC-15 Damage caused by someone else')
  await start()
  await reporter.getByRole('button', { name: /Damage/ }).click()
  await reporter.getByRole('heading', { name: 'Who Committed the Damage?' }).waitFor()
  await reporter.getByRole('button', { name: /Someone Else/ }).click()
  await reporter.getByRole('heading', { name: 'Additional Information' }).waitFor()
  await reporter.getByLabel(/Additional information/).fill('Somebody just hit your car.')
  await reporter.getByRole('button', { name: 'Submit' }).click()
  await thanks()
  check(true, 'TC-15 opens the Thank You page')

  console.log('TC-18 Insurance page needs name and contact')
  await start()
  await reporter.getByRole('button', { name: /Damage/ }).click()
  await reporter.getByRole('button', { name: /Myself/ }).click()
  await reporter.getByRole('heading', { name: 'Contact & Insurance Details' }).waitFor()
  const send = reporter.getByRole('button', { name: 'Send Insurance Details' })
  check(await send.isDisabled(), 'TC-18 Send Insurance Details disabled while Name and Contact are blank')

  console.log('TC-16 Damage caused by myself')
  await reporter.getByLabel('Name', { exact: true }).fill('Jason Miller')
  await reporter.getByLabel('Contact Information').fill('jason@example.com')
  await reporter.getByLabel('Insurance Company Name').fill('Geico')
  await reporter.getByLabel('Policy Number').fill('123456789')
  await send.click()
  await reporter.getByRole('heading', { name: 'Additional Information' }).waitFor()
  await reporter.getByLabel(/Additional information/).fill('Sorry I accidentally hit your car.')
  await reporter.getByRole('button', { name: 'Submit' }).click()
  await thanks()
  check(true, 'TC-16 opens the Thank You page')

  const reports = await page.evaluate((id) => fetch(`/api/vehicles/${id}/reports`).then((r) => r.json()), truck.vehicleID)
  const categories = reports.reports.map((r) => r.category).sort()
  check(JSON.stringify(categories) === JSON.stringify(
    ['Blocked Car', 'Break-In', 'Hit-and-Run', 'Lights', 'Other', 'Self-Reported Damage'],
  ), 'all 6 reports reached Alex’s Truck')

  if (problems.length) throw new Error(`Browser problems:\n${problems.join('\n')}`)
  console.log('ALL TEST CASES PASSED')
} finally {
  await browser.close()
}
