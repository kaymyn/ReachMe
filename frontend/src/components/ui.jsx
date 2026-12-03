// Reusable ReachMe building blocks (cards, buttons, fields, badges, states).
import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import arrowUpRight from '../assets/figma/arrow-up-right.svg'
import arrowUpRightWhite from '../assets/figma/arrow-up-right-white.svg'
import chevronRight from '../assets/figma/chevron-right.svg'
import chevronRightDanger from '../assets/figma/chevron-right-danger.svg'
import eyeOff from '../assets/figma/eye-off.svg'
import lockGreen from '../assets/figma/lock-keyhole-green.svg'

/** Screen body below a hero. */
export function Content({ children, className = '', as: Tag = 'main' }) {
  return <Tag className={`content ${className}`}>{children}</Tag>
}

/** Page title + subtitle ("Introduction" in Figma). */
export function Intro({ title, subtitle, size = 26 }) {
  return (
    <div className="intro">
      <h1 className="intro__title" style={size !== 26 ? { fontSize: size } : undefined}>{title}</h1>
      {subtitle && <p className="intro__subtitle">{subtitle}</p>}
    </div>
  )
}

export function Card({ children, className = '', as: Tag = 'div', ...rest }) {
  return <Tag className={`card ${className}`} {...rest}>{children}</Tag>
}

export function IconWell({ src, size = 34, iconSize = 21 }) {
  return (
    <span className="icon-well" style={{ width: size, height: size }}>
      <img src={src} alt="" width={iconSize} height={iconSize} />
    </span>
  )
}

/** Square issue tile used on the reporter home and damage screens. */
export function Tile({ icon, label, onClick, tall = false, selected = false, disabled = false }) {
  return (
    <button
      type="button"
      className={`tile${tall ? ' tile--tall' : ''}${selected ? ' tile--selected' : ''}`}
      onClick={onClick}
      disabled={disabled}
    >
      <span className="tile__symbols">
        <IconWell src={icon} />
        <img src={arrowUpRight} alt="" width="16" height="16" />
      </span>
      <span className="tile__label">{label}</span>
    </button>
  )
}

/**
 * Wide row action with an icon well, label, and arrow (Log In, Create Account,
 * Something Else..., Submit). Renders a Link when `to` is set.
 */
export function RowAction({
  icon, label, to, onClick, primary = false, centered = false, arrow = true,
  type = 'button', disabled = false, busy = false, className = '',
}) {
  const classes = `row-action${primary ? ' row-action--primary' : ''}${centered ? ' row-action--centered' : ''} ${className}`
  const inner = (
    <>
      {icon && <IconWell src={icon} iconSize={22} />}
      <span className="row-action__label">{busy ? <Spinner light={primary} /> : null}{label}</span>
      {arrow
        ? <img src={primary ? arrowUpRightWhite : arrowUpRight} alt="" width="16" height="16" />
        : <span className="row-action__spacer" />}
    </>
  )
  if (to) return <Link to={to} className={classes}>{inner}</Link>
  return (
    <button type={type} className={classes} onClick={onClick} disabled={disabled || busy} aria-busy={busy || undefined}>
      {inner}
    </button>
  )
}

/** Full-width 56px action button: primary (blue), secondary (white), danger. */
export function Button({
  children, variant = 'primary', type = 'button', busy = false, disabled = false, to,
  className = '', ...rest
}) {
  const classes = `button button--${variant} ${className}`
  if (to) return <Link to={to} className={classes} {...rest}>{children}</Link>
  return (
    <button
      type={type}
      className={classes}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {busy && <Spinner light={variant === 'primary'} />}
      {children}
    </button>
  )
}

export function TextLink({ children, to, onClick, className = '' }) {
  if (to) return <Link to={to} className={`text-link ${className}`}>{children}</Link>
  return <button type="button" onClick={onClick} className={`text-link ${className}`}>{children}</button>
}

