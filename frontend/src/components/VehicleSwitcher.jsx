// "Your vehicles" sheet (opened from the dashboard vehicle card): switch
// between the owner's vehicles, change the selected one's type & color, edit
// its details, or add another vehicle.
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { api } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { vehicleStatus } from '../lib/vehicleStatus'
import { CarArt } from './CarArt'
import { VehicleLookPicker } from './VehicleLookPicker'
import { Alert, Badge, Button } from './ui'

export function VehicleSwitcher({ open, onClose }) {
  const dialogRef = useRef(null)
  const navigate = useNavigate()
  const { vehicles, vehicle: selected, setSelectedVehicleId, refresh } = useAuth()
  const [pickerOpen, setPickerOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !pickerOpen && !dialog.open) dialog.showModal?.()
    if ((!open || pickerOpen) && dialog.open) dialog.close?.()
  }, [open, pickerOpen])

  const go = (path) => { onClose(); navigate(path) }

  const saveLook = async (look) => {
    setBusy(true)
    setError(null)
    try {
      await api.updateVehicle(selected.vehicleID, {
        vehicleName: selected.vehicleName,
        licensePlate: selected.licensePlate,
        ...look,
      })
      await refresh()
      setPickerOpen(false)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <dialog
        ref={dialogRef}
        className="dialog look-sheet"
        aria-labelledby="vehicles-title"
        onCancel={(event) => { event.preventDefault(); onClose() }}
        onClick={(event) => { if (event.target === dialogRef.current) onClose() }}
      >
        {open && !pickerOpen && (
          <div className="look-sheet__body">
            <span className="look-sheet__grabber" aria-hidden="true" />
            <div>
              <h2 id="vehicles-title" className="dialog__title">Your vehicles</h2>
              <p className="look-sheet__subtitle">
                Reports, history, and QR codes follow the vehicle you select.
              </p>
            </div>

            <ul className="vehicle-list" aria-label="Registered vehicles">
              {vehicles.map((v) => {
                const isSelected = v.vehicleID === selected?.vehicleID
                const status = vehicleStatus(v)
                const showPlate = v.licensePlate && v.licensePlate !== v.displayName
                return (
                  <li key={v.vehicleID}>
                    <button
                      type="button"
                      className={`vehicle-option${isSelected ? ' vehicle-option--selected' : ''}`}
                      aria-pressed={isSelected}
                      onClick={() => setSelectedVehicleId(v.vehicleID)}
                    >
                      <CarArt type={v.bodyType} color={v.color} className="vehicle-option__art" />
                      <span className="vehicle-option__text">
                        <span className="vehicle-option__name">{v.displayName}</span>
                        <span className="vehicle-option__meta">
                          {[showPlate ? v.licensePlate : null, v.newReportCount ? `${v.newReportCount} new` : null]
                            .filter(Boolean).join(' · ') || ' '}
                        </span>
                      </span>
                      {isSelected
                        ? <span className="vehicle-option__check" aria-hidden="true">✓</span>
                        : <Badge tone={status.tone}>{status.label}</Badge>}
                    </button>
                  </li>
                )
              })}
            </ul>

            <Alert>{error}</Alert>
            <div className="dialog__actions">
              {selected && (
                <Button onClick={() => { setError(null); setPickerOpen(true) }}>
                  Change Type &amp; Color
                </Button>
              )}
              <Button variant="secondary" onClick={() => go('/vehicles/new')}>Add Another Vehicle</Button>
              <Button variant="secondary" onClick={() => go('/settings/vehicles')}>Edit Vehicle Details</Button>
              <Button variant="secondary" onClick={onClose}>Done</Button>
            </div>
          </div>
        )}
      </dialog>
      {selected && (
        <VehicleLookPicker
          open={open && pickerOpen}
          value={selected}
          busy={busy}
          error={pickerOpen ? error : null}
          onClose={() => { setPickerOpen(false); setError(null) }}
          onApply={saveLook}
        />
      )}
    </>
  )
}
