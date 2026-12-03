// Optional per-vehicle overrides for the automatic paint mask, keyed by the
// vehicle/model ID used in src/lib/vehicleCatalog.js.
//
// {
//   thresholds: { ...any key of MASK_DEFAULTS in src/lib/carMask.js },
//   include: [polygon, ...],   // always paint these areas
//   exclude: [polygon, ...],   // never paint these areas (black trim, black roof...)
//   maskSrc: url,              // hand-made mask PNG (white/opaque = paint); replaces the auto mask
// }
//
// Polygons are lists of [x, y] in FRACTIONS of the image size (0..1), so they
// survive image resizing. Use the red mask overlays at /dev/paint-masks
// (development server) to check the result.
//
// Example: a model whose pillars are black trim and should never be painted
//   'example-model': {
//     exclude: [[[0.55, 0.15], [0.57, 0.15], [0.57, 0.35], [0.55, 0.35]]],
//   },
// Example: a hand-made mask
//   'example-model': { maskSrc: new URL('../assets/vehicles/mask-example.png', import.meta.url).href },

export const VEHICLE_MASK_CONFIG = {
  // The app's five photos have SILVER bodies: their glass is nearly the same
  // grey as the paint and some panes meet the body without a dark seal, so the
  // auto mask can't separate them reliably. Their window panes are listed
  // here, traced on the glass side of each pillar seal so the pillars stay
  // paintable; everything else (body, pillars, roof line, bumpers,
  // reflections) is still found automatically. Colored cars normally need no
  // entry at all.
  sedan: {
    exclude: [
      [[0.3441, 0.3452], [0.3788, 0.2902], [0.4419, 0.2232], [0.5051, 0.2083], [0.5669, 0.2083], [0.5612, 0.2232], [0.5303, 0.2976], [0.5032, 0.3720], [0.4798, 0.3720], [0.4104, 0.3571]],
      [[0.5846, 0.2247], [0.6073, 0.2173], [0.6503, 0.2098], [0.6515, 0.3571], [0.5354, 0.3676], [0.5499, 0.2976]],
      [[0.6616, 0.2098], [0.7386, 0.2202], [0.7670, 0.2530], [0.7860, 0.3125], [0.7828, 0.3452], [0.6629, 0.3571]],
    ],
  },
  suv: {
    exclude: [
      [[0.3081, 0.2649], [0.3535, 0.1786], [0.4293, 0.0818], [0.5581, 0.0818], [0.5442, 0.1488], [0.5234, 0.2232], [0.5126, 0.2679]],
      [[0.5915, 0.0982], [0.6313, 0.0893], [0.6332, 0.2708], [0.5366, 0.2753], [0.5461, 0.2232], [0.5688, 0.1488]],
      [[0.6313, 0.0893], [0.6452, 0.0893], [0.6452, 0.2679], [0.6332, 0.2708]],
      [[0.6452, 0.0893], [0.7260, 0.0938], [0.7525, 0.2604], [0.6452, 0.2679]],
      [[0.7437, 0.1012], [0.7891, 0.1116], [0.8112, 0.2083], [0.7607, 0.2232]],
    ],
  },
  coupe: {
    exclude: [
      [[0.3365, 0.3363], [0.3788, 0.2679], [0.4419, 0.2083], [0.5619, 0.1994], [0.5126, 0.3571]],
      [[0.5934, 0.2113], [0.6755, 0.2054], [0.7260, 0.2455], [0.7620, 0.3051], [0.6944, 0.3125], [0.5556, 0.3304], [0.5682, 0.2753]],
    ],
  },
  truck: {
    exclude: [
      [[0.3081, 0.2262], [0.3535, 0.1488], [0.3977, 0.0893], [0.5284, 0.0818], [0.5189, 0.1488], [0.5051, 0.2232], [0.4968, 0.2560]],
      [[0.5593, 0.1042], [0.6092, 0.0923], [0.6124, 0.2679], [0.5297, 0.2679], [0.5309, 0.2232], [0.5455, 0.1488]],
      [[0.6199, 0.0893], [0.6913, 0.0938], [0.7039, 0.2530], [0.6199, 0.2649]],
    ],
  },
  van: {
    exclude: [
      [[0.2355, 0.2976], [0.2904, 0.2083], [0.3725, 0.1116], [0.5051, 0.0952], [0.5126, 0.1012], [0.5126, 0.1190], [0.5032, 0.1488], [0.4735, 0.2232], [0.4495, 0.2917]],
      [[0.5442, 0.1086], [0.5985, 0.1042], [0.5997, 0.2902], [0.4703, 0.2946], [0.4968, 0.2232], [0.5253, 0.1488]],
      [[0.6073, 0.1042], [0.7102, 0.1071], [0.7165, 0.2902], [0.6073, 0.2917]],
      [[0.7260, 0.1190], [0.8144, 0.1310], [0.8365, 0.2232], [0.8270, 0.2917], [0.7260, 0.2917]],
    ],
  },
}

export function maskConfigFor(id) {
  return VEHICLE_MASK_CONFIG[id] ?? {}
}
