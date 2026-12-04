// App chrome: mobile-width column, auth guard, owner bottom navigation.
import { useEffect } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import navBell from '../assets/figma/nav-bell.svg'
import navBellActive from '../assets/figma/nav-bell-active.svg'
import navHouse from '../assets/figma/nav-house.svg'
import navHouseActive from '../assets/figma/nav-house-active.svg'
import navQr from '../assets/figma/nav-qr-code.svg'
import navQrActive from '../assets/figma/nav-qr-code-active.svg'
import navSettings from '../assets/figma/nav-settings.svg'
import navSettingsActive from '../assets/figma/nav-settings-active.svg'
import { useTitle } from '../lib/useTitle'
import { ErrorState, LoadingState } from './ui'

/** Centers the mobile design on wide screens without stretching it. */
export function AppFrame() {
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  return (
    <div className="app-frame">
      <div className="app-column">
        <Outlet />
      </div>
    </div>
  )
}

/** Protects owner routes; unauthenticated visitors go to login and come back. */
export function RequireOwner() {
  const { status, refresh, ensureSession } = useAuth()
  const location = useLocation()
  useEffect(() => { ensureSession() }, [ensureSession])

  if (status === 'idle' || status === 'loading') return <LoadingState label="Checking your session…" />
  if (status === 'error') {
    return (
      <main className="content">
        <ErrorState
          title="ReachMe is unavailable"
          message="We could not check your session. Please try again."
          onRetry={refresh}
        />
      </main>
    )
  }
  if (status !== 'authenticated') {
    const next = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/login?next=${next}`} replace />
  }
  return <Outlet />
}

/** Login / create-account pages bounce signed-in owners to the dashboard. */
export function RedirectIfOwner({ children }) {
  const { status, authSource, ensureSession } = useAuth()
  useEffect(() => { ensureSession() }, [ensureSession])
  if (status === 'idle' || status === 'loading') return <LoadingState />
  // only a session restored on load is bounced; someone who just signed in on
  // this page is sent on by the page itself
  if (status === 'authenticated' && authSource === 'session') return <Navigate to="/dashboard" replace />
  return children
}

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Home', icon: navHouse, activeIcon: navHouseActive },
  { to: '/reports', label: 'Reports', icon: navBell, activeIcon: navBellActive, matches: ['/reports', '/history'] },
  { to: '/qr', label: 'QR Code', icon: navQr, activeIcon: navQrActive },
  { to: '/settings', label: 'Settings', icon: navSettings, activeIcon: navSettingsActive },
]

/** "Management navigation" from Figma. */
export function BottomNav() {
  const { pathname } = useLocation()
  const { vehicle } = useAuth()
  const unread = vehicle?.newReportCount ?? 0
  return (
    <nav className="bottom-nav" aria-label="Owner navigation">
      {NAV_ITEMS.map((item) => {
        const active = (item.matches ?? [item.to]).some((path) => pathname.startsWith(path))
        return (
          <NavLink
            key={item.to}
            to={item.to}
            className={`bottom-nav__item${active ? ' bottom-nav__item--active' : ''}`}
            aria-current={active ? 'page' : undefined}
          >
            <span className="bottom-nav__pill">
              <img src={active ? item.activeIcon : item.icon} alt="" width="20" height="20" />
              {item.to === '/reports' && unread > 0 && (
                <span className="bottom-nav__dot" aria-hidden="true" />
              )}
            </span>
            <span className="bottom-nav__label">
              {item.label}
              {item.to === '/reports' && unread > 0 && (
                <span className="visually-hidden">{`, ${unread} new`}</span>
              )}
            </span>
          </NavLink>
        )
      })}
    </nav>
  )
}

/** Owner screen with compact hero and bottom navigation. */
export function OwnerScreen({ hero, children }) {
  return (
    <div className="owner-screen">
      {hero}
      {children}
      <BottomNav />
    </div>
  )
}

export function NotFound() {
  useTitle('Page not found')
  return (
    <main className="content">
      <ErrorState
        title="Page not found"
        message="This page does not exist."
        action={<Link className="text-link" to="/">Go to ReachMe home</Link>}
      />
    </main>
  )
}
