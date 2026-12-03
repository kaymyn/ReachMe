const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const timeFormat = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' })
const monthFormat = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' })

// "Oct 27, 2026 · 9:12 AM"
export function formatReportTime(iso, separator = ' · ') {
  if (!iso) return ''
  const date = new Date(iso)
  return `${dateFormat.format(date)}${separator}${timeFormat.format(date)}`
}

// "2026-10" -> "October 2026"
export function formatMonth(yyyyMm) {
  const [year, month] = yyyyMm.split('-').map(Number)
  return monthFormat.format(new Date(year, month - 1, 1))
}

// "4155550142" -> "(415) 555-0142"; other lengths are shown as stored
export function formatPhone(value) {
  if (!value) return ''
  const digits = value.replace(/\D/g, '')
  const local = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  if (local.length === 10 && !value.startsWith('+')) {
    return `(${local.slice(0, 3)}) ${local.slice(3, 6)}-${local.slice(6)}`
  }
  return value
}

export function pluralize(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`
}

// random id that lets the backend ignore duplicate report submissions
export function newSubmissionId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID().replace(/-/g, '')
  return Array.from({ length: 24 }, () => Math.floor(Math.random() * 36).toString(36)).join('')
}
