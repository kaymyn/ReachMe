// Account and Vehicle Settings plus its sub-screens.
// Sub-screens (phone, email, password, vehicles, deactivate) are not in Figma;
// they reuse the Figma field, button, and card components (inferred additions).
import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { api } from '../../api/client'
import { useAuth } from '../../auth/AuthContext'
import { HeroCompact } from '../../components/Hero'
import { OwnerScreen } from '../../components/layout'
import { vehicleStatus } from '../../lib/vehicleStatus'
import { CarArt } from '../../components/CarArt'
import { VehicleLookPicker } from '../../components/VehicleLookPicker'
import {
  Alert, Badge, Button, Card, ConfirmDialog, Content, Field, Guidance, Intro, PasswordField, SettingsRow,
} from '../../components/ui'
import { formatPhone } from '../../lib/format'
import { useTitle } from '../../lib/useTitle'

const BACK_TO_SETTINGS = { to: '/settings', text: 'Settings', label: 'Back to settings' }

function notificationSummary(owner) {
  if (owner.notificationPreference === 'SMS') {
    return owner.smsEnabled ? 'SMS · Primary method' : 'SMS · Waiting for consent'
  }
  if (owner.notificationPreference === 'Email') return 'Email · Primary method'
  return 'Not set up yet'
}

