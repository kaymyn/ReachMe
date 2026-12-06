// Public reporter flow: /report/:qrCode
//   index      -> choose an issue (Figma "ReachMe · Home")
//   damage     -> who committed the damage? (Figma "ReachMe · Damage")
//   insurance  -> contact & insurance details (Damage -> Myself), then details
//   details    -> additional information (+ optional contact), submits the report
//   thanks     -> thank-you (only after the backend confirms)
// No account is needed; the reporter stays anonymous unless they add contact info.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, Outlet, useLocation, useNavigate, useOutletContext, useParams } from 'react-router'
import { api } from '../../api/client'
import { HeroLarge, ThankYouArt } from '../../components/Hero'
import { useTitle } from '../../lib/useTitle'
import {
  Alert, Content, ErrorState, Field, Intro, LoadingState, RowAction, Tile,
} from '../../components/ui'
import { DAMAGE_CATEGORIES, REPORTER_TILES } from '../../lib/categories'
import { newSubmissionId } from '../../lib/format'
import speechBubble from '../../assets/figma/speech-bubble.svg'
import userRound from '../../assets/figma/user-round.svg'
import usersRound from '../../assets/figma/users-round.svg'

const EMPTY_DRAFT = {
  tileId: null,
  category: null,
  details: '',
  reporterContact: '',
  reporterName: '',
  insuranceCompany: '',
  policyNumber: '',
  submissionID: null,
}

const draftKey = (qrCode) => `reachme.reportDraft.${qrCode}`
const receiptKey = (qrCode) => `reachme.reportReceipt.${qrCode}`

function readSession(key, fallback) {
  try {
    const raw = sessionStorage.getItem(key)
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback
  } catch {
    return fallback
  }
}

const UNAVAILABLE_COPY = {
  qr_not_found: {
    title: 'We don’t recognize this QR code',
    message: 'Check that you scanned a ReachMe sticker. If the sticker is damaged, the owner may need a new one.',
  },
  qr_replaced: {
    title: 'This QR code was replaced',
    message: 'The vehicle owner replaced this code, so it can no longer receive reports. Look for a newer ReachMe sticker on the vehicle.',
  },
  qr_inactive: {
    title: 'This QR code is inactive',
    message: 'The vehicle owner turned off reports for this code.',
  },
}

/** Layout route: validates the QR token before any step is shown. */
export function ReportFlow() {
  const { qrCode } = useParams()
  const [lookup, setLookup] = useState({ state: 'loading', vehicle: null, error: null })
  const [draft, setDraftState] = useState(() => readSession(draftKey(qrCode), EMPTY_DRAFT))
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    api.getQr(qrCode, controller.signal)
      .then((vehicle) => setLookup({ state: 'ready', vehicle, error: null }))
      .catch((error) => {
        if (error.name === 'AbortError') return
        setLookup({ state: 'error', vehicle: null, error })
      })
    return () => controller.abort()
  }, [qrCode, attempt])

  const setDraft = useCallback((changes) => {
    setDraftState((current) => {
      const next = { ...current, ...changes }
      sessionStorage.setItem(draftKey(qrCode), JSON.stringify(next))
      return next
    })
  }, [qrCode])

  const resetDraft = useCallback(() => {
    sessionStorage.removeItem(draftKey(qrCode))
    setDraftState(EMPTY_DRAFT)
  }, [qrCode])

  const context = useMemo(() => ({
    qrCode, vehicle: lookup.vehicle, draft, setDraft, resetDraft,
  }), [qrCode, lookup.vehicle, draft, setDraft, resetDraft])

  if (lookup.state === 'loading') {
    return (
      <div className="screen">
        <HeroLarge variant="reach" />
        <Content><LoadingState label="Finding this vehicle…" /></Content>
      </div>
    )
  }

  if (lookup.state === 'error') {
    return <QrUnavailable error={lookup.error} onRetry={() => {
      setLookup({ state: 'loading', vehicle: null, error: null })
      setAttempt((n) => n + 1)
    }} />
  }

  return <Outlet context={context} />
}

function QrUnavailable({ error, onRetry }) {
  const copy = UNAVAILABLE_COPY[error.code]
  useTitle(copy ? copy.title : 'Connection problem')
  return (
    <div className="screen">
      <HeroLarge variant="reach" />
      <Content>
        {copy ? (
          <ErrorState title={copy.title} message={copy.message} />
        ) : (
          <ErrorState
            title="We couldn’t load this vehicle"
            message={error.message}
            onRetry={onRetry}
          />
        )}
      </Content>
    </div>
  )
}

function useReportContext() {
  return useOutletContext()
}

function VehicleLine({ vehicle }) {
  if (!vehicle) return null
  const plate = vehicle.licensePlate && vehicle.licensePlate !== vehicle.vehicleName
    ? ` · ${vehicle.licensePlate}`
    : ''
  return (
    <p className="reporter-vehicle">
      Reporting about <strong>{vehicle.vehicleName}{plate}</strong>
    </p>
  )
}

