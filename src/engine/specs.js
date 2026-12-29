/**
 * Derived performance figures for the car selection screen.
 * These reuse the real simulation so the numbers stay honest.
 */

import { aspirationRatioAtRpm, defaultAspirationForEngine } from '../constants/config.js'
import { horsepower, torqueAtRpm, VehiclePhysics } from './physics.js'

const MS_TO_KMH = 3.6

// Reference output at full load; actual simulated output varies with pedal and boost.
export function dynoCurve(engine, aspiration = defaultAspirationForEngine(engine)) {
  const base = defaultAspirationForEngine(engine)
  const samples = new Set([engine.idleRpm, engine.redline, ...engine.torqueCurve.map(p => p.rpm)])
  for (let rpm = engine.idleRpm; rpm < engine.redline; rpm += 100) samples.add(rpm)
  return [...samples].filter(rpm => rpm >= engine.idleRpm && rpm <= engine.redline)
    .sort((a, b) => a - b).map(rpm => {
      const torqueNm = torqueAtRpm(engine, rpm) *
        aspirationRatioAtRpm(aspiration, base, rpm, engine.redline)
      return { rpm, torqueNm, powerHp: horsepower(torqueNm, rpm) }
    })
}

export function peakPowerHp(engine, aspiration = defaultAspirationForEngine(engine)) {
  const base = defaultAspirationForEngine(engine)
  const peakKw = Math.max(
    ...engine.torqueCurve.map((point) => {
      const torque = point.torque * aspirationRatioAtRpm(aspiration, base, point.rpm, engine.redline)
      return (torque * point.rpm) / 9549
    }),
  )
  return Math.round(peakKw * 1.34102)
}

export function peakTorqueNm(engine, aspiration = defaultAspirationForEngine(engine)) {
  const base = defaultAspirationForEngine(engine)
  return Math.round(
    Math.max(
      ...engine.torqueCurve.map(
        (point) => point.torque * aspirationRatioAtRpm(aspiration, base, point.rpm, engine.redline),
      ),
    ),
  )
}

function createTestVehicle(car, engine, transmission, aspiration) {
  return new VehiclePhysics({
    car,
    engine,
    transmission: {
      ...transmission,
      type: transmission.type === 'manual' ? 'automatic' : transmission.type,
      shiftUpFraction: transmission.type === 'manual' ? 0.94 : transmission.shiftUpFraction,
    },
    aspiration,
  })
}

export function estimateZeroTo100(car, engine, transmission, aspiration) {
  const vehicle = createTestVehicle(car, engine, transmission, aspiration)
  const target = 100 / MS_TO_KMH
  let time = 0
  const dt = 0.02

  while (vehicle.speed < target && time < 25) {
    vehicle.update(dt, { throttle: 1, brake: 0, steer: 0 })
    time += dt
  }

  return vehicle.speed >= target ? time : null
}

export function estimateTopSpeed(car, engine, transmission, aspiration) {
  const vehicle = createTestVehicle(car, engine, transmission, aspiration)
  const dt = 0.05

  for (let time = 0; time < 70; time += dt) {
    vehicle.update(dt, { throttle: 1, brake: 0, steer: 0 })
  }

  return Math.round(vehicle.speed * MS_TO_KMH)
}

export function performanceSummary(car, engine, transmission, aspiration) {
  return {
    powerHp: peakPowerHp(engine, aspiration),
    torqueNm: peakTorqueNm(engine, aspiration),
    zeroTo100: estimateZeroTo100(car, engine, transmission, aspiration),
    topSpeedKmh: estimateTopSpeed(car, engine, transmission, aspiration),
    gearCount: transmission.gearRatios.length,
  }
}


/** Approximate combined fuel use in L/100 km for the engine selection list. */
export function estimatedFuelConsumption(engine) {
  const displacement = engine.displacement ?? 2
  const forced = ['turbo', 'twin-turbo', 'supercharger'].includes(engine.induction)
  const efficiency = engine.fuelEfficiency ?? 1
  const idle = (0.35 + displacement * 0.26) * efficiency
  const full = (displacement * 28 + (forced ? 10 : 0)) * efficiency
  // Reference: a light 25% load at 35% of redline, roughly 100 km/h.
  return idle + (full - idle) * 0.25 * (0.35 + 0.65 * 0.35)
}
