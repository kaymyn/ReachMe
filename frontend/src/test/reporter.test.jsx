import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../auth/AuthContext'
import {
  AdditionalInformation, ChooseIssue, ContactInsurance, DamageResponsibility, ReportFlow, ThankYou,
} from '../pages/reporter/ReportFlow'
import { DAMAGE_CATEGORIES, REPORTER_TILES } from '../lib/categories'

const QR = 'tok_abcdefghijklmnop'
const vehicle = { qrCode: QR, status: 'active', vehicleName: 'Silver Sedan', licensePlate: 'RCH 204' }

function json(status, body) {
  return Promise.resolve(new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json' },
  }))
}

/** fetch mock: QR lookup succeeds; report submission handled by `onSubmit`. */
function mockApi(onSubmit) {
  const calls = []
  vi.spyOn(globalThis, 'fetch').mockImplementation((url, options = {}) => {
    calls.push({ url: String(url), options })
    if (String(url).includes('/api/qr/')) return json(200, vehicle)
    if (String(url).endsWith('/api/reports')) return onSubmit(JSON.parse(options.body))
    return json(404, { detail: 'unexpected' })
  })
  return calls
}

function renderFlow(path = `/report/${QR}`) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <Routes>
          <Route path="report/:qrCode" element={<ReportFlow />}>
            <Route index element={<ChooseIssue />} />
            <Route path="damage" element={<DamageResponsibility />} />
            <Route path="details" element={<AdditionalInformation />} />
            <Route path="insurance" element={<ContactInsurance />} />
            <Route path="thanks" element={<ThankYou />} />
          </Route>
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  )
}

describe('category mapping', () => {
  it('maps every Figma tile to an official or approved API value', () => {
    const map = Object.fromEntries(REPORTER_TILES.map((t) => [t.label, t.category]))
    expect(map).toEqual({
      Parking: 'Blocked Car',
      Damage: null, // decided on the next screen
      Lights: 'Lights',
      'Break-In': 'Break-In',
      'Something Else...': 'Other',
    })
    expect(DAMAGE_CATEGORIES).toEqual({ self: 'Self-Reported Damage', other: 'Hit-and-Run' })
  })
})

describe('reporter flow', () => {
  it('shows the scanned vehicle and never asks for an account', async () => {
    const calls = mockApi(() => json(201, {}))
    renderFlow()
    expect(await screen.findByText(/Silver Sedan · RCH 204/)).toBeInTheDocument()
    expect(calls.some((c) => c.url.includes('/api/auth'))).toBe(false)
  })

  it('shows a clear message for a replaced QR code', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      json(410, { detail: 'replaced', code: 'qr_replaced' }))
    renderFlow()
    expect(await screen.findByText('This QR code was replaced')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Parking/ })).not.toBeInTheDocument()
  })

  it('submits anonymously once, even on repeated clicks, then thanks the reporter', async () => {
    const user = userEvent.setup()
    let resolveSubmit
    const bodies = []
    mockApi((body) => {
      bodies.push(body)
      return new Promise((resolve) => { resolveSubmit = () => resolve(json(201, {
        reference: 'ref-7', category: body.category, createdAt: '2026-11-30T10:00:00Z', status: 'received', duplicate: false,
      })) })
    })
    renderFlow()
    await user.click(await screen.findByRole('button', { name: /Parking/ }))
    const submit = await screen.findByRole('button', { name: 'Submit' })
    await user.click(submit)
    await user.click(submit)
    await user.click(submit)
    expect(bodies).toHaveLength(1)
    expect(bodies[0]).toMatchObject({ qrCode: QR, category: 'Blocked Car', details: null, reporterContact: null })
    expect(bodies[0].submissionID).toMatch(/^[A-Za-z0-9_-]{8,}$/)
    // no success before the backend answers
    expect(screen.queryByText(/Thanks For/)).not.toBeInTheDocument()
    resolveSubmit()
    expect(await screen.findByRole('heading', { name: /Thanks For/ })).toBeInTheDocument()
  })

  it('keeps entered details after a failed submission and reuses the submission id on retry', async () => {
    const user = userEvent.setup()
    const bodies = []
    let fail = true
    mockApi((body) => {
      bodies.push(body)
      if (fail) return json(500, { detail: 'boom' })
      return json(201, { reference: 'ref-1', category: body.category, createdAt: '', status: 'received', duplicate: false })
    })
    renderFlow()
    await user.click(await screen.findByRole('button', { name: /Break-In/ }))
    await user.type(screen.getByLabelText('Additional information...'), 'Window smashed')
    await user.type(screen.getByLabelText('Your contact · Optional'), 'me@example.com')
    await user.click(screen.getByRole('button', { name: 'Submit' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('boom')
    expect(screen.getByLabelText('Additional information...')).toHaveValue('Window smashed')
    expect(screen.getByLabelText('Your contact · Optional')).toHaveValue('me@example.com')

    fail = false
    await user.click(screen.getByRole('button', { name: 'Submit' }))
    expect(await screen.findByRole('heading', { name: /Thanks For/ })).toBeInTheDocument()
    expect(bodies).toHaveLength(2)
    expect(bodies[1].submissionID).toBe(bodies[0].submissionID)
    expect(bodies[1]).toMatchObject({ details: 'Window smashed', reporterContact: 'me@example.com' })
  })

  it('requires name and contact when the reporter caused the damage, then asks for details', async () => {
    const user = userEvent.setup()
    const bodies = []
    mockApi((body) => { bodies.push(body); return json(201, { reportID: 3, category: body.category }) })
    renderFlow()
    await user.click(await screen.findByRole('button', { name: /Damage/ }))
    await user.click(await screen.findByRole('button', { name: /Myself/ }))
    const send = await screen.findByRole('button', { name: 'Send Insurance Details' })
    expect(send).toBeDisabled()

    await user.type(screen.getByLabelText('Name'), 'Sam Driver')
    expect(send).toBeDisabled()
    await user.type(screen.getByLabelText('Contact Information'), '555-0100')
    expect(send).toBeEnabled()
    await user.click(send)
    expect(bodies).toHaveLength(0)

    // Additional Information comes next; the report is sent from there
    expect(await screen.findByRole('heading', { name: 'Additional Information' })).toBeInTheDocument()
    expect(screen.queryByLabelText(/Your contact/)).not.toBeInTheDocument()
    await user.type(screen.getByLabelText(/Additional information/), 'Sorry I hit your car.')
    await user.click(screen.getByRole('button', { name: 'Submit' }))
    await waitFor(() => expect(bodies).toHaveLength(1))
    expect(bodies[0]).toMatchObject({
      category: 'Self-Reported Damage', reporterName: 'Sam Driver', reporterContact: '555-0100',
      insuranceCompany: null, policyNumber: null, details: 'Sorry I hit your car.',
    })
  })

  it('does not show the thank-you page without a confirmed submission', async () => {
    mockApi(() => json(201, {}))
    renderFlow(`/report/${QR}/thanks`)
    expect(await screen.findByRole('heading', { name: 'Report an Issue' })).toBeInTheDocument()
  })
})
