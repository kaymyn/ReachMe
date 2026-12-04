// Vehicle appearance options. Names match the backend's allowed values.
export const BODY_TYPES = ['Sedan', 'SUV', 'Coupe', 'Truck', 'Van']

// base: the paint color applied to the car body (and shown as the swatch).
// dark: use a light checkmark on the swatch.
export const VEHICLE_COLORS = [
  { name: 'Silver', base: '#a6adb5' },
  { name: 'White', base: '#e2e6ea' },
  { name: 'Black', base: '#121417', dark: true },
  { name: 'Gray', base: '#3e434a', dark: true },
  { name: 'Red', base: '#a0141a', dark: true },
  { name: 'Blue', base: '#1a488c', dark: true },
  { name: 'Green', base: '#1e563a', dark: true },
  { name: 'Beige', base: '#c4ae8a' },
]

export const DEFAULT_LOOK = { bodyType: 'Sedan', color: 'Silver' }

export function paintFor(color) {
  return VEHICLE_COLORS.find((c) => c.name === color) ?? VEHICLE_COLORS[0]
}

const HEX = /^#([0-9a-f]{6})$/i

/** Preset name ("Red") or any "#rrggbb" -> "#rrggbb". Unknown -> Silver. */
export function resolvePaintHex(color) {
  if (typeof color === 'string' && HEX.test(color)) return color.toLowerCase()
  return paintFor(color).base
}

/** "Red SUV", or null when the owner hasn't chosen a look. */
export function describeLook(vehicle) {
  if (!vehicle?.bodyType && !vehicle?.color) return null
  return [vehicle.color, vehicle.bodyType].filter(Boolean).join(' ')
}
