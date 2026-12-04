// Vehicle heroes from Figma. Art is laid out on the 402px-wide Figma frame
// (status bar removed) and expressed in container-query units so it scales
// with the screen instead of overflowing narrow phones.
import { Link } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import { CarArt } from './CarArt'
import arrowLeft from '../assets/figma/arrow-left.svg'
import carDamaged from '../assets/figma/car-damaged.png'
import carSilver from '../assets/figma/car-silver.png'
import groundShadow from '../assets/figma/ground-shadow.svg'
import scanLine from '../assets/figma/scan-line.svg'
import statusDot from '../assets/figma/status-dot.svg'

const FRAME = 402
const cq = (px) => `${((px / FRAME) * 100).toFixed(3)}cqw`

const SHADOW_WIDE = { top: 228, left: 48, width: 320, height: 21 }
const SHADOW_NARROW = { top: 228, left: 48, width: 306, height: 16 }

// positions are Figma coordinates minus the 54px status bar
const VARIANTS = {
  reach: {
    height: 314,
    text: { lines: ['​', 'Reach', '​', 'Me'], size: 76, lineHeight: 83.6, top: -27, center: 209 },
    car: { src: carSilver, top: 85, left: -1, width: 410, height: 191 },
    shadow: SHADOW_WIDE,
    scan: true,
    shrinkLarge: true,
  },
  login: {
    height: 314,
    text: { lines: ['Reach', '​', 'Me'], size: 76, lineHeight: 83, top: 55, center: 201 },
    car: { src: carSilver, top: 78, left: -8, width: 410, height: 191 },
    shadow: SHADOW_NARROW,
  },
  damage: {
    height: 314,
    text: { lines: ['Damage'], size: 76, lineHeight: 83.6, top: 51, center: 201 },
    car: { src: carDamaged, top: 85, left: -1, width: 410, height: 191, crop: true },
    shadow: SHADOW_WIDE,
    scan: true,

    shrinkLarge: true,
  },
  insurance: {
    height: 314,
    text: {
      lines: ['Insurance', '-', 'Details'], size: 64, lineHeight: [70.4, 86.4, 70.4], top: 67, center: 200.5,
    },
    car: { src: carDamaged, top: 85, left: -1, width: 410, height: 191, crop: true },
    shadow: SHADOW_WIDE,
    scan: true,

    shrinkLarge: true,
  },
  additional: {
    height: 314,
    text: {
      lines: ['Additional', '​', '​', 'Information'], size: 64, lineHeight: 52,
      top: 72, center: 199, tracking: -2,
    },
    car: { src: carSilver, top: 81, left: -4, width: 410, height: 191, flip: true },
    shadow: { ...SHADOW_WIDE, flip: true },
    scan: true,
    shrinkLarge: true,
  },
  account: {
    height: 256,
    text: { lines: ['Reach', '-', 'Me'], size: 56, lineHeight: [62, 89, 62], top: 30, center: 213 },
    car: { src: carSilver, top: 51, left: 26, width: 350, height: 163 },
    shadow: { top: 183, left: 48, width: 306, height: 16 },
  },
}

// Taller body types fill more of the frame than the sedan; on the busy
// reporter heroes they are drawn smaller (anchored on the ground line).
const LARGE_BODY_TYPES = new Set(['SUV', 'Truck', 'Van'])
const LARGE_CAR_SCALE = 0.68

// A vehicle with a chosen look ({ bodyType, color }) replaces the default
// silver photo; same box, position and framing as the Figma car.
function HeroCar({ src, crop, vehicle }) {
  if (vehicle && (vehicle.bodyType || vehicle.color)) {
    return <CarArt type={vehicle.bodyType} color={vehicle.color} className="hero__car-art" />
  }
  return <img src={src} alt="" className={crop ? 'hero__car-img hero__car-img--crop' : 'hero__car-img'} />
}

