// Automatic body-paint mask for a vehicle photo (transparent background).
//
//  1. Detect the body color from the image itself:
//     - hue histogram of colored (saturated) car pixels; if colored pixels are
//       a large share of the car, the dominant hue is the body hue
//     - otherwise the body is neutral (silver/white/grey/black): use the
//       dominant lightness of the low-saturation pixels instead
//  2. Seed with pixels that clearly match the body.
//  3. Region-grow from the seeds into connected pixels that continue the
//     paint: same hue, or darker / lighter / less saturated versions of it
//     (pillars, roof edge, shaded panels, reflections). Growth stops at sharp
//     lightness edges and at pixels that are clearly a different hue or
//     nearly-black neutral (window tint, tyres, grille, black trim).
//  4. Bridge: add paint-like pieces that sit within a few px of the body but
//     are cut off by a thin seam (bright pillar strips, trim-separated panels).
//  5. Fill small enclosed holes (door handles, speckles) that aren't lamps.
//  6. Dilate a few px and feather so there are no gaps or fringes.
// All thresholds are relative to the detected body (see `resolveThresholds`),
// and every value can be overridden per vehicle (src/lib/vehicleMaskConfig.js).

export const MASK_DEFAULTS = {
  // body detection
  coloredChroma: 0.12, // chroma (max-min) above which a pixel counts as "colored"
  chromaticShare: 0.15, // share of colored car pixels that makes the body chromatic
  // seeds (relative to the body's own lightness / chroma)
  seedLightness: 0.1, // |L - bodyL| for neutral seeds
  seedHue: 15, // degrees from body hue for chromatic seeds
  minSeedComponent: 0.003, // drop seed islands smaller than this share of the car
  // body detection samples this vertical band of the car (doors / lower panels,
  // below the windows and above the tyres) as fractions of the car's height
  bandTop: 0.45,
  bandBottom: 0.72,
  // growth
  growStep: 0.055, // max lightness jump between neighbouring pixels while growing
  keepChroma: 0.45, // darker pixels must keep this share of the body's saturation (pillars do, glass doesn't)
  reflectionLightness: 0.9, // washed-out pixels count as reflections only if at least this x body lightness
  glassDarkness: 0.6, // neutral bodies: pixels darker than this x body lightness are glass / trim
  growHue: 35, // degrees from body hue still accepted while growing
  nearBlack: 0.38, // neutral pixels darker than nearBlack * bodyL are never paint
  otherHue: 40, // degrees away from body hue that is "clearly a different hue"
  otherHueChroma: 0.22, // ...when the pixel is at least this saturated
  // bridging: paint-like pieces cut off by a thin seam (e.g. a bright pillar
  // strip) are added when they lie within bridgeGap px of the painted body
  bridgeGap: 3,
  bridgeMaxPiece: 0.015, // ...and are smaller than this share of the car
  bridgeLightness: 0.85, // neutral bodies: bridged pixels must be this bright x body (pillar strips, reflections)
  // clean-up
  holeFill: 0.0015, // fill enclosed holes smaller than this share of the car
  holeMaxChroma: 0.2, // ...unless they are colored (lamps, indicators)
  dilate: 2, // px
  feather: 1.5, // px
}

// ---------------------------------------------------------------------------
// pixel analysis

function analyze({ data, width, height }) {
  const n = width * height
  const H = new Float32Array(n)
  const C = new Float32Array(n)
  const L = new Float32Array(n)
  const A = new Uint8Array(n)
  for (let p = 0, i = 0; p < n; p += 1, i += 4) {
    const r = data[i] / 255
    const g = data[i + 1] / 255
    const b = data[i + 2] / 255
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const c = max - min
    C[p] = c
    L[p] = (max + min) / 2
    A[p] = data[i + 3] > 127 ? 1 : 0
    if (c > 0) {
      let h
      if (max === r) h = ((g - b) / c) % 6
      else if (max === g) h = (b - r) / c + 2
      else h = (r - g) / c + 4
      H[p] = (h * 60 + 360) % 360
    }
  }
  return { H, C, L, A, n, width, height }
}

