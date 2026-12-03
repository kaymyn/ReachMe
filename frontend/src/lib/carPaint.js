// Recolor a vehicle photo's body panels to any "#rrggbb" color.
//
// Mask: automatic (src/lib/carMask.js), or a hand-made PNG when the vehicle's
// config provides `maskSrc`. Built once per image and cached.
//
// Recolor, per masked pixel (HSL):
//   hue and saturation  -> the chosen color's
//   lightness           -> the pixel's ORIGINAL lightness, so shaded pillars
//                          stay darker and reflections stay bright
//   exceptions: very dark (black) and very light (white) targets can't be
//   reached by a hue swap, so lightness is scaled toward the target while
//   keeping each pixel's relative shading, and bright highlights stay shiny
//   saturation fades out on near-white specular highlights so they stay white
import { buildBodyMask, maskedBodyLightness } from './carMask'
import { maskConfigFor } from './vehicleMaskConfig'

export const PAINT_TUNING = {
  DARK_TARGET: 0.25, // target lightness below which lightness is scaled down (black, navy)
  LIGHT_TARGET: 0.8, // target lightness above which lightness is scaled up (white, pearl)
  SPECULAR_FROM: 0.82, // pixel lightness where saturation starts fading to keep highlights white
  SPECULAR_TO: 0.98,
}

const smooth = (x, a, b) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export function hexToHsl(hex) {
  const n = parseInt(hex.slice(1), 16)
  return rgbToHsl((n >> 16) & 255, (n >> 8) & 255, n & 255)
}

function rgbToHsl(r255, g255, b255) {
  const r = r255 / 255
  const g = g255 / 255
  const b = b255 / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return { h: 0, s: 0, l }
  const s = d / (1 - Math.abs(2 * l - 1))
  let h
  if (max === r) h = ((g - b) / d) % 6
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  return { h: ((h * 60) + 360) % 360, s, l }
}

function hslToRgb(h, s, l, out) {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const hp = h / 60
  const x = c * (1 - Math.abs((hp % 2) - 1))
  let r = 0
  let g = 0
  let b = 0
  if (hp < 1) { r = c; g = x } else if (hp < 2) { r = x; g = c } else if (hp < 3) { g = c; b = x }
  else if (hp < 4) { g = x; b = c } else if (hp < 5) { r = x; b = c } else { r = c; b = x }
  const m = l - c / 2
  out[0] = (r + m) * 255
  out[1] = (g + m) * 255
  out[2] = (b + m) * 255
  return out
}

/**
 * Recolor RGBA pixels in place.
 * @param {Uint8ClampedArray} pixels RGBA (modified; alpha untouched)
 * @param {Uint8ClampedArray} mask   one byte per pixel (255 = paint)
 * @param {number} bodyLightness     average lightness of the painted body
 * @param {string} hex               target color
 */
export function recolorPixels(pixels, mask, bodyLightness, hex, tuning = PAINT_TUNING) {
  const target = hexToHsl(hex)
  const rgb = [0, 0, 0]
  const darkRatio = target.l / Math.max(bodyLightness, 0.01)
  const lightRatio = (1 - target.l) / Math.max(1 - bodyLightness, 0.01)
  for (let p = 0, i = 0; p < mask.length; p += 1, i += 4) {
    const m = mask[p] / 255
    if (m === 0) continue
    const { l } = rgbToHsl(pixels[i], pixels[i + 1], pixels[i + 2])
    let newL = l // keep original lightness
    const highlight = smooth(l, bodyLightness + 0.2, 1)
    if (target.l < tuning.DARK_TARGET) newL = l * darkRatio * (1 - highlight) + l * highlight
    else if (target.l > tuning.LIGHT_TARGET) newL = 1 - (1 - l) * lightRatio
    const newS = target.s * (1 - smooth(newL, tuning.SPECULAR_FROM, tuning.SPECULAR_TO))
    hslToRgb(target.h, newS, newL, rgb)
    pixels[i] = pixels[i] * (1 - m) + rgb[0] * m
    pixels[i + 1] = pixels[i + 1] * (1 - m) + rgb[1] * m
    pixels[i + 2] = pixels[i + 2] * (1 - m) + rgb[2] * m
  }
  return pixels
}