/** Figma "Vehicle Owner · Account and Vehicle Settings". */
export function Settings() {
  useTitle('Settings')
  const { owner, vehicle, refresh, signOut } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [flash] = useState(location.state?.flash ?? null)
  const [dialog, setDialog] = useState(null) // 'qr' | 'sms' | 'logout'
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(null)

  const run = async (action, successMessage) => {
    setBusy(true)
    setError(null)
    try {
      await action()
      await refresh()
      setDialog(null)
      setDone(successMessage)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const logout = async () => {
    setBusy(true)
    await signOut()
    navigate('/login', { replace: true })
  }

  const status = vehicleStatus(vehicle)
  const showPlate = vehicle?.licensePlate && vehicle.licensePlate !== vehicle.displayName
  const qrActive = vehicle?.qrStatus === 'active'

  return (
    <OwnerScreen hero={<HeroCompact />}>
      <Content>
        <Intro
          title="Account and Vehicle Settings"
          subtitle={vehicle ? `Manage your details and ${vehicle.displayName}.` : 'Manage your details.'}
        />
        <Alert tone="success">{done ?? flash}</Alert>

        <section className="settings-group" aria-labelledby="account-heading">
          <h2 id="account-heading" className="settings-group__heading">
            ACCOUNT <small>Private · Only you</small>
          </h2>
          <div className="settings-card">
            <SettingsRow title="Update phone number" subtitle={formatPhone(owner.phoneNumber)} to="/settings/phone" />
            <div className="settings-divider" />
            <SettingsRow title={owner.emailAddress ? 'Update email address' : 'Add email address'}
              subtitle={owner.emailAddress ?? 'No email address on file'} to="/settings/email" />
            <div className="settings-divider" />
            <SettingsRow title="Change password" to="/settings/password" />
          </div>
        </section>

        <section className="settings-group" aria-labelledby="vehicle-heading">
          <h2 id="vehicle-heading" className="settings-group__heading">VEHICLE &amp; QR CODE</h2>
          <div className="settings-card">
            {vehicle && (
              <>
                <div className="settings-vehicle">
                  <div>
                    <p className="settings-vehicle__name">{vehicle.displayName}</p>
                    {showPlate && <p className="settings-vehicle__plate">{vehicle.licensePlate}</p>}
                  </div>
                  <Badge tone={status.tone}>{status.label}</Badge>
                </div>
                <div className="settings-divider" />
              </>
            )}
            <SettingsRow title={vehicle ? 'Manage registered vehicles' : 'Register a vehicle'}
              to={vehicle ? '/settings/vehicles' : '/vehicles/new'} />
            {vehicle && (
              <>
                <SettingsRow title={qrActive ? 'Replace QR Code' : 'Generate new QR Code'} to="/qr?replace=1" />
                <SettingsRow title="Deactivate vehicle QR code" danger disabled={!qrActive}
                  onClick={() => { setError(null); setDialog('qr') }} />
              </>
            )}
          </div>
        </section>

        <div className="settings-card">
          <SettingsRow title="Notification Preferences" subtitle={notificationSummary(owner)}
            to="/settings/notifications" />
        </div>

        <section className="settings-group" aria-labelledby="deactivation-heading">
          <h2 id="deactivation-heading" className="settings-group__heading settings-group__heading--danger">
            DEACTIVATION
          </h2>
          <div className="settings-card settings-card--danger">
            <SettingsRow title="Deactivate phone number" danger disabled={!owner.smsConsent}
              subtitle={owner.smsConsent ? undefined : 'SMS alerts are already off'}
              onClick={() => { setError(null); setDialog('sms') }} />
            <SettingsRow title="Deactivate account" danger to="/settings/deactivate" />
          </div>
        </section>

        <Button variant="secondary" onClick={() => setDialog('logout')}>Log Out</Button>

        <ConfirmDialog
          open={dialog === 'qr'}
          title="Deactivate this QR code?"
          confirmLabel="Deactivate QR Code"
          danger
          busy={busy}
          error={error}
          onCancel={() => setDialog(null)}
          onConfirm={() => run(() => api.deactivateQr(vehicle.vehicleID),
            'The QR code is inactive. Reporters who scan it will be told it is no longer active.')}
        >
          <p>People will no longer be able to send reports by scanning this vehicle’s current code. You can generate a new code later.</p>
        </ConfirmDialog>
        <ConfirmDialog
          open={dialog === 'sms'}
          title="Deactivate phone number for alerts?"
          confirmLabel="Turn Off SMS Alerts"
          danger
          busy={busy}
          error={error}
          onCancel={() => setDialog(null)}
          onConfirm={() => run(() => api.setSmsConsent(owner.ownerID, false),
            'SMS alerts are off. Your phone number is still used to log in.')}
        >
          <p>ReachMe will stop using {formatPhone(owner.phoneNumber)} for report alerts and record that you withdrew SMS consent.</p>
          <p>{owner.emailAddress ? 'Email becomes your primary method.' : 'Add an email address to keep receiving alerts.'} Your number is still used to log in.</p>
        </ConfirmDialog>
        <ConfirmDialog
          open={dialog === 'logout'}
          title="Log out of ReachMe?"
          confirmLabel="Log Out"
          busy={busy}
          onCancel={() => setDialog(null)}
          onConfirm={logout}
        >
          <p>You’ll need your email or phone number and password to log back in.</p>
        </ConfirmDialog>
      </Content>
    </OwnerScreen>
  )
}

/** Shared single-field edit screen. */
function useSaveAndReturn() {
  const navigate = useNavigate()
  const { refresh } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})

  const save = async (action, flash) => {
    if (busy) return
    setBusy(true)
    setError(null)
    setFieldErrors({})
    try {
      await action()
      await refresh()
      navigate('/settings', { replace: true, state: { flash } })
    } catch (err) {
      setError(err.message)
      setFieldErrors(err.fieldErrors ?? {})
      setBusy(false)
    }
  }
  return { busy, error, fieldErrors, save }
}

export function EditPhone() {
  useTitle('Update phone number')
  const { owner } = useAuth()
  const [phone, setPhone] = useState(formatPhone(owner.phoneNumber))
  const { busy, error, fieldErrors, save } = useSaveAndReturn()
  const [localError, setLocalError] = useState(null)

  const onSubmit = (event) => {
    event.preventDefault()
    if (phone.replace(/\D/g, '').length < 10) { setLocalError('Enter a valid phone number.'); return }
    setLocalError(null)
    save(() => api.updateAccount({ phoneNumber: phone }), 'Your phone number was updated.')
  }

  return (
    <OwnerScreen hero={<HeroCompact back={BACK_TO_SETTINGS} />}>
      <Content>
        <Intro title="Update phone number" subtitle="Used to log in and for SMS alerts." />
        <form className="form" onSubmit={onSubmit} noValidate>
          <Field label="Phone number" type="tel" inputMode="tel" autoComplete="tel" value={phone}
            onChange={setPhone} maxLength={30} error={localError ?? fieldErrors.phoneNumber} />
          {owner.smsConsent && (
            <Guidance>Changing your number turns SMS alerts off until you give consent for the new number.</Guidance>
          )}
          <Alert>{error}</Alert>
          <Button type="submit" busy={busy}>Save Phone Number</Button>
        </form>
      </Content>
    </OwnerScreen>
  )
}