const hueDistance = (a, b) => {
  const d = Math.abs(a - b) % 360
  return d > 180 ? 360 - d : d
}

/** Detect the body color of a vehicle photo. */
export function detectBody(px, t = MASK_DEFAULTS) {
  const { H, C, L, A, n, width } = px
  // vertical extent of the car, for the door band
  let top = Infinity
  let bottom = -1
  for (let p = 0; p < n; p += 1) {
    if (!A[p]) continue
    const y = Math.floor(p / width)
    if (y < top) top = y
    if (y > bottom) bottom = y
  }
  const bandFrom = top + (bottom - top) * t.bandTop
  const bandTo = top + (bottom - top) * t.bandBottom
  const inBand = (p) => {
    const y = Math.floor(p / width)
    return y >= bandFrom && y <= bandTo
  }
  let carPixels = 0
  let colored = 0
  const hueBins = new Float64Array(36)
  for (let p = 0; p < n; p += 1) {
    if (!A[p]) continue
    carPixels += 1
    if (C[p] >= t.coloredChroma && L[p] > 0.1 && L[p] < 0.92) {
      colored += 1
      hueBins[Math.floor(H[p] / 10) % 36] += C[p]
    }
  }
  if (carPixels === 0) return { kind: 'empty', carPixels }

  const values = (pick) => {
    const out = []
    for (let p = 0; p < n; p += 1) if (A[p] && pick(p)) out.push(p)
    return out
  }
  const median = (arr, f) => {
    if (!arr.length) return 0
    const v = arr.map(f).sort((a, b) => a - b)
    return v[Math.floor(v.length / 2)]
  }

  if (colored / carPixels >= t.chromaticShare) {
    let peak = 0
    for (let b = 1; b < 36; b += 1) if (hueBins[b] > hueBins[peak]) peak = b
    // circular mean of the peak bin and its neighbours
    let sx = 0
    let sy = 0
    for (let p = 0; p < n; p += 1) {
      if (!A[p] || C[p] < t.coloredChroma) continue
      const bin = Math.floor(H[p] / 10) % 36
      if (Math.min(Math.abs(bin - peak), 36 - Math.abs(bin - peak)) <= 1) {
        const rad = (H[p] * Math.PI) / 180
        sx += Math.cos(rad) * C[p]
        sy += Math.sin(rad) * C[p]
      }
    }
    const hue = ((Math.atan2(sy, sx) * 180) / Math.PI + 360) % 360
    const body = values((p) => inBand(p) && C[p] >= t.coloredChroma && hueDistance(H[p], hue) < 20)
    return {
      kind: 'chromatic',
      hue,
      lightness: median(body, (p) => L[p]),
      chroma: median(body, (p) => C[p]),
      carPixels,
    }
  }

  // neutral body: dominant lightness of low-saturation pixels in the door band
  const bins = new Float64Array(25)
  for (let p = 0; p < n; p += 1) {
    if (A[p] && inBand(p) && C[p] < t.coloredChroma && L[p] > 0.2) bins[Math.min(24, Math.floor(L[p] * 25))] += 1
  }
  let mode = 0
  for (let b = 1; b < 25; b += 1) if (bins[b] > bins[mode]) mode = b
  const centre = (mode + 0.5) / 25
  const body = values((p) => inBand(p) && C[p] < t.coloredChroma && Math.abs(L[p] - centre) < 0.06)
  return {
    kind: 'neutral',
    hue: null,
    lightness: median(body, (p) => L[p]),
    chroma: median(body, (p) => C[p]),
    carPixels,
  }
}