/** Red debug overlay: mask shown in red over the photo (in place). */
export function overlayMaskPixels(pixels, mask) {
  for (let p = 0, i = 0; p < mask.length; p += 1, i += 4) {
    const m = (mask[p] / 255) * 0.65
    if (m === 0) continue
    pixels[i] = pixels[i] * (1 - m) + 255 * m
    pixels[i + 1] *= 1 - m
    pixels[i + 2] *= 1 - m
  }
  return pixels
}

// ---------------------------------------------------------------------------
// browser side: one mask per image (cached), one render per image + color

const sourceCache = new Map() // id -> Promise<{ width, height, pixels, mask, bodyLightness, body }>
const urlCache = new Map() // `${id}|${variant}` -> Promise<objectURL>
const readyUrls = new Map() // `${id}|${variant}` -> objectURL

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`Could not load ${src}`))
    img.src = src
  })
}

function readPixels(img, width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(img, 0, 0, width, height)
  return ctx.getImageData(0, 0, width, height).data
}

/** Load a vehicle photo and its mask once (auto, or hand-made via config). */
export function loadVehicle(id, photoSrc) {
  if (!sourceCache.has(id)) {
    const config = maskConfigFor(id)
    const job = (async () => {
      const img = await loadImage(photoSrc)
      const width = img.naturalWidth
      const height = img.naturalHeight
      const pixels = readPixels(img, width, height)
      let mask
      let body = null
      if (config.maskSrc) {
        const maskPixels = readPixels(await loadImage(config.maskSrc), width, height)
        mask = new Uint8ClampedArray(width * height)
        for (let p = 0; p < mask.length; p += 1) mask[p] = maskPixels[p * 4 + 3]
      } else {
        ({ mask, body } = buildBodyMask({ data: pixels, width, height }, config))
      }
      const bodyLightness = maskedBodyLightness({ data: pixels }, mask)
      return { width, height, pixels, mask, bodyLightness, body, handMade: Boolean(config.maskSrc) }
    })()
    job.catch(() => sourceCache.delete(id))
    sourceCache.set(id, job)
  }
  return sourceCache.get(id)
}

function toObjectUrl(pixels, width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d').putImageData(new ImageData(pixels, width, height), 0, 0)
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(URL.createObjectURL(blob)) : reject(new Error('Render failed'))),
      'image/webp', 0.92)
  })
}

function cached(key, make) {
  if (!urlCache.has(key)) {
    const job = make().then((url) => { readyUrls.set(key, url); return url })
    job.catch(() => urlCache.delete(key))
    urlCache.set(key, job)
  }
  return urlCache.get(key)
}

/** Promise<objectURL> of the vehicle painted `hex` (memoized). */
export function paintedUrl(id, photoSrc, hex) {
  return cached(`${id}|${hex}`, async () => {
    const v = await loadVehicle(id, photoSrc)
    const pixels = new Uint8ClampedArray(v.pixels)
    recolorPixels(pixels, v.mask, v.bodyLightness, hex)
    return toObjectUrl(pixels, v.width, v.height)
  })
}

/** Promise<objectURL> of the original photo with the mask shown in red. */
export function maskOverlayUrl(id, photoSrc) {
  return cached(`${id}|mask`, async () => {
    const v = await loadVehicle(id, photoSrc)
    const pixels = new Uint8ClampedArray(v.pixels)
    overlayMaskPixels(pixels, v.mask)
    return toObjectUrl(pixels, v.width, v.height)
  })
}

export function readyUrl(id, variant) {
  return readyUrls.get(`${id}|${variant}`) ?? null
}

export function canRecolor() {
  if (typeof document === 'undefined') return false
  try {
    return Boolean(document.createElement('canvas').getContext('2d'))
  } catch {
    return false
  }
}