export function EditEmail() {
  useTitle('Update email address')
  const { owner } = useAuth()
  const [email, setEmail] = useState(owner.emailAddress ?? '')
  const { busy, error, fieldErrors, save } = useSaveAndReturn()
  const [localError, setLocalError] = useState(null)
  const emailIsPrimary = owner.notificationPreference === 'Email'

  const onSubmit = (event) => {
    event.preventDefault()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) { setLocalError('Enter a valid email address.'); return }
    setLocalError(null)
    save(() => api.updateAccount({ emailAddress: email.trim() }), 'Your email address was updated.')
  }

  return (
    <OwnerScreen hero={<HeroCompact back={BACK_TO_SETTINGS} />}>
      <Content>
        <Intro title={owner.emailAddress ? 'Update email address' : 'Add email address'}
          subtitle="Used to log in and for email alerts." />
        <form className="form" onSubmit={onSubmit} noValidate>
          <Field label="Email address" type="email" inputMode="email" autoComplete="email" value={email}
            onChange={setEmail} maxLength={255} error={localError ?? fieldErrors.emailAddress} />
          <Alert>{error}</Alert>
          <Button type="submit" busy={busy}>Save Email Address</Button>
          {owner.emailAddress && (
            <Button variant="secondary" disabled={busy || emailIsPrimary}
              onClick={() => save(() => api.updateAccount({ removeEmail: true }), 'Your email address was removed.')}>
              Remove Email Address
            </Button>
          )}
          {owner.emailAddress && emailIsPrimary && (
            <p className="footnote">Email is your notification method, so it can’t be removed. Switch to SMS first.</p>
          )}
        </form>
      </Content>
    </OwnerScreen>
  )
}

export function ChangePassword() {
  useTitle('Change password')
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState({})
  const { busy, error, save } = useSaveAndReturn()

  const onSubmit = (event) => {
    event.preventDefault()
    const found = {}
    if (!current) found.current = 'Enter your current password.'
    if (next.length < 8) found.next = 'Use at least 8 characters.'
    if (confirm !== next) found.confirm = 'Passwords do not match.'
    setErrors(found)
    if (Object.keys(found).length) return
    save(() => api.changePassword(current, next), 'Your password was changed. Other devices were logged out.')
  }

  return (
    <OwnerScreen hero={<HeroCompact back={BACK_TO_SETTINGS} />}>
      <Content>
        <Intro title="Change password" subtitle="You’ll stay logged in on this device." />
        <form className="form" onSubmit={onSubmit} noValidate>
          <PasswordField labelSize="inline" label="Current password" value={current} onChange={setCurrent}
            autoComplete="current-password" error={errors.current} />
          <PasswordField labelSize="inline" label="New password" value={next} onChange={setNext}
            autoComplete="new-password" hint="At least 8 characters." error={errors.next} />
          <PasswordField labelSize="inline" label="Confirm new password" value={confirm} onChange={setConfirm}
            autoComplete="new-password" error={errors.confirm} />
          <Alert>{error}</Alert>
          <Button type="submit" busy={busy}>Change Password</Button>
        </form>
      </Content>
    </OwnerScreen>
  )
}

