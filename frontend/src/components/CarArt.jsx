// Vehicle photo in the owner's chosen color. Preset colors use the hand-made
// Figma colorway photos; any other "#rrggbb" falls back to recoloring the
// silver photo in the browser (auto body mask, see src/lib/carMask.js), and
// `debugMask` shows that mask in red.
import { useEffect, useState } from 'react'
import { canRecolor, maskOverlayUrl, paintedUrl, readyUrl } from '../lib/carPaint'
import { VEHICLE_PHOTOS, colorwayPhoto, vehicleIdFor } from '../lib/vehicleCatalog'
import { resolvePaintHex } from '../lib/vehicleLook'

const RECOLOR_SUPPORTED = canRecolor()

/** Low-level: render any catalog/fixture photo by ID. */
export function PaintedVehicle({ id, photo, hex, debugMask = false, className = '', title }) {
  const variant = debugMask ? 'mask' : hex
  const [state, setState] = useState({ key: null, url: null })
  const key = `${id}|${variant}`

  useEffect(() => {
    if (!RECOLOR_SUPPORTED || readyUrl(id, variant)) return undefined
    let active = true
    const job = debugMask ? maskOverlayUrl(id, photo) : paintedUrl(id, photo, hex)
    job.then((url) => { if (active) setState({ key: `${id}|${variant}`, url }) }).catch(() => {})
    return () => { active = false }
  }, [id, photo, hex, debugMask, variant])

  const url = readyUrl(id, variant) ?? (state.key === key ? state.url : null)
  // keep the previous render while a new color is computed; first time, show a
  // faded outline (loading state) instead of an empty box
  const shown = url ?? state.url ?? (RECOLOR_SUPPORTED ? null : photo)

  return (
    <span
      className={`car-art car-paint ${className}`}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      aria-busy={!url || undefined}
    >
      {shown
        ? <img key={shown} src={shown} alt="" className="car-paint__photo car-paint__photo--ready" draggable="false" />
        : <img src={photo} alt="" className="car-paint__photo car-paint__photo--pending" draggable="false" />}
    </span>
  )
}

/**
 * <CarArt type="SUV" color="Red" />
 * Missing type -> Sedan, missing color -> Silver.
 */
export function CarArt({ type, color, debugMask = false, className = '', title }) {
  const id = vehicleIdFor(type)
  const photo = !debugMask && colorwayPhoto(id, color ?? 'Silver')
  if (photo) {
    return (
      <span
        className={`car-art car-paint ${className}`}
        role={title ? 'img' : undefined}
        aria-label={title}
        aria-hidden={title ? undefined : true}
      >
        <img src={photo} alt="" className="car-paint__photo car-paint__photo--ready" draggable="false" />
      </span>
    )
  }
  return (
    <PaintedVehicle id={id} photo={VEHICLE_PHOTOS[id]} hex={resolvePaintHex(color)}
      debugMask={debugMask} className={className} title={title} />
  )
}