/** Step 1: choose an issue. */
export function ChooseIssue() {
  const { vehicle, draft, setDraft } = useReportContext()
  const navigate = useNavigate()
  useTitle('Report an Issue')

  const choose = (tile) => {
    setDraft({
      tileId: tile.id,
      category: tile.category,
      submissionID: draft.submissionID ?? newSubmissionId(),
    })
    navigate(tile.next)
  }

  const [parking, damage, lights, breakIn, other] = REPORTER_TILES
  return (
    <div className="screen">
      <HeroLarge variant="reach" vehicle={vehicle} />
      <Content className="content--reporter">
        <Intro title="Report an Issue" subtitle="What did you notice? Let the owner know." />
        <VehicleLine vehicle={vehicle} />
        <div className="tile-grid" role="group" aria-label="Issue type">
          {[parking, damage, lights, breakIn].map((tile) => (
            <Tile
              key={tile.id}
              icon={tile.icon}
              label={tile.label}
              selected={draft.tileId === tile.id}
              onClick={() => choose(tile)}
            />
          ))}
        </div>
        <RowAction
          icon={other.icon}
          label={other.label}
          centered
          className="row-action--other"
          onClick={() => choose(other)}
        />
      </Content>
    </div>
  )
}

/** Damage: who committed it? */
export function DamageResponsibility() {
  const { draft, setDraft, vehicle } = useReportContext()
  const navigate = useNavigate()
  useTitle('Who Committed the Damage?')

  if (draft.tileId !== 'damage') return <Navigate to=".." relative="path" replace />

  const choose = (who) => {
    setDraft({ category: DAMAGE_CATEGORIES[who] })
    navigate(who === 'self' ? '../insurance' : '../details', { relative: 'path' })
  }

  return (
    <div className="screen">
      <HeroLarge variant="damage" vehicle={vehicle} />
      <Content className="content--reporter">
        <Intro title="Who Committed the Damage?" subtitle="Select an option to continue." size={24} />
        <div className="damage-options" role="group" aria-label="Who committed the damage">
          <Tile tall icon={userRound} label="Myself"
            selected={draft.category === DAMAGE_CATEGORIES.self} onClick={() => choose('self')} />
          <Tile tall icon={usersRound} label="Someone Else"
            selected={draft.category === DAMAGE_CATEGORIES.other} onClick={() => choose('other')} />
        </div>
      </Content>
    </div>
  )
}

/** Shared submit logic: one in-flight request, success only on 2xx. */
// The Additional Information car drives off screen (the way it faces) before
// the thank-you screen, where it drives back in.
const DRIVE_OFF_MS = 800
const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// `beforeLeave` runs after the report is confirmed, before navigating
function useSubmitReport({ beforeLeave } = {}) {
  const { qrCode, draft, setDraft } = useReportContext()
  const navigate = useNavigate()
  const [state, setState] = useState({ submitting: false, error: null, fieldErrors: {} })
  const inFlight = useRef(false)

  const submit = async (fields) => {
    if (inFlight.current) return
    inFlight.current = true
    setState({ submitting: true, error: null, fieldErrors: {} })

    const submissionID = draft.submissionID ?? newSubmissionId()
    if (!draft.submissionID) setDraft({ submissionID })

    try {
      const receipt = await api.submitReport({ qrCode, category: draft.category, submissionID, ...fields })
      sessionStorage.setItem(receiptKey(qrCode), JSON.stringify(receipt))
      const arrival = beforeLeave ? await beforeLeave() : undefined
      // the thank-you screen clears the draft once it is showing
      navigate('../thanks', { relative: 'path', replace: true, state: arrival ? { arrival } : undefined })
    } catch (error) {
      // keep everything the reporter typed; they can fix it or retry
      const message = error.code?.startsWith('qr_')
        ? `${error.message} Your report was not sent.`
        : error.message
      setState({ submitting: false, error: message, fieldErrors: error.fieldErrors ?? {} })
      inFlight.current = false
    }
  }

  return { ...state, submit }
}

function SubmitButton({ label, submitting, disabled = false }) {
  return (
    <RowAction
      type="submit"
      primary
      centered
      arrow={false}
      icon={speechBubble}
      label={submitting ? 'Sending…' : label}
      busy={submitting}
      disabled={disabled}
      className="row-action--submit"
    />
  )
}