/** Labeled input card. Label sits above the value like the Figma fields. */
export function Field({
  label, value, onChange, error, hint, type = 'text', autoComplete, inputMode,
  placeholder, required = false, maxLength, name, trailing, labelSize = 'small',
  autoFocus, multiline = false, rows = 6,
}) {
  const id = useId()
  const errorId = `${id}-error`
  const hintId = `${id}-hint`
  const describedBy = [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(' ') || undefined
  const InputTag = multiline ? 'textarea' : 'input'
  return (
    <div className="field-wrap">
      <label
        className={`field${error ? ' field--error' : ''}${multiline ? ' field--multiline' : ''} field--label-${labelSize}`}
        htmlFor={id}
      >
        <span className="field__body">
          {/* inline: Figma login fields show the label as the placeholder */}
          <span className={labelSize === 'inline' && !value ? 'visually-hidden' : 'field__label'}>
            {label}
          </span>
          <InputTag
            id={id}
            name={name}
            className="field__input"
            type={multiline ? undefined : type}
            rows={multiline ? rows : undefined}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            autoComplete={autoComplete}
            inputMode={inputMode}
            placeholder={placeholder ?? (labelSize === 'inline' ? label : undefined)}
            required={required}
            maxLength={maxLength}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            autoFocus={autoFocus}
          />
        </span>
        {trailing}
      </label>
      {hint && !error && <p id={hintId} className="field-hint">{hint}</p>}
      {error && <p id={errorId} className="field-error" role="alert">{error}</p>}
    </div>
  )
}

/** Password field with the Figma eye-off toggle. */
export function PasswordField(props) {
  const [visible, setVisible] = useState(false)
  return (
    <Field
      {...props}
      type={visible ? 'text' : 'password'}
      trailing={(
        <button
          type="button"
          className="field__toggle"
          onClick={(event) => { event.preventDefault(); setVisible((v) => !v) }}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
        >
          {visible ? <EyeIcon /> : <img src={eyeOff} alt="" width="18" height="18" />}
        </button>
      )}
    />
  )
}

// Inferred: Figma only provides eye-off; this "eye" matches its 1.7 stroke style.
function EyeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#697783" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

const BADGE_TONES = {
  active: 'badge--accent',
  new: 'badge--info',
  viewed: 'badge--neutral',
  disabled: 'badge--info',
  inactive: 'badge--danger',
  replaced: 'badge--neutral',
  enabled: 'badge--accent',
}

export function Badge({ tone, children }) {
  return <span className={`badge ${BADGE_TONES[tone] ?? 'badge--neutral'}`}>{children}</span>
}

/** Green privacy / guidance panel with an icon. */
export function Guidance({ icon = lockGreen, children }) {
  return (
    <div className="guidance">
      <img src={icon} alt="" width="17" height="17" />
      <p>{children}</p>
    </div>
  )
}

export function Spinner({ light = false, label }) {
  return (
    <span className={`spinner${light ? ' spinner--light' : ''}`} role={label ? 'status' : undefined}>
      {label && <span className="visually-hidden">{label}</span>}
    </span>
  )
}

export function LoadingState({ label = 'Loading…' }) {
  return (
    <div className="state state--loading" role="status" aria-live="polite">
      <Spinner />
      <span>{label}</span>
    </div>
  )
}

export function ErrorState({ title = 'Something went wrong', message, onRetry, action }) {
  return (
    <div className="state state--error" role="alert">
      <p className="state__title">{title}</p>
      {message && <p className="state__message">{message}</p>}
      {onRetry && <Button variant="secondary" onClick={onRetry}>Try again</Button>}
      {action}
    </div>
  )
}

export function EmptyState({ title, message, action }) {
  return (
    <div className="state state--empty">
      <p className="state__title">{title}</p>
      {message && <p className="state__message">{message}</p>}
      {action}
    </div>
  )
}

/** Inline form-level alert. */
export function Alert({ tone = 'error', children }) {
  if (!children) return null
  return (
    <div className={`alert alert--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  )
}

/** One row inside a grouped settings card. */
export function SettingsRow({ title, subtitle, to, onClick, danger = false, disabled = false }) {
  const inner = (
    <>
      <span className="settings-row__text">
        <span className={`settings-row__title${danger ? ' settings-row__title--danger' : ''}`}>{title}</span>
        {subtitle && <span className="settings-row__subtitle">{subtitle}</span>}
      </span>
      <img src={danger ? chevronRightDanger : chevronRight} alt="" width="16" height="16" />
    </>
  )
  if (to) return <Link to={to} className="settings-row">{inner}</Link>
  return (
    <button type="button" className="settings-row" onClick={onClick} disabled={disabled}>
      {inner}
    </button>
  )
}

/** Accessible confirmation dialog for destructive actions. */
export function ConfirmDialog({
  open, title, children, confirmLabel, onConfirm, onCancel, busy = false, danger = false, error,
}) {
  const dialogRef = useRef(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal?.()
    if (!open && dialog.open) dialog.close?.()
  }, [open])

  return (
    <dialog
      ref={dialogRef}
      className="dialog"
      aria-labelledby="dialog-title"
      onCancel={(event) => { event.preventDefault(); if (!busy) onCancel() }}
    >
      {open && (
        <div className="dialog__body">
          <h2 id="dialog-title" className="dialog__title">{title}</h2>
          <div className="dialog__text">{children}</div>
          <Alert>{error}</Alert>
          <div className="dialog__actions">
            <Button variant={danger ? 'danger' : 'primary'} busy={busy} onClick={onConfirm}>
              {confirmLabel}
            </Button>
            <Button variant="secondary" onClick={onCancel} disabled={busy}>Cancel</Button>
          </div>
        </div>
      )}
    </dialog>
  )
}
