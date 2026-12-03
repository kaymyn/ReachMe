import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { ApiError, request } from '../api/client'
import { AuthProvider } from '../auth/AuthContext'
import { RequireOwner } from '../components/layout'
import { formatPhone } from '../lib/format'

function json(status, body) {
  return Promise.resolve(new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json' },
  }))
}

describe('api client', () => {
  it('sends cookies and JSON', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => json(200, { ok: true }))
    await request('/api/thing', { method: 'POST', body: { a: 1 } })
    const [, options] = spy.mock.calls[0]
    expect(options.credentials).toBe('include')
    expect(options.headers['Content-Type']).toBe('application/json')
    expect(options.body).toBe('{"a":1}')
  })

  it('turns 422 details into field errors', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => json(422, {
      detail: [{ loc: ['body', 'reporterContact'], msg: 'String should have at most 255 characters' }],
    }))
    const error = await request('/api/reports', { method: 'POST', body: {} }).catch((e) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error.fieldErrors.reporterContact).toMatch(/255/)
  })

  it('reports network failures distinctly', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')))
    const error = await request('/api/qr/x').catch((e) => e)
    expect(error.isNetworkError).toBe(true)
  })
})

describe('owner route protection', () => {
  function renderProtected() {
    return render(
      <MemoryRouter initialEntries={['/reports?x=1']}>
        <AuthProvider>
          <Routes>
            <Route path="login" element={<p>login page</p>} />
            <Route element={<RequireOwner />}>
              <Route path="reports" element={<p>private reports</p>} />
            </Route>
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    )
  }

  it('redirects anonymous visitors to login', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => json(200, { owner: null }))
    renderProtected()
    expect(await screen.findByText('login page')).toBeInTheDocument()
    expect(screen.queryByText('private reports')).not.toBeInTheDocument()
  })

  it('renders the page for a signed-in owner', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => json(200, {
      owner: { ownerID: 1, name: 'A', phoneNumber: '4155550142', vehicles: [] },
    }))
    renderProtected()
    expect(await screen.findByText('private reports')).toBeInTheDocument()
  })
})

describe('formatting', () => {
  it('formats US phone numbers like Figma', () => {
    expect(formatPhone('4155550142')).toBe('(415) 555-0142')
    expect(formatPhone('+447700900123')).toBe('+447700900123')
  })
})