/** Thresholds scaled to this car's body (dark cars get tighter limits, etc.). */
export function resolveThresholds(body, overrides = {}) {
  const t = { ...MASK_DEFAULTS, ...overrides }
  const scale = Math.max(0.35, Math.min(1.2, body.lightness / 0.5)) // relative to a mid-tone body
  return {
    ...t,
    seedLightness: overrides.seedLightness ?? t.seedLightness * scale,
    growStep: overrides.growStep ?? t.growStep * scale,
    darkLimit: (overrides.nearBlack ?? t.nearBlack) * body.lightness,
    neutralChroma: overrides.neutralChroma ?? Math.max(0.08, body.chroma + 0.06),
    lampChroma: overrides.lampChroma ?? Math.max(0.2, body.chroma + 0.15),
  }
}

// ---------------------------------------------------------------------------
// region growing

function isHardExcluded(p, px, body, t) {
  const { H, C, L } = px
  if (C[p] < t.neutralChroma && L[p] < t.darkLimit) return true // tyres, tint, grille, black trim
  if (body.kind === 'chromatic') {
    return C[p] > t.otherHueChroma && hueDistance(H[p], body.hue) > t.otherHue // lamps, other parts
  }
  return C[p] > t.lampChroma // neutral body: anything clearly colored is a lamp or badge
}

function matchesPaint(p, px, body, t) {
  const { H, C, L } = px
  const reflection = L[p] >= body.lightness * t.reflectionLightness
  if (body.kind === 'chromatic') {
    // washed-out pixels (hue unreliable): only bright reflections are paint
    if (C[p] < 0.08) return reflection
    if (hueDistance(H[p], body.hue) >= t.growHue) return false
    // same hue: darker is fine while it stays saturated (pillars, shaded
    // panels); low saturation is fine only when bright (highlights).
    // Dark AND washed-out = tinted glass picking up the body color.
    return C[p] >= body.chroma * t.keepChroma || reflection
  }
  return C[p] < body.chroma + 0.12 && L[p] >= body.lightness * t.glassDarkness
}

function isSeed(p, px, body, t) {
  const { H, C, L } = px
  if (body.kind === 'chromatic') {
    return hueDistance(H[p], body.hue) < t.seedHue && C[p] > body.chroma * 0.5
      && Math.abs(L[p] - body.lightness) < 0.25
  }
  return C[p] < body.chroma + 0.06 && Math.abs(L[p] - body.lightness) < t.seedLightness
}

/** 4-connected components of `on`; returns labels and sizes. */
function components(on, width, height) {
  const n = width * height
  const label = new Int32Array(n).fill(-1)
  const sizes = []
  const touchesEdge = []
  const queue = new Int32Array(n)
  for (let start = 0; start < n; start += 1) {
    if (!on[start] || label[start] !== -1) continue
    const id = sizes.length
    let head = 0
    let tail = 0
    let size = 0
    let edge = false
    queue[tail++] = start
    label[start] = id
    while (head < tail) {
      const p = queue[head++]
      size += 1
      const x = p % width
      const y = (p - x) / width
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) edge = true
      const neighbours = [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, y > 0 ? p - width : -1, y < height - 1 ? p + width : -1]
      for (const q of neighbours) {
        if (q >= 0 && on[q] && label[q] === -1) {
          label[q] = id
          queue[tail++] = q
        }
      }
    }
    sizes.push(size)
    touchesEdge.push(edge)
  }
  return { label, sizes, touchesEdge }
}

