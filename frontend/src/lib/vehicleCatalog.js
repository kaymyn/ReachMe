// Vehicle photos, keyed by model ID ("suv") and color ("red").
// Every model/color pair is a hand-made colorway from the ReachMe Figma file
// ("All cars — 8 color collection"), cut out by
// scripts/vehicle-images/build_colorways.py into src/assets/vehicles/<model>-<color>.webp.
import carSilver from '../assets/figma/car-silver.png'

const files = import.meta.glob('../assets/vehicles/*.webp', { eager: true, import: 'default' })

/** { 'suv-red': url, ... } */
export const COLORWAY_PHOTOS = Object.fromEntries(
  Object.entries(files).map(([path, url]) => [path.match(/([\w-]+)\.webp$/)[1], url]),
)

export const MODEL_IDS = ['sedan', 'suv', 'coupe', 'truck', 'van']

/** Silver photo per model (the base for custom-color recoloring). */
export const VEHICLE_PHOTOS = Object.fromEntries(
  MODEL_IDS.map((id) => [id, id === 'sedan' ? carSilver : COLORWAY_PHOTOS[`${id}-silver`]]),
)

/** Body type name ("SUV") -> model ID ("suv"); unknown -> "sedan". */
export function vehicleIdFor(type) {
  const id = (type ?? 'Sedan').toLowerCase()
  return VEHICLE_PHOTOS[id] ? id : 'sedan'
}

/** Photo for a model ID and preset color name, or null when there is none. */
export function colorwayPhoto(id, color) {
  if (typeof color !== 'string') return null
  return COLORWAY_PHOTOS[`${id}-${color.toLowerCase()}`] ?? null
}
