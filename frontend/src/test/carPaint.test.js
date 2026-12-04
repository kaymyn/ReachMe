import { describe, expect, it } from 'vitest'
import { buildBodyMask, detectBody } from '../lib/carMask'
import { hexToHsl, overlayMaskPixels, recolorPixels } from '../lib/carPaint'
import { resolvePaintHex } from '../lib/vehicleLook'

// Synthetic car on a transparent background, drawn on a 60x40 grid scaled 3x
// (180x120) so parts have realistic proportions for the 2px dilate/feather:
//   body panels (rows 14-37)                    -> body color
//   roof band (rows 4-7) + pillar at x=10-13    -> darker, same hue (body-colored pillar)
//   black pillar at x=40-51 (12px, like a real pillar) -> near-black trim
//   window x=15-38, rows 8-13, behind a 1px black seal -> dark, washed-out tint
//   tail-light x=55-57, rows 20-25              -> clearly different hue
const S = 3
function makeCar(body) {
  const width = 60 * S
  const height = 40 * S
  const data = new Uint8ClampedArray(width * height * 4)
  const set = (x, y, [r, g, b], a = 255) => {
    const i = (y * width + x) * 4
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a
  }
  const shade = (rgb, f) => rgb.map((v) => Math.round(v * f))
  for (let Y = 4 * S; Y < 38 * S; Y += 1) {
    for (let X = 2 * S; X < 58 * S; X += 1) {
      const x = X / S
      const y = Y / S
      let c = shade(body, 1 - ((y - 4) / 34) * 0.25) // gentle top-to-bottom shading
      if (y < 8 || (x >= 10 && x < 14 && y < 14)) c = shade(body, 0.7) // roof + body-colored pillar
      if (x >= 40 && x < 52 && y < 14) c = [12, 12, 14] // black pillar
      if (y >= 8 && y < 14 && x >= 14 && x < 40) c = [8, 8, 8] // window seal
      if (y >= 9 && y < 13 && x >= 15 && x < 39) c = shade(body, 0.35).map((v) => Math.round(v * 0.5 + 30)) // tinted glass
      if (x >= 55 && y >= 20 && y < 26) c = body[0] > body[2] ? [240, 200, 20] : [220, 20, 20] // lamp, other hue
      set(X, Y, c)
    }
  }
  return { data, width, height }
}

const at = (mask, x, y) => mask[Math.round(y * S) * 60 * S + Math.round(x * S)]

describe('automatic body mask', () => {
  for (const [name, body] of [['blue', [30, 80, 200]], ['red', [200, 25, 30]]]) {
    it(`detects the ${name} body hue from the image itself`, () => {
      const car = makeCar(body)
      const { mask, body: detected } = buildBodyMask(car)
      expect(detected.kind).toBe('chromatic')
      const expectedHue = hexToHsl(`#${body.map((v) => v.toString(16).padStart(2, '0')).join('')}`).h
      expect(Math.min(Math.abs(detected.hue - expectedHue), 360 - Math.abs(detected.hue - expectedHue))).toBeLessThan(10)

      expect(at(mask, 30, 25)).toBeGreaterThan(200) // body panel
      expect(at(mask, 30, 5)).toBeGreaterThan(200) // roof edge (darker, same hue)
      expect(at(mask, 11, 10)).toBeGreaterThan(200) // body-colored pillar
      expect(at(mask, 45.5, 9)).toBeLessThan(40) // black pillar stays unpainted
      expect(at(mask, 27, 10.5)).toBeLessThan(40) // tinted window stays unpainted
      expect(at(mask, 56.5, 22.5)).toBeLessThan(40) // lamp stays unpainted
      expect(at(mask, 0, 0)).toBe(0) // transparent background
    })
  }

  it('treats a silver car as a neutral body', () => {
    const { body } = buildBodyMask(makeCar([150, 152, 156]))
    expect(body.kind).toBe('neutral')
    expect(detectBody).toBeTypeOf('function')
  })

  it('applies per-vehicle exclude regions (fractions of the image)', () => {
    const exclude = [[[0.4, 0.5], [0.6, 0.5], [0.6, 0.8], [0.4, 0.8]]]
    const { mask } = buildBodyMask(makeCar([30, 80, 200]), { exclude })
    expect(at(mask, 30, 25)).toBe(0)
    expect(at(mask, 10, 25)).toBeGreaterThan(200)
  })
})

describe('recolor', () => {
  const pixel = (rgb) => new Uint8ClampedArray([...rgb, 255, 60, 70, 80, 255, 0, 0, 0, 0])
  const mask = new Uint8ClampedArray([255, 0, 0])
  const lightness = ([r, g, b]) => (Math.max(r, g, b) + Math.min(r, g, b)) / 510

  it('replaces hue and saturation but keeps each pixel lightness', () => {
    const px = pixel([90, 90, 92]) // darker pillar pixel on a silver body
    recolorPixels(px, mask, 0.5, '#1fa39a')
    expect(Math.abs(lightness(px.slice(0, 3)) - lightness([90, 90, 92]))).toBeLessThan(0.02)
    expect(px[1]).toBeGreaterThan(px[0] + 20) // now teal
    expect([...px.slice(4, 8)]).toEqual([60, 70, 80, 255]) // unmasked pixel untouched
    expect([...px.slice(8, 12)]).toEqual([0, 0, 0, 0]) // transparent background kept
  })

  it('can still produce black and white (lightness scaled, shading kept)', () => {
    const dark = pixel([128, 128, 130])
    recolorPixels(dark, mask, 0.5, '#121417')
    expect(lightness(dark.slice(0, 3))).toBeLessThan(0.12)
    const light = pixel([128, 128, 130])
    recolorPixels(light, mask, 0.5, '#e2e6ea')
    expect(lightness(light.slice(0, 3))).toBeGreaterThan(0.8)
  })

  it('debug overlay tints only masked pixels red', () => {
    const px = pixel([100, 100, 100])
    overlayMaskPixels(px, mask)
    expect(px[0]).toBeGreaterThan(px[1] + 100)
    expect([...px.slice(4, 8)]).toEqual([60, 70, 80, 255])
  })

  it('accepts any hex color as well as preset names', () => {
    expect(resolvePaintHex('#1FA39A')).toBe('#1fa39a')
    expect(resolvePaintHex('Red')).toMatch(/^#[0-9a-f]{6}$/)
    expect(resolvePaintHex('not-a-color')).toBe(resolvePaintHex('Silver'))
  })
})