function grow(px, body, t) {
  const { L, A, n, width, height } = px
  const allowed = new Uint8Array(n)
  for (let p = 0; p < n; p += 1) allowed[p] = A[p] && !isHardExcluded(p, px, body, t) ? 1 : 0

  // seeds, minus tiny islands
  const seedOn = new Uint8Array(n)
  for (let p = 0; p < n; p += 1) seedOn[p] = allowed[p] && isSeed(p, px, body, t) ? 1 : 0
  const seedParts = components(seedOn, width, height)
  const minSeed = body.carPixels * t.minSeedComponent

  const region = new Uint8Array(n)
  const queue = new Int32Array(n)
  let tail = 0
  for (let p = 0; p < n; p += 1) {
    if (seedOn[p] && seedParts.sizes[seedParts.label[p]] >= minSeed) {
      region[p] = 1
      queue[tail++] = p
    }
  }
  let head = 0
  while (head < tail) {
    const p = queue[head++]
    const x = p % width
    const y = (p - x) / width
    const neighbours = [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, y > 0 ? p - width : -1, y < height - 1 ? p + width : -1]
    for (const q of neighbours) {
      if (q < 0 || region[q] || !allowed[q]) continue
      if (Math.abs(L[q] - L[p]) > t.growStep) continue // sharp edge: window seal, panel gap to glass
      if (!matchesPaint(q, px, body, t)) continue
      region[q] = 1
      queue[tail++] = q
    }
  }
  return { region, allowed }
}

// pieces of paint (same hue, or bright pillar strips / reflections on neutral
// bodies) separated from the grown body only by a thin seam
function bridge(region, allowed, px, body, t, excluded) {
  const { C, L, n, width, height, A } = px
  const candidate = new Uint8Array(n)
  for (let p = 0; p < n; p += 1) {
    if (region[p] || !allowed[p] || excluded[p]) continue
    const paintLike = body.kind === 'chromatic'
      ? matchesPaint(p, px, body, t)
      : C[p] < body.chroma + 0.12 && L[p] >= body.lightness * t.bridgeLightness
    candidate[p] = paintLike ? 1 : 0
  }
  const near = dilate(region, A, width, height, t.bridgeGap)
  const parts = components(candidate, width, height)
  const touches = new Uint8Array(parts.sizes.length)
  for (let p = 0; p < n; p += 1) {
    const id = parts.label[p]
    if (id >= 0 && near[p]) touches[id] = 1
  }
  const maxPiece = body.carPixels * t.bridgeMaxPiece
  for (let p = 0; p < n; p += 1) {
    const id = parts.label[p]
    if (id >= 0 && touches[id] && parts.sizes[id] <= maxPiece) region[p] = 1
  }
  return region
}

function fillSmallHoles(region, px, body, t) {
  const { A, C, n, width, height } = px
  const holes = new Uint8Array(n)
  for (let p = 0; p < n; p += 1) holes[p] = region[p] ? 0 : 1 // includes background
  const parts = components(holes, width, height)
  const maxHole = body.carPixels * t.holeFill
  const sumChroma = new Float64Array(parts.sizes.length)
  const opaque = new Uint8Array(parts.sizes.length).fill(1)
  for (let p = 0; p < n; p += 1) {
    const id = parts.label[p]
    if (id < 0) continue
    sumChroma[id] += C[p]
    if (!A[p]) opaque[id] = 0 // connected to the transparent background: not a hole
  }
  for (let p = 0; p < n; p += 1) {
    const id = parts.label[p]
    if (id < 0 || !opaque[id] || parts.touchesEdge[id]) continue
    if (parts.sizes[id] <= maxHole && sumChroma[id] / parts.sizes[id] < t.holeMaxChroma) region[p] = 1
  }
  return region
}

// ---------------------------------------------------------------------------
// polygons from per-vehicle config (fractions of width/height)

function fillPolygon(target, width, height, polygon, value) {
  const pts = polygon.map(([fx, fy]) => [fx * width, fy * height])
  const ys = pts.map((p) => p[1])
  const y0 = Math.max(0, Math.floor(Math.min(...ys)))
  const y1 = Math.min(height - 1, Math.ceil(Math.max(...ys)))
  for (let y = y0; y <= y1; y += 1) {
    const xs = []
    for (let i = 0; i < pts.length; i += 1) {
      const [ax, ay] = pts[i]
      const [bx, by] = pts[(i + 1) % pts.length]
      if ((ay <= y && by > y) || (by <= y && ay > y)) xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax))
    }
    xs.sort((a, b) => a - b)
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.max(0, Math.ceil(xs[k])); x <= Math.min(width - 1, Math.floor(xs[k + 1])); x += 1) {
        target[y * width + x] = value
      }
    }
  }
}

