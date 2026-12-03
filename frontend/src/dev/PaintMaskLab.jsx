// DEVELOPMENT ONLY (/dev/paint-masks): check the automatic paint masks.
// Each row: red mask overlay, detected body color + thresholds, sample paints.
// Not included in production builds (see App.jsx).
import { useEffect, useState } from 'react'
import { PaintedVehicle } from '../components/CarArt'
import { loadVehicle } from '../lib/carPaint'
import { VEHICLE_PHOTOS } from '../lib/vehicleCatalog'
import blueHatch from './fixtures/car-blue-hatch.webp'
import redSedan from './fixtures/car-red-sedan.webp'

const TEST_VEHICLES = [
  { id: 'test-blue-hatch', photo: blueHatch, note: 'Blue body, gloss-black pillars and roof (should NOT be painted)' },
  { id: 'test-red-sedan', photo: redSedan, note: 'Red body with body-colored pillars (should be painted)' },
  ...Object.entries(VEHICLE_PHOTOS).map(([id, photo]) => ({ id, photo, note: 'App vehicle (silver / neutral body)' })),
]
const SAMPLE_COLORS = ['#1fa39a', '#e8c21a', '#121417']

function BodyInfo({ id, photo }) {
  const [info, setInfo] = useState(null)
  useEffect(() => {
    let active = true
    loadVehicle(id, photo).then((v) => { if (active) setInfo(v) })
    return () => { active = false }
  }, [id, photo])
  if (!info) return <p className="lab__info">Analysing…</p>
  const { body, handMade, bodyLightness } = info
  return (
    <p className="lab__info">
      {handMade ? 'Hand-made mask' : (
        <>
          Body: <strong>{body.kind}</strong>
          {body.kind === 'chromatic' && <> · hue {Math.round(body.hue)}°</>}
          {' '}· lightness {body.lightness.toFixed(2)} · chroma {body.chroma.toFixed(2)}
          {' '}· painted-area lightness {bodyLightness.toFixed(2)}
        </>
      )}
    </p>
  )
}

export default function PaintMaskLab() {
  return (
    <main className="lab">
      <h1>Paint mask lab</h1>
      <p className="lab__info">
        Red = pixels that get painted. Pillars, roof line, bumpers and all body panels should be red;
        windows, tyres, wheels, lights and grille should not.
      </p>
      {TEST_VEHICLES.map((v) => (
        <section key={v.id} className="lab__row" data-vehicle={v.id}>
          <h2>{v.id}</h2>
          <p className="lab__info">{v.note}</p>
          <BodyInfo id={v.id} photo={v.photo} />
          <div className="lab__images">
            <PaintedVehicle id={v.id} photo={v.photo} debugMask title={`${v.id} mask`} />
            {SAMPLE_COLORS.map((hex) => (
              <PaintedVehicle key={hex} id={v.id} photo={v.photo} hex={hex} title={`${v.id} ${hex}`} />
            ))}
          </div>
        </section>
      ))}
    </main>
  )
}