/** Additional information (+ optional reporter contact). */
export function AdditionalInformation() {
  const { draft, setDraft, vehicle } = useReportContext()
  const [departing, setDeparting] = useState(false)
  const driveOff = () => {
    if (prefersReducedMotion()) return undefined
    setDeparting(true)
    return new Promise((resolve) => { setTimeout(() => resolve('drive-in'), DRIVE_OFF_MS) })
  }
  const { submitting, error, fieldErrors, submit } = useSubmitReport({ beforeLeave: driveOff })
  useTitle('Additional Information')

  const selfReported = draft.category === DAMAGE_CATEGORIES.self
  if (!draft.category) return <Navigate to=".." relative="path" replace />
  // self-reported damage reaches this page only after the insurance step
  if (selfReported && !insuranceComplete(draft)) {
    return <Navigate to="../insurance" relative="path" replace />
  }

  const hasDetails = draft.details.trim().length > 0
  const onSubmit = (event) => {
    event.preventDefault()
    if (!hasDetails) return
    submit(selfReported
      ? {
        details: draft.details.trim(),
        reporterName: draft.reporterName.trim(),
        reporterContact: draft.reporterContact.trim(),
        insuranceCompany: draft.insuranceCompany.trim() || null,
        policyNumber: draft.policyNumber.trim() || null,
      }
      : {
        details: draft.details.trim(),
        reporterContact: draft.reporterContact.trim() || null,
      })
  }

  return (
    <div className="screen">
      <HeroLarge variant="additional" vehicle={vehicle} motion={departing ? 'drive-off' : undefined} />
      <Content className="content--reporter">
        <Intro title="Additional Information" subtitle="Add any extra details you want the owner to know." />
        <form className="report-form" onSubmit={onSubmit} noValidate>
          <Field
            multiline
            labelSize="textbox"
            label="Additional information..."
            placeholder="Add notes, context, or anything else the owner should know."
            value={draft.details}
            onChange={(details) => setDraft({ details })}
            maxLength={2000}
            error={fieldErrors.details}
          />
          {!selfReported && (
            <Field
              labelSize="reporter"
              label="Your contact · Optional"
              placeholder="Phone number or email"
              hint="Leave blank to stay anonymous. Only the owner can see this."
              value={draft.reporterContact}
              onChange={(reporterContact) => setDraft({ reporterContact })}
              autoComplete="email"
              maxLength={255}
              error={fieldErrors.reporterContact}
            />
          )}
          <Alert>{error}</Alert>
          <SubmitButton label="Submit" submitting={submitting} disabled={!hasDetails} />
        </form>
      </Content>
    </div>
  )
}

/** Name and contact are required before a self-reported damage report. */
function insuranceComplete(draft) {
  return Boolean(draft.reporterName.trim() && draft.reporterContact.trim())
}

/** Damage -> Myself: contact & insurance details, then Additional Information. */
export function ContactInsurance() {
  const { draft, setDraft, vehicle } = useReportContext()
  const navigate = useNavigate()
  useTitle('Contact & Insurance Details')

  if (draft.category !== DAMAGE_CATEGORIES.self) return <Navigate to=".." relative="path" replace />

  const ready = insuranceComplete(draft)
  const onSubmit = (event) => {
    event.preventDefault()
    if (!ready) return
    navigate('../details', { relative: 'path' })
  }

  return (
    <div className="screen">
      <HeroLarge variant="insurance" vehicle={vehicle} />
      <Content className="content--reporter">
        <Intro title="Contact & Insurance Details" subtitle="Enter the required information below." size={24} />
        <form className="report-form report-form--tight" onSubmit={onSubmit} noValidate>
          <Field labelSize="reporter" label="Name" placeholder="Enter full name" required
            autoComplete="name" maxLength={100}
            value={draft.reporterName} onChange={(reporterName) => setDraft({ reporterName })} />
          <Field labelSize="reporter" label="Contact Information" placeholder="Phone number or email" required
            maxLength={255}
            value={draft.reporterContact} onChange={(reporterContact) => setDraft({ reporterContact })} />
          <Field labelSize="reporter" label="Insurance Company Name" placeholder="Enter company name"
            maxLength={100}
            value={draft.insuranceCompany} onChange={(insuranceCompany) => setDraft({ insuranceCompany })} />
          <Field labelSize="reporter" label="Policy Number" placeholder="Enter policy number"
            maxLength={60}
            value={draft.policyNumber} onChange={(policyNumber) => setDraft({ policyNumber })} />
          <SubmitButton label="Send Insurance Details" submitting={false} disabled={!ready} />
        </form>
      </Content>
    </div>
  )
}

/** Shown only after the backend has confirmed the report. */
export function ThankYou() {
  const { qrCode, resetDraft, vehicle } = useReportContext()
  const [receipt] = useState(() => readSession(receiptKey(qrCode), null))
  const driveIn = useLocation().state?.arrival === 'drive-in'
  useTitle('Thanks for reporting')

  useEffect(() => {
    if (!receipt?.reference) return
    // report confirmed: start the next report fresh (new submission id)
    resetDraft()
    sessionStorage.removeItem(receiptKey(qrCode))
  }, [receipt, qrCode, resetDraft])

  if (!receipt?.reference) return <Navigate to={`/report/${qrCode}`} replace />

  return (
    <main className="thanks" aria-labelledby="thanks-title">
      <h1 id="thanks-title" className="thanks__title">
        Thanks For<br />Reporting With
        <span className="visually-hidden"> ReachMe</span>
      </h1>
      <ThankYouArt vehicle={vehicle} driveIn={driveIn} />
      <p className="thanks__note" role="status">
        Your report was received and is waiting in the owner’s ReachMe account.
      </p>
    </main>
  )
}
