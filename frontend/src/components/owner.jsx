// Owner-side building blocks reused across dashboard, reports, QR and settings.
import { Link } from 'react-router'
import { CATEGORY_ICONS } from '../lib/categories'
import { formatReportTime } from '../lib/format'
import { vehicleStatus } from '../lib/vehicleStatus'
import { CarArt } from './CarArt'
import { Badge, Card, IconWell } from './ui'

/**
 * Vehicle name, plate and status badge ("Selected vehicle" in Figma).
 * With `onManage` the whole card is a button (dashboard: opens Your vehicles).
 */
export function VehicleSummary({ vehicle, preview = false, onManage, vehicleCount = 1 }) {
  const status = vehicleStatus(vehicle)
  const showPlate = vehicle.licensePlate && vehicle.licensePlate !== vehicle.displayName
  const interactive = Boolean(onManage)
  const Tag = interactive ? 'button' : 'div'
  return (
    <Card
      as={Tag}
      className={`vehicle-card${interactive ? ' vehicle-card--button' : ''}`}
      {...(interactive ? {
        type: 'button',
        onClick: onManage,
        'aria-haspopup': 'dialog',
        'aria-label': `${vehicle.displayName}. Manage your ${vehicleCount === 1 ? 'vehicle' : `${vehicleCount} vehicles`}`,
      } : {})}
    >
      <span className="vehicle-summary">
        <span>
          <span className="vehicle-summary__name">{vehicle.displayName}</span>
          {showPlate && <span className="vehicle-summary__plate">{vehicle.licensePlate}</span>}
        </span>
        <span className="vehicle-summary__badges">
          {interactive && vehicleCount > 1 && <span className="customize-pill">{vehicleCount} vehicles</span>}
          <Badge tone={status.tone}>{status.label}</Badge>
        </span>
      </span>
      {preview && (
        <span className="vehicle-preview">
          <CarArt type={vehicle.bodyType} color={vehicle.color} />
        </span>
      )}
    </Card>
  )
}

export function ReportStatusBadge({ status }) {
  return status === 'new' ? <Badge tone="new">New</Badge> : <Badge tone="viewed">Viewed</Badge>
}

/** One report row; links to its details. */
export function ReportCard({ report }) {
  return (
    <Link to={`/reports/${report.reportID}`} className="report-card">
      <IconWell src={CATEGORY_ICONS[report.category]} size={38} />
      <span className="report-card__summary">
        <span className="report-card__row">
          <span className="report-card__category">{report.category}</span>
          <ReportStatusBadge status={report.status} />
        </span>
        <span className="report-card__time">{formatReportTime(report.createdAt)}</span>
      </span>
    </Link>
  )
}

export function ReportList({ reports, label }) {
  return (
    <ul className="report-list" aria-label={label}>
      {reports.map((report) => (
        <li key={report.reportID}><ReportCard report={report} /></li>
      ))}
    </ul>
  )
}
