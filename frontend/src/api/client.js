// Centralized ReachMe API client.
// Requests go to VITE_API_BASE_URL (empty = same origin; in development Vite
// proxies /api to FastAPI). Owner auth is an HttpOnly session cookie, so no
// token is ever stored in JavaScript.

/**
 * @typedef {'Hit-and-Run'|'Blocked Car'|'Break-In'|'Other'|'Lights'|'Self-Reported Damage'} ReportCategory
 * @typedef {{qrCode: string, status: 'active', vehicleName: string, licensePlate: string|null}} PublicQrInfo
 * @typedef {{reportID: number, category: ReportCategory, createdAt: string, status: 'received', duplicate: boolean}} ReportReceipt
 * @typedef {{vehicleID: number, licensePlate: string|null, vehicleName: string|null, displayName: string,
 *   status: string, qrStatus: string, newReportCount: number, reportCount: number}} Vehicle
 * @typedef {{ownerID: number, name: string|null, phoneNumber: string, emailAddress: string|null,
 *   notificationPreference: 'SMS'|'Email'|null, smsConsent: boolean, smsEnabled: boolean,
 *   vehicles: Vehicle[]}} OwnerProfile
 * @typedef {{reportID: number, category: ReportCategory, status: 'new'|'viewed', createdAt: string,
 *   viewedAt: string|null}} ReportSummary
 */

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')

export class ApiError extends Error {
  constructor(message, { status = 0, code = null, fieldErrors = {} } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.fieldErrors = fieldErrors
  }

  get isNetworkError() {
    return this.status === 0
  }
}

// Turn FastAPI 422 details into { fieldName: message }
function parseValidation(detail) {
  const fieldErrors = {}
  let message = 'Please check the highlighted information.'
  if (Array.isArray(detail)) {
    for (const item of detail) {
      const field = Array.isArray(item.loc) ? item.loc[item.loc.length - 1] : null
      const text = String(item.msg ?? '').replace(/^Value error, /, '')
      if (field && field !== 'body') fieldErrors[field] = text
      else message = text || message
    }
  }
  return { message, fieldErrors }
}

export function apiUrl(path) {
  return `${API_BASE}${path}`
}

export async function request(path, { method = 'GET', body, signal } = {}) {
  let response
  try {
    response = await fetch(apiUrl(path), {
      method,
      signal,
      credentials: 'include',
      headers: body === undefined ? { Accept: 'application/json' } : {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    throw new ApiError(
      'We could not reach ReachMe. Check your connection and try again.',
      { status: 0 },
    )
  }

  const isJson = response.headers.get('content-type')?.includes('application/json')
  const data = isJson ? await response.json().catch(() => null) : null

  if (!response.ok) {
    if (response.status === 422) {
      const { message, fieldErrors } = parseValidation(data?.detail)
      throw new ApiError(message, { status: 422, fieldErrors })
    }
    const message = typeof data?.detail === 'string'
      ? data.detail
      : response.status >= 500
        ? 'Something went wrong on our side. Please try again.'
        : 'The request could not be completed.'
    throw new ApiError(message, { status: response.status, code: data?.code ?? null })
  }

  return data
}

export const api = {
  // public reporter
  /** @returns {Promise<PublicQrInfo>} */
  getQr: (qrCode, signal) => request(`/api/qr/${encodeURIComponent(qrCode)}`, { signal }),
  /** @returns {Promise<ReportReceipt>} */
  submitReport: (report) => request('/api/reports', { method: 'POST', body: report }),

  // owner session
  /** @returns {Promise<{owner: OwnerProfile}>} */
  session: (signal) => request('/api/auth/session', { signal }),
  login: (identifier, password) =>
    request('/api/auth/login', { method: 'POST', body: { identifier, password } }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  register: (account) => request('/api/owners/register', { method: 'POST', body: account }),

  // account
  updateAccount: (changes) => request('/api/owners/me', { method: 'PATCH', body: changes }),
  changePassword: (currentPassword, newPassword) =>
    request('/api/owners/me/password', { method: 'POST', body: { currentPassword, newPassword } }),
  deactivateAccount: (password) =>
    request('/api/owners/me/deactivate', { method: 'POST', body: { password } }),
  setNotificationPreference: (ownerID, notificationPreference) =>
    request(`/api/owners/${ownerID}/notification-preferences`, {
      method: 'POST', body: { notificationPreference },
    }),
  setSmsConsent: (ownerID, smsConsent) =>
    request(`/api/owners/${ownerID}/sms-consent`, { method: 'POST', body: { smsConsent } }),

  // vehicles
  registerVehicle: (vehicle) => request('/api/vehicles', { method: 'POST', body: vehicle }),
  updateVehicle: (vehicleID, vehicle) =>
    request(`/api/vehicles/${vehicleID}`, { method: 'PATCH', body: vehicle }),

  // reports
  /** @returns {Promise<{reports: ReportSummary[], availableMonths: string[], newCount: number}>} */
  vehicleReports: (vehicleID, filters = {}, signal) => {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value)
    const query = params.toString()
    return request(`/api/vehicles/${vehicleID}/reports${query ? `?${query}` : ''}`, { signal })
  },
  report: (reportID, signal) => request(`/api/reports/${reportID}`, { signal }),
  markReportViewed: (reportID) => request(`/api/reports/${reportID}/viewed`, { method: 'POST' }),

  // qr codes
  vehicleQr: (vehicleID, signal) => request(`/api/vehicles/${vehicleID}/qr`, { signal }),
  replaceQr: (vehicleID) => request(`/api/vehicles/${vehicleID}/qr/replace`, { method: 'POST' }),
  deactivateQr: (vehicleID) =>
    request(`/api/vehicles/${vehicleID}/qr/deactivate`, { method: 'POST' }),
  qrImageUrl: (vehicleID, { download = false, version = '' } = {}) =>
    apiUrl(`/api/vehicles/${vehicleID}/qr.png?${download ? 'download=1&' : ''}v=${encodeURIComponent(version)}`),
}