function HeroArt({ text, car, shadow, vehicle, shrinkLarge }) {
  const shrink = shrinkLarge && LARGE_BODY_TYPES.has(vehicle?.bodyType)
  const lineHeights = Array.isArray(text.lineHeight)
    ? text.lineHeight
    : text.lines.map(() => text.lineHeight)
  return (
    <>
      <div
        className="hero__words"
        style={{
          top: cq(text.top),
          left: cq(text.center),
          fontSize: cq(text.size),
          letterSpacing: text.tracking ? cq(text.tracking) : undefined,
        }}
      >
        {text.lines.map((line, index) => (
          <p key={index} style={{ lineHeight: cq(lineHeights[index]) }}>{line}</p>
        ))}
      </div>
      {shadow && (
        <img
          className="hero__shadow"
          src={groundShadow}
          alt=""
          style={{
            // the svg includes its blur margin (14px around the 320x21 box)
            top: cq(shadow.top - 14),
            left: cq(shadow.left - 14),
            width: cq(shadow.width + 28),
            height: cq(shadow.height + 28),
            transform: [shadow.flip && 'scaleX(-1)', shrink && `scale(${LARGE_CAR_SCALE})`]
              .filter(Boolean).join(' ') || undefined,
          }}
        />
      )}
      <div
        className={shrink ? 'hero__car hero__car--shrunk' : 'hero__car'}
        style={{
          top: cq(car.top),
          left: cq(car.left),
          width: cq(car.width),
          height: cq(car.height),
          transform: car.flip ? 'scaleX(-1)' : undefined,
        }}
      >
        <HeroCar src={car.src} crop={car.crop} vehicle={vehicle} />
      </div>
    </>
  )
}

export function Signature({ back }) {
  if (back) {
    return (
      <div className="signature">
        <Link to={back.to} className="signature__back" aria-label={back.label ?? 'Go back'}>
          <img src={arrowLeft} alt="" width="18" height="18" />
          <span>{back.text ?? 'Vehicle owner'}</span>
        </Link>
      </div>
    )
  }
  return (
    <div className="signature">
      <img src={statusDot} alt="" width="6" height="6" />
      <span>A Safer Way to Reach Drivers</span>
    </div>
  )
}

/**
 * Tall hero with the large "Reach / Me" style words and the car.
 * `vehicle` ({ bodyType, color }) shows that vehicle instead of the silver car.
 */
export function HeroLarge({ variant = 'reach', back, vehicle, motion }) {
  const config = VARIANTS[variant]
  return (
    <header className={motion ? `hero hero--${motion}` : 'hero'} style={{ '--hero-height': cq(config.height) }}>
      <div className="hero__stage" aria-hidden="true">
        <HeroArt {...config} vehicle={vehicle} />
      </div>
      <div className="hero__top">
        <Signature back={back} />
        {config.scan && <img src={scanLine} alt="" width="20" height="20" />}
      </div>
      <span className="visually-hidden">ReachMe</span>
    </header>
  )
}

/** Short owner header: signature row, "ReachMe" wordmark, car on the right. */
export function HeroCompact({ back }) {
  const { vehicle } = useAuth()
  return (
    <header className="hero hero--compact">
      <div className="hero__top hero__top--compact">
        <Signature back={back} />
      </div>
      <p className="hero__wordmark">ReachMe</p>
      <div className="hero__compact-car" aria-hidden="true">
        {vehicle
          ? <CarArt type={vehicle.bodyType} color={vehicle.color} />
          : <img src={carSilver} alt="" className="hero__car-img" />}
      </div>
    </header>
  )
}

/** Thank-you composition: brand-blue page with Reach / Me and the car. */
export function ThankYouArt({ vehicle, driveIn = false }) {
  return (
    <div className={driveIn ? 'thanks-art thanks-art--drive-in' : 'thanks-art'} aria-hidden="true">
      <div className="thanks-art__words">
        <p>Reach</p>
        <p>{'​'}</p>
        <p>Me</p>
      </div>
      <img
        className="hero__shadow"
        src={groundShadow}
        alt=""
        style={{ top: cq(236 - 14), left: cq(48 - 14), width: cq(348), height: cq(49) }}
      />
      <div className="hero__car" style={{ top: cq(76), left: cq(-1), width: cq(410), height: cq(191) }}>
        <HeroCar src={carSilver} vehicle={vehicle} />
      </div>
    </div>
  )
}
