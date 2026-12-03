// Figma tile labels -> official API category values.
// Parking/Damage/Break-In/Something Else match the backend's Blocked Car,
// Hit-and-Run, Break-In and Other (Figma's owner screens use the same icons).
// "Lights" and "Self-Reported Damage" were added to the backend for the
// Lights tile and the Damage -> "Myself" path.
import carFront from '../assets/figma/car-front.svg'
import headlight from '../assets/figma/headlight.svg'
import messageCircle from '../assets/figma/message-circle.svg'
import shieldAlert from '../assets/figma/shield-alert.svg'
import speechBubble from '../assets/figma/speech-bubble.svg'
import squareParking from '../assets/figma/square-parking.svg'

/** Reporter tiles in Figma order. `next` is the step that follows the tile. */
export const REPORTER_TILES = [
  { id: 'parking', label: 'Parking', category: 'Blocked Car', icon: squareParking, next: 'details' },
  { id: 'damage', label: 'Damage', category: null, icon: carFront, next: 'damage' },
  { id: 'lights', label: 'Lights', category: 'Lights', icon: headlight, next: 'details' },
  { id: 'break-in', label: 'Break-In', category: 'Break-In', icon: shieldAlert, next: 'details' },
  { id: 'other', label: 'Something Else...', category: 'Other', icon: speechBubble, next: 'details' },
]

/** Damage -> "Who committed the damage?" */
export const DAMAGE_CATEGORIES = {
  self: 'Self-Reported Damage',
  other: 'Hit-and-Run',
}

/** Owner-side icons, keyed by API value. */
export const CATEGORY_ICONS = {
  'Hit-and-Run': carFront,
  'Blocked Car': squareParking,
  'Break-In': shieldAlert,
  Other: messageCircle,
  Lights: headlight,
  'Self-Reported Damage': carFront,
}

export const API_CATEGORIES = Object.keys(CATEGORY_ICONS)
