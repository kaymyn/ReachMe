// Vehicle Registration, Notification Preferences, SMS Consent.
// With ?setup=1 these run as the new-owner onboarding sequence:
// Create Account -> Vehicle -> Notifications -> (SMS consent) -> Dashboard
import { useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import { api } from '../../api/client'
import { useAuth } from '../../auth/AuthContext'
import { CarArt } from '../../components/CarArt'
import { HeroCompact } from '../../components/Hero'
import { VehicleLookPicker } from '../../components/VehicleLookPicker'
import { OwnerScreen } from '../../components/layout'
import {
  Alert, Badge, Button, Card, Content, Field, Guidance, IconWell, Intro,
} from '../../components/ui'
import { formatPhone } from '../../lib/format'
import { useTitle } from '../../lib/useTitle'
import mail from '../../assets/figma/mail.svg'
import qrGreen from '../../assets/figma/qr-code-green.svg'
import radioSelected from '../../assets/figma/radio-selected.svg'
import smartphone from '../../assets/figma/smartphone.svg'
import smartphoneConsent from '../../assets/figma/smartphone-consent.svg'

function useSetup() {
  const [params] = useSearchParams()
  return params.get('setup') === '1'
}

/** Figma "Vehicle Owner · Vehicle Registration". */
export function RegisterVehicle() {
  useTitle('Register your vehicle')
  const setup = useSetup()
  const navigate = useNavigate()
  const { refresh, setSelectedVehicleId } = useAuth()
  const [plate, setPlate] = useState('')
  const [name, setName] = useState('')
  const [look, setLook] = useState({ bodyType: null, color: null })
  const [pickerOpen, setPickerOpen] = useState(false)
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState(null)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)

  const onSubmit = async (event) => {
    event.preventDefault()
    if (inFlight.current) return
    const next = {}
    if (plate.trim() && !/^[A-Za-z0-9 -]{1,20}$/.test(plate.trim())) {
      next.licensePlate = 'Use letters, numbers, spaces, and dashes only.'
    }
    setErrors(next)
    setFormError(null)
    if (Object.keys(next).length) return

    inFlight.current = true
    setBusy(true)
    try {
      const { vehicle } = await api.registerVehicle({
        licensePlate: plate.trim() || null,
        vehicleName: name.trim() || null,
        bodyType: look.bodyType,
        color: look.color,
      })
      setSelectedVehicleId(vehicle.vehicleID)
      await refresh()
      navigate(setup ? '/settings/notifications?setup=1' : '/qr', { replace: true })
    } catch (error) {
      setFormError(error.message)
      setErrors(error.fieldErrors ?? {})
      setBusy(false)
      inFlight.current = false
    }
  }

  const chosen = Boolean(look.bodyType)
  const previewName = name.trim() || (chosen ? `${look.color} ${look.bodyType}` : 'Your vehicle')
  return (
    <div className="screen">
      <HeroCompact back={{ to: setup ? '/dashboard' : '/settings/vehicles', label: 'Back' }} />
      <Content>
        <Intro title="Register your vehicle" subtitle="One vehicle. A safer way to stay connected." />
        <form className="form" onSubmit={onSubmit} noValidate>
          <Field label="Vehicle license plate · Optional" value={plate} onChange={setPlate}
            autoComplete="off" maxLength={20} error={errors.licensePlate} />
          <Field label="Vehicle Name · Optional" value={name} onChange={setName}
            autoComplete="off" maxLength={60} placeholder="e.g. Silver Sedan" error={errors.vehicleName} />
          <Card
            as="button"
            type="button"
            className="vehicle-card vehicle-card--button"
            onClick={() => setPickerOpen(true)}
            aria-haspopup="dialog"
            aria-label={`Your vehicle: ${chosen ? `${look.color} ${look.bodyType}` : 'not customized'}. Choose type and color`}
          >
            <span className="vehicle-card__top">
              <span className="vehicle-card__label">YOUR VEHICLE</span>
              <span className="customize-pill">{chosen ? 'Change' : 'Choose type & color'}</span>
            </span>
            <span className="vehicle-preview vehicle-preview--large">
              <CarArt type={look.bodyType} color={look.color} />
            </span>
            <span className="vehicle-card__details">
              <span className="vehicle-summary__name">{previewName}</span>
              <span className="vehicle-summary__plate">{plate.trim().toUpperCase()}</span>
            </span>
          </Card>
          <VehicleLookPicker
            open={pickerOpen}
            value={look}
            onClose={() => setPickerOpen(false)}
            onApply={(next) => { setLook(next); setPickerOpen(false) }}
          />
          <Guidance icon={qrGreen}>
            Registration generates a unique vehicle QR code, so people can report an issue without seeing your contact information.
          </Guidance>
          <Alert>{formError}</Alert>
          <Button type="submit" busy={busy}>{busy ? 'Registering…' : 'Register Vehicle'}</Button>
        </form>
      </Content>
    </div>
  )
}

