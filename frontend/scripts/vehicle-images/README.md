# Vehicle images

`src/assets/vehicles/<model>-<color>.webp` holds one photo per body type and
color (5 models x 8 colors). They are the hand-made colorways in the ReachMe
Figma file, frame "All cars — 8 color collection" (node `198:18`).

- `build_colorways.py <raw-dir> colorways.txt <car-silver.png> <out-dir>`
  turns the Figma source images (saved under their image hash; the hash list
  is `colorways.txt`) into transparent photos on the Figma sedan's 1584×672
  frame: green/white backdrops removed, green showing through the windows
  turned into tinted glass, every model fitted to the same ground line.
- The app uses these photos directly for the 8 preset colors. The browser
  recolor below is only a fallback for a custom `#rrggbb` color.

Earlier pipeline (kept for the custom-color fallback):

- Sedan is the original Figma photo (`src/assets/figma/car-silver.png`).
- SUV, Coupe, Truck and Van were generated in the ReachMe Figma file (nodes
  `191:2`–`191:5`) with matching angle, paint and wheels on a green background.
- `key_background.py <raw-dir> <out-dir> <car-silver.png>` removes the green
  background and fits each car to the sedan photo's 1584×672 frame.
- Paint masks are no longer pre-generated: `src/lib/carMask.js` builds each
  photo's mask automatically in the browser (cached per image), and
  `src/lib/vehicleMaskConfig.js` holds optional per-vehicle overrides. Check
  masks at `/dev/paint-masks` (development server) or with the "Show paint
  mask" toggle in the vehicle picker.

`key_background.py` requires Python with `numpy` and `pillow` (not part of the backend requirements).
