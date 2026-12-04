// Dashboard, Reports (notification list), Report Details, Report History, QR Code.
// Everything is scoped to the selected vehicle and loaded from the backend,
// which enforces ownership.
import { useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { api } from '../../api/client'
import { useAuth } from '../../auth/AuthContext'
import { HeroCompact } from '../../components/Hero'
import { OwnerScreen } from '../../components/layout'
import { ReportList, ReportStatusBadge, VehicleSummary } from '../../components/owner'
import { VehicleSwitcher } from '../../components/VehicleSwitcher'
import {
  Alert, Badge, Button, Card, ConfirmDialog, Content, EmptyState, ErrorState, Guidance, IconWell,
  Intro, LoadingState,
} from '../../components/ui'
import { API_CATEGORIES } from '../../lib/categories'
import { formatMonth, formatReportTime, pluralize } from '../../lib/format'
import { useAsync } from '../../lib/useAsync'
import { useTitle } from '../../lib/useTitle'
import arrowBlue from '../../assets/figma/arrow-up-right-blue.svg'
import bellAttention from '../../assets/figma/bell-attention.svg'
import shortcutBell from '../../assets/figma/shortcut-bell.svg'
import shortcutQr from '../../assets/figma/shortcut-qr.svg'
import shortcutSettings from '../../assets/figma/shortcut-settings.svg'
import userRoundSmall from '../../assets/figma/user-round-small.svg'

/** Shown on vehicle pages when the owner has not registered a vehicle yet. */
function NoVehicle() {
  return (
    <EmptyState
      title="No vehicle registered yet"
      message="Register a vehicle to get its private QR code and start receiving reports."
      action={<Button to="/vehicles/new">Register a Vehicle</Button>}
    />
  )
}

function firstName(name) {
  return name?.trim().split(/\s+/)[0] ?? ''
}

/** Figma "Vehicle Owner · Owner Dashboard". */
export function Dashboard() {
  useTitle('Dashboard')
  const { owner, vehicle, vehicles } = useAuth()
  const [switcherOpen, setSwitcherOpen] = useState(false)
  const latest = useAsync(
    (signal) => (vehicle ? api.vehicleReports(vehicle.vehicleID, {}, signal) : Promise.resolve(null)),
    [vehicle?.vehicleID, vehicle?.newReportCount],
  )
  const newCount = vehicle?.newReportCount ?? 0
  const latestReport = latest.data?.reports?.[0]

  return (
    <OwnerScreen hero={<HeroCompact />}>
      <Content>
        <Intro
          title={owner.name ? `Welcome back, ${firstName(owner.name)}` : 'Welcome back'}
          subtitle="Your vehicle, connected and protected."
        />
        {!vehicle ? <NoVehicle /> : (
          <>
            <VehicleSummary vehicle={vehicle} preview vehicleCount={vehicles.length}
              onManage={() => setSwitcherOpen(true)} />
            <VehicleSwitcher open={switcherOpen} onClose={() => setSwitcherOpen(false)} />
            <Link to="/reports" className={`attention${newCount ? '' : ' attention--calm'}`}>
              <img src={bellAttention} alt="" width="24" height="24" />
              <span className="attention__text">
                <span className="attention__title">
                  {newCount ? pluralize(newCount, 'new report') : 'No new reports'}
                </span>
                <span className="attention__subtitle">
                  {newCount ? 'Something needs your attention.' : 'You’re all caught up.'}
                </span>
              </span>
              <img src={arrowBlue} alt="" width="18" height="18" />
            </Link>
            <nav className="shortcuts" aria-label="Shortcuts">
              <Link to="/reports" className="shortcut"><IconWell src={shortcutBell} size={32} iconSize={18} />Reports</Link>
              <Link to="/qr" className="shortcut"><IconWell src={shortcutQr} size={32} iconSize={18} />QR Code</Link>
              <Link to="/settings" className="shortcut"><IconWell src={shortcutSettings} size={32} iconSize={18} />Settings</Link>
            </nav>
            <div className="section-heading">
              <h2 className="section-heading__title">Latest report</h2>
              {latestReport && <Link to="/history" className="section-heading__link">View all</Link>}
            </div>
            {latest.loading && <LoadingState label="Loading reports…" />}
            {latest.error && <ErrorState title="Reports could not load" message={latest.error.message} onRetry={latest.reload} />}
            {latest.data && (latestReport
              ? <ReportList reports={[latestReport]} label="Latest report" />
              : <EmptyState title="No reports yet" message="Reports people send from your QR code will appear here." />)}
          </>
        )}
      </Content>
    </OwnerScreen>
  )
}

/** Figma "Vehicle Owner · Report Notification". */
export function Reports() {
  useTitle('Reports')
  const { vehicle } = useAuth()
  const { data, error, loading, reload } = useAsync(
    (signal) => (vehicle ? api.vehicleReports(vehicle.vehicleID, {}, signal) : Promise.resolve(null)),
    [vehicle?.vehicleID],
  )

  // every new report, then recent viewed ones (at least four cards when available)
  const reports = data?.reports ?? []
  const fresh = reports.filter((r) => r.status === 'new')
  const shown = [...fresh, ...reports.filter((r) => r.status !== 'new').slice(0, Math.max(0, 4 - fresh.length))]

  return (
    <OwnerScreen hero={<HeroCompact />}>
      <Content>
        <Intro title="Report Notification" subtitle="Updates for your selected vehicle only." />
        {!vehicle ? <NoVehicle /> : (
          <>
            <VehicleSummary vehicle={vehicle} />
            <div className="section-heading">
              <h2 className="section-heading__title">
                {data ? (fresh.length ? pluralize(fresh.length, 'new report') : 'No new reports') : 'Reports'}
              </h2>
              <Link to="/history" className="section-heading__link">Report History →</Link>
            </div>
            {loading && <LoadingState label="Loading reports…" />}
            {error && <ErrorState title="Reports could not load" message={error.message} onRetry={reload} />}
            {data && (shown.length
              ? <ReportList reports={shown} label="Recent reports" />
              : <EmptyState title="No reports yet" message="When someone scans your QR code and sends a report, it will appear here." />)}
            <p className="footnote">
              Report previews contain issue details only. Your personal contact information stays private.
            </p>
          </>
        )}
      </Content>
    </OwnerScreen>
  )
}

/** Figma "Vehicle Owner · Report Details". */
export function ReportDetails() {
  const { reportId } = useParams()
  const { vehicles, refresh, setSelectedVehicleId } = useAuth()
  const { data, error, loading, reload } = useAsync((signal) => api.report(reportId, signal), [reportId])
  const [report, setReport] = useState(null)
  const [marking, setMarking] = useState(false)
  const [actionError, setActionError] = useState(null)
  const current = report ?? data
  useTitle(current ? `${current.category} report` : 'Report Details')

  const reportVehicle = vehicles.find((v) => v.vehicleID === current?.vehicleID)
  useEffect(() => {
    // keep the selected vehicle in sync with the report being viewed
    if (reportVehicle) setSelectedVehicleId(reportVehicle.vehicleID)
  }, [reportVehicle, setSelectedVehicleId])

  const markViewed = async () => {
    setMarking(true)
    setActionError(null)
    try {
      setReport(await api.markReportViewed(reportId))
      await refresh()
    } catch (err) {
      setActionError(err.message)
    } finally {
      setMarking(false)
    }
  }

  const hasContact = current && (current.reporterName || current.reporterContact)
  return (
    <OwnerScreen hero={<HeroCompact back={{ to: '/reports', text: 'Reports', label: 'Back to reports' }} />}>
      <Content>
        <Intro title="Report Details" subtitle="Review what happened to your vehicle." />
        {loading && !current && <LoadingState label="Loading report…" />}
        {error && (error.status === 404
          ? <ErrorState title="Report not found" message="This report doesn’t exist or isn’t for one of your vehicles."
              action={<Button variant="secondary" to="/reports">Back to Reports</Button>} />
          : <ErrorState title="Report could not load" message={error.message} onRetry={reload} />)}
        {current && (
          <>
            {reportVehicle && <VehicleSummary vehicle={reportVehicle} />}
            <Card className="incident">
              <div className="vehicle-summary">
                <h2 className="incident__category">{current.category}</h2>
                <ReportStatusBadge status={current.status} />
              </div>
              <p className="incident__meta">
                {formatReportTime(current.createdAt, ' at ')} · {current.status === 'new' ? 'Unread' : 'Viewed'}
              </p>
              {current.details
                ? <p className="incident__details">{current.details}</p>
                : <p className="incident__details incident__details--empty">The reporter didn’t add any details.</p>}
            </Card>
            <Card className="contact-card">
              <p className="contact-card__label">
                <img src={userRoundSmall} alt="" width="18" height="18" />
                {hasContact ? 'Reporter-provided contact' : 'Anonymous reporter'}
              </p>
              {hasContact ? (
                <dl className="contact-card__lines">
                  {current.reporterName && (<><dt>Name</dt><dd>{current.reporterName}</dd></>)}
                  {current.reporterContact && (<><dt>Contact</dt><dd>{current.reporterContact}</dd></>)}
                  {current.insuranceCompany && (<><dt>Insurance company</dt><dd>{current.insuranceCompany}</dd></>)}
                  {current.policyNumber && (<><dt>Policy number</dt><dd>{current.policyNumber}</dd></>)}
                </dl>
              ) : (
                <p className="contact-card__lines">The reporter chose not to share contact information.</p>
              )}
            </Card>
            <Guidance>
              Only you can see this report. Your personal phone number and email address are never shown to the reporter.
            </Guidance>
            <Alert>{actionError}</Alert>
            {current.status === 'new' ? (
              <Button onClick={markViewed} busy={marking}>{marking ? 'Saving…' : 'Mark as Viewed'}</Button>
            ) : (
              <Button disabled>{`Viewed ${formatReportTime(current.viewedAt, ' at ')}`}</Button>
            )}
            {current.notification && (
              <p className="footnote">{notificationNote(current.notification)}</p>
            )}
          </>
        )}
      </Content>
    </OwnerScreen>
  )
}

/** Plain-language delivery status of the owner's alert for a report. */
function notificationNote({ method, status }) {
  if (status === 'sent') return `Your ${method} alert for this report was sent.`
  if (status === 'failed') return `Your ${method} alert for this report could not be delivered.`
  if (status === 'dry_run') {
    return `Your ${method} alert for this report was recorded in test mode and not actually sent.`
  }
  return `Your ${method} alert for this report is waiting to be sent.`
}

/** Figma "Vehicle Owner · Report History". Filters live in the URL. */
export function ReportHistory() {
  useTitle('Report History')
  const { vehicle } = useAuth()
  const [params, setParams] = useSearchParams()
  const category = params.get('category') ?? ''
  const month = params.get('month') ?? ''
  const { data, error, loading, reload } = useAsync(
    (signal) => (vehicle ? api.vehicleReports(vehicle.vehicleID, { category, month }, signal) : Promise.resolve(null)),
    [vehicle?.vehicleID, category, month],
  )
  const [months, setMonths] = useState([])
  useEffect(() => {
    // keep the month list from the unfiltered response stable while filtering
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (data?.availableMonths) setMonths(data.availableMonths)
  }, [data])

  const setFilter = (key, value) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  const reports = data?.reports ?? []
  return (
    <OwnerScreen hero={<HeroCompact back={{ to: '/reports', text: 'Reports', label: 'Back to reports' }} />}>
      <Content>
        <Intro title="Report History"
          subtitle={vehicle ? `Earlier reports for ${vehicle.displayName}` : 'Earlier reports'} />
        {!vehicle ? <NoVehicle /> : (
          <>
            <VehicleSummary vehicle={vehicle} />
            <div className="filters">
              <label className="filter">
                <span className="filter__label">Category</span>
                <select className="filter__select" value={category} onChange={(e) => setFilter('category', e.target.value)}>
                  <option value="">All categories</option>
                  {API_CATEGORIES.map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </label>
              <label className="filter">
                <span className="filter__label">Date</span>
                <select className="filter__select" value={month} onChange={(e) => setFilter('month', e.target.value)}>
                  <option value="">All dates</option>
                  {months.map((value) => <option key={value} value={value}>{formatMonth(value)}</option>)}
                </select>
              </label>
            </div>
            <div className="history-summary" aria-live="polite">
              <span>{data ? pluralize(reports.length, 'report') : ' '}</span>
              <span>Newest first</span>
            </div>
            {loading && <LoadingState label="Loading history…" />}
            {error && <ErrorState title="History could not load" message={error.message} onRetry={reload} />}
            {data && (reports.length
              ? <ReportList reports={reports} label="Report history" />
              : <EmptyState
                  title={category || month ? 'No matching reports' : 'No reports yet'}
                  message={category || month ? 'Try a different category or date.' : 'Reports for this vehicle will appear here.'}
                  action={category || month
                    ? <Button variant="secondary" onClick={() => setParams({}, { replace: true })}>Clear filters</Button>
                    : null} />)}
          </>
        )}
      </Content>
    </OwnerScreen>
  )
}

/** Figma "Vehicle Owner · QR Code": real QR image, download, print, replace. */
export function QrCodePage() {
  useTitle('Your vehicle QR code')
  const { vehicle, refresh } = useAuth()
  const [params, setParams] = useSearchParams()
  const { data, error, loading, reload } = useAsync(
    (signal) => (vehicle ? api.vehicleQr(vehicle.vehicleID, signal) : Promise.resolve(null)),
    [vehicle?.vehicleID],
  )
  const [confirming, setConfirming] = useState(params.get('replace') === '1')
  const [busy, setBusy] = useState(null)
  const [message, setMessage] = useState(null)
  const [actionError, setActionError] = useState(null)
  const downloadRef = useRef(null)

  if (!vehicle) {
    return (
      <OwnerScreen hero={<HeroCompact />}>
        <Content><Intro title="Your vehicle QR code" /><NoVehicle /></Content>
      </OwnerScreen>
    )
  }

  const active = data?.status === 'active'
  const imageUrl = active ? api.qrImageUrl(vehicle.vehicleID, { version: data.qrCode }) : null
  const localOnly = active && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/)/.test(data.qrURL)

  const closeDialog = () => {
    setConfirming(false)
    setActionError(null)
    if (params.get('replace')) setParams({}, { replace: true })
  }

  const replace = async () => {
    setBusy('replace')
    setActionError(null)
    try {
      await api.replaceQr(vehicle.vehicleID)
      await refresh()
      reload()
      closeDialog()
      setMessage('Your new QR code is ready. The old code no longer works, so replace any printed stickers.')
    } catch (err) {
      setActionError(err.message)
    } finally {
      setBusy(null)
    }
  }

  const download = async () => {
    setBusy('download')
    setActionError(null)
    try {
      const response = await fetch(api.qrImageUrl(vehicle.vehicleID, { download: true, version: data.qrCode }),
        { credentials: 'include' })
      if (!response.ok) throw new Error('The QR code could not be downloaded.')
      const url = URL.createObjectURL(await response.blob())
      const link = downloadRef.current
      link.href = url
      link.download = `reachme-qr-${(vehicle.displayName).replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) {
      setActionError(err.message)
    } finally {
      setBusy(null)
    }
  }

  const showPlate = vehicle.licensePlate && vehicle.licensePlate !== vehicle.displayName
  return (
    <OwnerScreen hero={<HeroCompact />}>
      <Content>
        <div className="no-print">
          <Intro title="Your vehicle QR code" subtitle={`A private connection to ${vehicle.displayName}.`} />
        </div>
        {loading && <LoadingState label="Loading QR code…" />}
        {error && <ErrorState title="QR code could not load" message={error.message} onRetry={reload} />}
        {data && (
          <>
            {active && (
              <div className="qr-sticker print-only" aria-hidden="true">
                <div className="qr-sticker__frame">
                  <p className="qr-sticker__brand">ReachMe</p>
                  <div className="qr-sticker__code">
                    <img src={imageUrl} alt="" />
                  </div>
                  <p className="qr-sticker__cta">To Report an Issue</p>
                  <p className="qr-sticker__hint">Scan with your phone camera</p>
                </div>
              </div>
            )}
            <Card className="qr-card no-print">
              <div className="qr-card__identity">
                <div>
                  <p className="qr-card__name">{vehicle.displayName}</p>
                  {showPlate && <p className="qr-card__plate">{vehicle.licensePlate}</p>}
                </div>
                {active ? <Badge tone="active">Active</Badge> : <Badge tone="inactive">Inactive</Badge>}
              </div>
              {active ? (
                <img className="qr-card__image" src={imageUrl} width="245" height="245"
                  alt={`QR code that opens the ReachMe report page for ${vehicle.displayName}`} />
              ) : (
                <div className="qr-card__placeholder">
                  This vehicle has no active QR code. Generate a new one to start receiving reports again.
                </div>
              )}
              {active && <p className="qr-card__url">{data.qrURL}</p>}
            </Card>
            <div className="no-print">
              {localOnly && (
                <Alert tone="info">
                  This code points to {new URL(data.qrURL).host}, which phones can’t open. Set PUBLIC_APP_URL to a
                  LAN or HTTPS address and replace the code before printing.
                </Alert>
              )}
            </div>
            <p className="body-text no-print">
              This QR code lets people report an issue with this vehicle without seeing your private contact information.
            </p>
            <div className="no-print">
              <Alert tone="success">{message}</Alert>
              {!confirming && <Alert>{actionError}</Alert>}
            </div>
            <div className="qr-actions no-print">
              {active ? (
                <>
                  <Button onClick={download} busy={busy === 'download'}>Download QR Code</Button>
                  <Button variant="secondary" onClick={() => window.print()}>Print QR Code</Button>
                  <Button variant="secondary" onClick={() => setConfirming(true)}>Replace QR Code</Button>
                </>
              ) : (
                <Button onClick={() => setConfirming(true)}>Generate New QR Code</Button>
              )}
            </div>
            <p className="footnote no-print">Replacing this QR code will make the old QR code inactive.</p>
            <a ref={downloadRef} className="visually-hidden" aria-hidden="true" tabIndex={-1} href="#download">download</a>
          </>
        )}
        <ConfirmDialog
          open={confirming && Boolean(data)}
          title={active ? 'Replace this QR code?' : 'Generate a new QR code?'}
          confirmLabel={active ? 'Replace QR Code' : 'Generate QR Code'}
          danger={active}
          busy={busy === 'replace'}
          error={actionError}
          onConfirm={replace}
          onCancel={closeDialog}
        >
          {active
            ? <p>The current code will stop working immediately. Anyone who scans an old sticker will be told it was replaced. You’ll need to print the new code.</p>
            : <p>A new code will be created for {vehicle.displayName}.</p>}
        </ConfirmDialog>
      </Content>
    </OwnerScreen>
  )
}
