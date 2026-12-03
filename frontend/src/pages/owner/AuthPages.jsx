// Owner Home, Login, and Create Account.
import { useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { api } from '../../api/client'
import { useAuth } from '../../auth/AuthContext'
import { HeroLarge } from '../../components/Hero'
import {
  Alert, Button, Content, Field, Guidance, Intro, PasswordField, RowAction, TextLink,
} from '../../components/ui'
import { useTitle } from '../../lib/useTitle'
import lockKeyhole from '../../assets/figma/lock-keyhole.svg'
import logIn from '../../assets/figma/log-in.svg'
import userRoundPlus from '../../assets/figma/user-round-plus.svg'

/** Only allow in-app redirects after login (no open redirects). */
function safeNext(value) {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/dashboard'
}

/** Figma "ReachMe Vehicle Owner · Home". */
export function OwnerHome() {
  useTitle(null)
  return (
    <div className="screen">
      <HeroLarge variant="reach" />
      <Content className="welcome">
        <h1 className="welcome__title">Stay connected to your vehicle</h1>
        <p className="welcome__subtitle">Receive helpful alerts and manage your vehicle in one place.</p>
        <div className="welcome__actions">
          <RowAction primary icon={logIn} label="Log In" to="/login" />
          <RowAction icon={userRoundPlus} label="Create Account" to="/create-account" />
        </div>
        <p className="privacy-line">
          <img src={lockKeyhole} alt="" width="14" height="14" />
          Stay reachable. Keep your details private.
        </p>
      </Content>
    </div>
  )
}

/** Figma "Vehicle Owner · Owner Login". */
export function Login() {
  useTitle('Log In')
  const { signIn } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState(null)
  const [info, setInfo] = useState(null)
  const [busy, setBusy] = useState(false)

  const onSubmit = async (event) => {
    event.preventDefault()
    const next = {}
    if (!identifier.trim()) next.identifier = 'Enter your email or phone number.'
    if (!password) next.password = 'Enter your password.'
    setErrors(next)
    setFormError(null)
    if (Object.keys(next).length || busy) return

    setBusy(true)
    try {
      const { owner } = await api.login(identifier.trim(), password)
      // navigate first so the login page's "already signed in" redirect
      // doesn't race the requested destination (both updates batch)
      navigate(safeNext(params.get('next')), { replace: true })
      signIn(owner)
    } catch (error) {
      setFormError(error.message)
      setPassword('')
      setBusy(false)
    }
  }

  return (
    <div className="screen">
      <HeroLarge variant="login" />
      <Content>
        <Intro title="Welcome back" subtitle="Log in to your vehicle owner account." />
        <form className="form" onSubmit={onSubmit} noValidate>
          <Field
            labelSize="inline"
            label="Email or phone number"
            value={identifier}
            onChange={setIdentifier}
            autoComplete="username"
            error={errors.identifier}
          />
          <PasswordField
            labelSize="inline"
            label="Password"
            value={password}
            onChange={setPassword}
            autoComplete="current-password"
            error={errors.password}
          />
          <Alert>{formError}</Alert>
          <Alert tone="info">{info}</Alert>
          <TextLink
            onClick={() => setInfo(
              'Password reset by email or text isn’t available yet because no messaging provider is set up. '
              + 'If you’re signed in on another device, you can change your password in Settings.',
            )}
          >
            Forgot Password?
          </TextLink>
          <Button type="submit" busy={busy}>{busy ? 'Logging in…' : 'Log In'}</Button>
          <TextLink to="/create-account">Create an Account</TextLink>
        </form>
      </Content>
    </div>
  )
}

/** Figma "Vehicle Owner · Create Owner Account". */
export function CreateAccount() {
  useTitle('Create Owner Account')
  const { signIn } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState({ name: '', phoneNumber: '', emailAddress: '', password: '', confirm: '' })
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState(null)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)

  const set = (key) => (value) => setForm((current) => ({ ...current, [key]: value }))

  const validate = () => {
    const next = {}
    if (!form.name.trim()) next.name = 'Enter your name.'
    if (form.phoneNumber.replace(/\D/g, '').length < 10) next.phoneNumber = 'Enter a valid phone number.'
    if (form.emailAddress.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.emailAddress.trim())) {
      next.emailAddress = 'Enter a valid email address.'
    }
    if (form.password.length < 8) next.password = 'Use at least 8 characters.'
    if (form.confirm !== form.password) next.confirm = 'Passwords do not match.'
    return next
  }

  const onSubmit = async (event) => {
    event.preventDefault()
    const next = validate()
    setErrors(next)
    setFormError(null)
    if (Object.keys(next).length || inFlight.current) return

    inFlight.current = true
    setBusy(true)
    try {
      const { owner } = await api.register({
        name: form.name.trim(),
        phoneNumber: form.phoneNumber.trim(),
        emailAddress: form.emailAddress.trim() || null,
        password: form.password,
      })
      navigate('/vehicles/new?setup=1', { replace: true })
      signIn(owner)
    } catch (error) {
      setFormError(error.message)
      setErrors(error.fieldErrors ?? {})
      setBusy(false)
      inFlight.current = false
    }
  }

  return (
    <div className="screen">
      <HeroLarge variant="account" back={{ to: '/', label: 'Back to ReachMe home' }} />
      <Content className="content--account">
        <Intro title="Create Owner Account" subtitle="Stay reachable. Keep your details private." />
        <form className="form form--account" onSubmit={onSubmit} noValidate>
          <Field label="Name" value={form.name} onChange={set('name')} autoComplete="name"
            maxLength={100} error={errors.name} />
          <Field label="Phone number" value={form.phoneNumber} onChange={set('phoneNumber')}
            type="tel" inputMode="tel" autoComplete="tel" maxLength={30} error={errors.phoneNumber} />
          <Field label="Email address · Optional" value={form.emailAddress} onChange={set('emailAddress')}
            type="email" inputMode="email" autoComplete="email" maxLength={255} error={errors.emailAddress} />
          <PasswordField labelSize="inline" label="Password" value={form.password} onChange={set('password')}
            autoComplete="new-password" hint="At least 8 characters." error={errors.password} />
          <PasswordField labelSize="inline" label="Confirm password" value={form.confirm} onChange={set('confirm')}
            autoComplete="new-password" error={errors.confirm} />
          <Guidance>
            Your contact information is never shown directly to reporters. ReachMe keeps your personal details private.
          </Guidance>
          <Alert>{formError}</Alert>
          <Button type="submit" busy={busy}>{busy ? 'Creating account…' : 'Continue'}</Button>
          <TextLink to="/login">Already have an account? Log In</TextLink>
        </form>
      </Content>
    </div>
  )
}