// ---------------------------------------------------------------------------
// morphology

function dilate(region, A, width, height, radius) {
  let current = region
  for (let r = 0; r < radius; r += 1) {
    const next = new Uint8Array(current)
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const p = y * width + x
        if (current[p] || !A[p]) continue
        if ((x > 0 && current[p - 1]) || (x < width - 1 && current[p + 1])
          || (y > 0 && current[p - width]) || (y < height - 1 && current[p + width])) next[p] = 1
      }
    }
    current = next
  }
  return current
}

function boxBlur(src, width, height, radius) {
  const r = Math.max(1, Math.round(radius))
  const tmp = new Float32Array(src.length)
  const out = new Float32Array(src.length)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sum = 0
      let count = 0
      for (let k = -r; k <= r; k += 1) {
        const xx = x + k
        if (xx >= 0 && xx < width) { sum += src[y * width + xx]; count += 1 }
      }
      tmp[y * width + x] = sum / count
    }
  }
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sum = 0
      let count = 0
      for (let k = -r; k <= r; k += 1) {
        const yy = y + k
        if (yy >= 0 && yy < height) { sum += tmp[yy * width + x]; count += 1 }
      }
      out[y * width + x] = sum / count
    }
  }
  return out
}

// ---------------------------------------------------------------------------

/**
 * Build the paint mask for one image.
 * @param {{data: Uint8ClampedArray, width: number, height: number}} image RGBA
 * @param {object} config optional per-vehicle config: { thresholds, include, exclude }
 * @returns {{ mask: Uint8ClampedArray, body: object, thresholds: object }}
 *          mask: one byte per pixel, 255 = fully painted
 */
export function buildBodyMask(image, config = {}) {
  const px = analyze(image)
  const body = detectBody(px, { ...MASK_DEFAULTS, ...config.thresholds })
  const { width, height, n, A } = px
  if (body.kind === 'empty') return { mask: new Uint8ClampedArray(n), body, thresholds: null }

  const t = resolveThresholds(body, config.thresholds)
  // per-vehicle exclude regions: never bridged into, and cleared at the end
  // (main growth may pass through them, e.g. to reach the roof past glass)
  const excluded = new Uint8Array(n)
  for (const polygon of config.exclude ?? []) fillPolygon(excluded, width, height, polygon, 1)

  const grown = grow(px, body, t)
  let region = bridge(grown.region, grown.allowed, px, body, t, excluded)
  region = fillSmallHoles(region, px, body, t)
  for (const polygon of config.include ?? []) fillPolygon(region, width, height, polygon, 1)
  region = dilate(region, A, width, height, t.dilate)

  const soft = boxBlur(Float32Array.from(region), width, height, t.feather)

  const mask = new Uint8ClampedArray(n)
  for (let p = 0; p < n; p += 1) {
    const alpha = image.data[p * 4 + 3] / 255
    mask[p] = excluded[p] ? 0 : Math.round(soft[p] * alpha * 255)
  }
  return { mask, body, thresholds: t }
}

/** Average lightness of the fully painted pixels (used by the recolor). */
export function maskedBodyLightness(image, mask) {
  let sum = 0
  let count = 0
  for (let p = 0; p < mask.length; p += 1) {
    if (mask[p] < 230) continue
    const i = p * 4
    const r = image.data[i]
    const g = image.data[i + 1]
    const b = image.data[i + 2]
    sum += (Math.max(r, g, b) + Math.min(r, g, b)) / 510
    count += 1
  }
  return count ? sum / count : 0.5
}