function MethodOption({ value, selected, onSelect, icon, title, contact, note, disabled }) {
  return (
    <label className={`method${selected ? ' method--selected' : ''}${disabled ? ' method--disabled' : ''}`}>
      <input
        type="radio"
        name="notification-method"
        value={value}
        checked={selected}
        onChange={() => onSelect(value)}
        disabled={disabled}
      />
      <span className="method__row">
        <IconWell src={icon} size={40} />
        <span className="method__text">
          <span className="method__title">{title}</span>
          <span className="method__contact">{contact}</span>
        </span>
        {selected
          ? <img src={radioSelected} alt="" width="23" height="23" />
          : <span className="radio" aria-hidden="true" />}
      </span>
      <p className="method__note">{note}</p>
    </label>
  )
}

/** Figma "Vehicle Owner · Notification Preferences". */
export function NotificationPreferences() {
  useTitle('Notification Preferences')
  const setup = useSetup()
  const navigate = useNavigate()
  const { owner, refresh } = useAuth()
  const hasEmail = Boolean(owner.emailAddress)
  const [method, setMethod] = useState(
    owner.notificationPreference ?? (hasEmail ? 'Email' : 'SMS'),
  )
  const [formError, setFormError] = useState(null)
  const [busy, setBusy] = useState(false)

  const smsNote = owner.smsEnabled
    ? 'SMS is enabled with your consent.'
    : 'SMS is disabled. Your consent is required before activation.'
  const selectedNote = 'Selected primary method for new report notifications.'

  const onSave = async () => {
    setFormError(null)
    // SMS cannot be activated without consent: ask for it first
    if (method === 'SMS' && !owner.smsConsent) {
      navigate(`/settings/sms${setup ? '?setup=1' : ''}`)
      return
    }
    setBusy(true)
    try {
      await api.setNotificationPreference(owner.ownerID, method)
      await refresh()
      navigate(setup ? '/dashboard' : '/settings', {
        replace: true,
        state: setup ? undefined : { flash: `${method} is now your primary notification method.` },
      })
    } catch (error) {
      setFormError(error.message)
      setBusy(false)
    }
  }

  return (
    <OwnerScreen hero={<HeroCompact back={{ to: setup ? '/dashboard' : '/settings', label: 'Back' }} />}>
      <Content>
        <Intro title="Notification Preferences" subtitle="Choose one primary way to receive vehicle alerts." />
        <div role="radiogroup" aria-label="Primary notification method" className="form">
          <MethodOption value="SMS" selected={method === 'SMS'} onSelect={setMethod}
            icon={smartphone} title="SMS" contact={formatPhone(owner.phoneNumber)}
            note={method === 'SMS' && owner.smsEnabled ? selectedNote : smsNote} />
          <MethodOption value="Email" selected={method === 'Email'} onSelect={setMethod}
            icon={mail} title="Email" disabled={!hasEmail}
            contact={owner.emailAddress ?? 'No email address on file'}
            note={hasEmail
              ? (method === 'Email' ? selectedNote : 'Receive new report alerts by email.')
              : 'Add an email address in Settings to use email alerts.'} />
        </div>
        <Guidance>
          Only one primary method can be active at a time. Your contact details are never shared with reporters.
        </Guidance>
        <Alert>{formError}</Alert>
        <Button onClick={onSave} busy={busy}>
          {method === 'SMS' && !owner.smsConsent ? 'Continue to SMS Consent' : 'Save Preferences'}
        </Button>
        <p className="footnote">
          ReachMe records an alert for your chosen method with every new report. Text and email delivery
          needs a messaging provider, which is not configured in this environment, so check Reports for new activity.
        </p>
      </Content>
    </OwnerScreen>
  )
}

