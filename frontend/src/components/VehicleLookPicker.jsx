// "Your vehicle" sheet: pick a body type and color with a live preview.
import { useEffect, useRef, useState } from 'react'
import { BODY_TYPES, DEFAULT_LOOK, VEHICLE_COLORS } from '../lib/vehicleLook'
import { CarArt } from './CarArt'
import { Button } from './ui'

export function VehicleLookPicker({ open, value, onApply, onClose, busy = false, error }) {
  const dialogRef = useRef(null)
  const [draft, setDraft] = useState(DEFAULT_LOOK)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      // start from the current choice each time the sheet opens
      setDraft({
        bodyType: value?.bodyType ?? DEFAULT_LOOK.bodyType,
        color: value?.color ?? DEFAULT_LOOK.color,
      })
      dialog.showModal?.()
    }
    if (!open && dialog.open) dialog.close?.()
  }, [open, value])

  return (
    <dialog
      ref={dialogRef}
      className="dialog look-sheet"
      aria-labelledby="look-title"
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose() }}
      onClick={(event) => { if (event.target === dialogRef.current && !busy) onClose() }}
    >
      {open && (
        <div className="look-sheet__body">
          <span className="look-sheet__grabber" aria-hidden="true" />
          <div>
            <h2 id="look-title" className="dialog__title">Your vehicle</h2>
            <p className="look-sheet__subtitle">Choose a type and color so it looks like your car.</p>
          </div>

          <div className="look-sheet__preview" aria-live="polite">
            <CarArt type={draft.bodyType} color={draft.color} title={`${draft.color} ${draft.bodyType}`} />
            <span className="look-sheet__caption">{`${draft.color} ${draft.bodyType}`}</span>
          </div>

          <fieldset className="look-group">
            <legend className="look-group__label">VEHICLE TYPE</legend>
            <div className="type-grid">
              {BODY_TYPES.map((type) => {
                const selected = draft.bodyType === type
                return (
                  <label key={type} className={`type-option${selected ? ' type-option--selected' : ''}`}>
                    <input
                      type="radio"
                      name="body-type"
                      value={type}
                      checked={selected}
                      onChange={() => setDraft((d) => ({ ...d, bodyType: type }))}
                    />
                    <CarArt type={type} color={draft.color} className="type-option__art" />
                    <span className="type-option__label">{type}</span>
                  </label>
                )
              })}
            </div>
          </fieldset>

          <fieldset className="look-group">
            <legend className="look-group__label">COLOR</legend>
            <div className="swatch-grid">
              {VEHICLE_COLORS.map((color) => {
                const selected = draft.color === color.name
                return (
                  <label key={color.name} className={`swatch${selected ? ' swatch--selected' : ''}`}>
                    <input
                      type="radio"
                      name="body-color"
                      value={color.name}
                      checked={selected}
                      onChange={() => setDraft((d) => ({ ...d, color: color.name }))}
                    />
                    <span className="swatch__chip" style={{ '--chip': color.base }}>
                      {selected && (
                        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                          <path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none"
                            stroke={color.dark ? '#fff' : '#121d29'} strokeWidth="2"
                            strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      )}
                    </span>
                    <span className="swatch__label">{color.name}</span>
                  </label>
                )
              })}
            </div>
          </fieldset>

          {error && <p className="field-error" role="alert">{error}</p>}
          <div className="dialog__actions">
            <Button onClick={() => onApply(draft)} busy={busy}>Done</Button>
            <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          </div>
        </div>
      )}
    </dialog>
  )
}