function VehicleEditor({ vehicle, selected, onSelect }) {
  const { refresh } = useAuth()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(vehicle.vehicleName ?? '')
  const [plate, setPlate] = useState(vehicle.licensePlate ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const status = vehicleStatus(vehicle)

  const update = (changes) => api.updateVehicle(vehicle.vehicleID, {
    vehicleName: vehicle.vehicleName,
    licensePlate: vehicle.licensePlate,
    bodyType: vehicle.bodyType,
    color: vehicle.color,
    ...changes,
  })

  const save = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await update({ vehicleName: name.trim() || null, licensePlate: plate.trim() || null })
      await refresh()
      setEditing(false)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const saveLook = async (look) => {
    setBusy(true)
    setError(null)
    try {
      await update(look)
      await refresh()
      setPickerOpen(false)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="vehicle-card">
      <div className="vehicle-summary">
        <div>
          <p className="vehicle-summary__name">{vehicle.displayName}</p>
          {vehicle.licensePlate && vehicle.licensePlate !== vehicle.displayName && (
            <p className="vehicle-summary__plate">{vehicle.licensePlate}</p>
          )}
        </div>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>
      <div className="vehicle-preview">
        <CarArt type={vehicle.bodyType} color={vehicle.color} />
      </div>
      <VehicleLookPicker
        open={pickerOpen}
        value={vehicle}
        busy={busy}
        error={pickerOpen ? error : null}
        onClose={() => { setPickerOpen(false); setError(null) }}
        onApply={saveLook}
      />
      {editing ? (
        <form className="form" onSubmit={save} noValidate>
          <Field label="Vehicle Name · Optional" value={name} onChange={setName} maxLength={60} />
          <Field label="Vehicle license plate · Optional" value={plate} onChange={setPlate} maxLength={20} />
          <Alert>{error}</Alert>
          <Button type="submit" busy={busy}>Save Vehicle</Button>
          <Button variant="secondary" onClick={() => setEditing(false)} disabled={busy}>Cancel</Button>
        </form>
      ) : (
        <div className="form">
          {selected
            ? <Button variant="secondary" disabled>Selected vehicle</Button>
            : <Button onClick={() => onSelect(vehicle.vehicleID)}>Select This Vehicle</Button>}
          <Button variant="secondary" onClick={() => setPickerOpen(true)}>Change Type &amp; Color</Button>
          <Button variant="secondary" onClick={() => setEditing(true)}>Edit Details</Button>
        </div>
      )}
    </Card>
  )
}

export function ManageVehicles() {
  useTitle('Registered vehicles')
  const { vehicles, vehicle, setSelectedVehicleId } = useAuth()
  return (
    <OwnerScreen hero={<HeroCompact back={BACK_TO_SETTINGS} />}>
      <Content>
        <Intro title="Registered vehicles" subtitle="Reports, history, and QR codes follow the selected vehicle." />
        {vehicles.map((v) => (
          <VehicleEditor key={v.vehicleID} vehicle={v} selected={v.vehicleID === vehicle?.vehicleID}
            onSelect={setSelectedVehicleId} />
        ))}
        <Button variant="secondary" to="/vehicles/new">Register Another Vehicle</Button>
      </Content>
    </OwnerScreen>
  )
}

export function DeactivateAccount() {
  useTitle('Deactivate account')
  const navigate = useNavigate()
  const { signOut } = useAuth()
  const [password, setPassword] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const deactivate = async () => {
    setBusy(true)
    setError(null)
    try {
      await api.deactivateAccount(password)
      await signOut().catch(() => {})
      navigate('/', { replace: true })
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <OwnerScreen hero={<HeroCompact back={BACK_TO_SETTINGS} />}>
      <Content>
        <Intro title="Deactivate account" subtitle="This turns off your account, vehicles, and QR codes." />
        <Card>
          <p className="body-text">
            Reporters will no longer be able to reach you, and you won’t be able to log in. Your past reports are kept,
            not deleted. Reactivation isn’t available in the app.
          </p>
        </Card>
        <form className="form" onSubmit={(event) => { event.preventDefault(); if (password) setConfirmOpen(true) }} noValidate>
          <PasswordField labelSize="inline" label="Confirm with your password" value={password}
            onChange={setPassword} autoComplete="current-password" />
          <Button type="submit" variant="danger" disabled={!password}>Deactivate Account</Button>
        </form>
        <ConfirmDialog
          open={confirmOpen}
          title="Deactivate your account?"
          confirmLabel="Yes, Deactivate"
          danger
          busy={busy}
          error={error}
          onCancel={() => { setConfirmOpen(false); setError(null) }}
          onConfirm={deactivate}
        >
          <p>All of your QR codes stop working immediately and you will be logged out.</p>
        </ConfirmDialog>
      </Content>
    </OwnerScreen>
  )
}
