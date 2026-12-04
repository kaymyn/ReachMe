// Owner session state. The session itself is an HttpOnly cookie set by the
// backend; this context only mirrors the profile returned by /api/auth/session.
import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import { api } from '../api/client'

const AuthContext = createContext(null)
const SELECTED_VEHICLE_KEY = 'reachme.selectedVehicle'

export function AuthProvider({ children }) {
  const [owner, setOwner] = useState(null)
  // idle until an owner page asks; reporter pages never touch the session
  const [status, setStatus] = useState('idle') // idle | loading | authenticated | anonymous | error
  const [authSource, setAuthSource] = useState(null) // 'session' (restored) | 'signin' (this page)
  const [selectedVehicleId, setSelectedVehicleIdState] = useState(
    () => Number(localStorage.getItem(SELECTED_VEHICLE_KEY)) || null,
  )

  const refresh = useCallback(async () => {
    setStatus((current) => (current === 'idle' ? 'loading' : current))
    try {
      const { owner: profile } = await api.session()
      setOwner(profile)
      setStatus(profile ? 'authenticated' : 'anonymous')
      setAuthSource((current) => current ?? (profile ? 'session' : null))
      return profile
    } catch (error) {
      setOwner(null)
      setStatus(error.status === 401 ? 'anonymous' : 'error')
      return null
    }
  }, [])

  // called by owner routes; loads the session once per page load
  const ensureSession = useCallback(() => {
    if (status === 'idle') refresh()
  }, [status, refresh])

  const signIn = useCallback((profile) => {
    setOwner(profile)
    setAuthSource('signin')
    setStatus('authenticated')
  }, [])

  const signOut = useCallback(async () => {
    try {
      await api.logout()
    } finally {
      setOwner(null)
      setAuthSource(null)
      setStatus('anonymous')
      localStorage.removeItem(SELECTED_VEHICLE_KEY)
    }
  }, [])

  const setSelectedVehicleId = useCallback((vehicleId) => {
    setSelectedVehicleIdState(vehicleId)
    if (vehicleId) localStorage.setItem(SELECTED_VEHICLE_KEY, String(vehicleId))
  }, [])

  // selected vehicle must belong to the owner; otherwise fall back to the first
  const vehicles = useMemo(() => owner?.vehicles ?? [], [owner])
  const vehicle = useMemo(() => (
    vehicles.find((v) => v.vehicleID === selectedVehicleId)
      ?? vehicles.find((v) => v.status === 'active')
      ?? vehicles[0]
      ?? null
  ), [vehicles, selectedVehicleId])

  const value = useMemo(() => ({
    owner, status, authSource, vehicle, vehicles, refresh, ensureSession, signIn, signOut, setSelectedVehicleId,
  }), [owner, status, authSource, vehicle, vehicles, refresh, ensureSession, signIn, signOut, setSelectedVehicleId])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>')
  return context
}