/** Figma "Vehicle Owner · SMS Consent". */
export function SmsConsent() {
  useTitle('Enable SMS alerts?')
  const setup = useSetup()
  const navigate = useNavigate()
  const location = useLocation()
  const { owner, refresh } = useAuth()
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(null) // 'enable' | 'keep'
  const [formError, setFormError] = useState(null)

  if (!owner) return <Navigate to="/login" replace state={{ from: location }} />

  const done = (flash) => navigate(setup ? '/dashboard' : '/settings', {
    replace: true, state: setup ? undefined : { flash },
  })

  const enable = async () => {
    if (!agreed || busy) return
    setBusy('enable')
    setFormError(null)
    try {
      await api.setSmsConsent(owner.ownerID, true)
      await api.setNotificationPreference(owner.ownerID, 'SMS')
      await refresh()
      done('SMS alerts are enabled.')
    } catch (error) {
      setFormError(error.message)
      setBusy(null)
    }
  }

  const keepDisabled = async () => {
    if (busy) return
    setBusy('keep')
    setFormError(null)
    try {
      await api.setSmsConsent(owner.ownerID, false)
      // first-time setup: an owner with email falls back to email alerts
      if (owner.emailAddress && !owner.notificationPreference) {
        await api.setNotificationPreference(owner.ownerID, 'Email')
      }
      await refresh()
      done('SMS alerts stay disabled.')
    } catch (error) {
      setFormError(error.message)
      setBusy(null)
    }
  }

  const fallback = owner.emailAddress
    ? 'Email remains your primary method until you enable SMS.'
    : 'No alerts are active until you enable SMS or add an email address.'

  return (
    <div className="screen">
      <HeroCompact back={{ to: `/settings/notifications${setup ? '?setup=1' : ''}`, label: 'Back' }} />
      <Content>
        <Intro title="Enable SMS alerts?" subtitle="Your choice. Your vehicle notifications." />
        <Card className="sms-explainer">
          <div className="sms-explainer__status">
            <img src={smartphoneConsent} alt="" width="24" height="24" />
            <span className="sms-explainer__text">
              <span>SMS notifications</span>
              <span>{formatPhone(owner.phoneNumber)}</span>
            </span>
            {owner.smsEnabled ? <Badge tone="enabled">Enabled</Badge> : <Badge tone="disabled">Disabled</Badge>}
          </div>
          <p>
            ReachMe can send text messages when someone reports an issue with your vehicle. Message frequency depends on reports received.
          </p>
          <p>SMS may involve carrier or service charges. Message and data rates may apply.</p>
          <p className="sms-explainer__fine">
            You can disable SMS in Settings at any time. {fallback}
          </p>
        </Card>
        <label className="consent">
          <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
          <span>I agree to receive vehicle report SMS alerts and understand that charges may apply.</span>
        </label>
        {!agreed && <p className="footnote">Select the checkbox before agreeing to enable SMS.</p>}
        <Alert>{formError}</Alert>
        <Button onClick={enable} disabled={!agreed} busy={busy === 'enable'}>Agree and Enable SMS</Button>
        <Button variant="secondary" onClick={keepDisabled} busy={busy === 'keep'} disabled={busy === 'enable'}>
          Keep SMS Disabled
        </Button>
      </Content>
    </div>
  )
}
