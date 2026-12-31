// Run with `node scripts/volt-endurance.mjs 0` for empty roads or 1–4 for traffic.
import { HIGHWAY_WORLDS } from '../src/maps/highwayWorld.js'
import { FreeRoamVehiclePhysics } from '../src/engine/freeRoamPhysics.js'
import { getCar, getEngine, getTransmission } from '../src/constants/config.js'

const car = getCar('volt-r')
const density = Number(process.argv[2] ?? 0)
for (const world of Object.values(HIGHWAY_WORLDS)) {
  const sim = new FreeRoamVehiclePhysics({ car, world,
    engine: getEngine(car.defaultEngine), transmission: getTransmission(car.defaultTransmission) })
  const pilot = sim.pilot
  pilot.configure({ density }, sim)
  pilot.engage('extreme', sim)
  const trace = []
  for (let i = 0; i < 120 * 36000; i++) {
    if (i % 30 === 0) {
      const road = world.nearestRoad(sim.x, sim.z)
      const offset = (sim.x - road.x) * Math.cos(road.heading) + (sim.z - road.z) * Math.sin(road.heading)
      trace.push([Math.round(road.along), Math.round(sim.speed), +offset.toFixed(2), pilot.lane,
        pilot.cars.filter(n => Math.abs(n.along - road.along) < 35)
          .map(n => [n.seed, Math.round(n.along - road.along), +n.offset.toFixed(2), n.lane.offset])])
      if (trace.length > 10) trace.shift()
    }
    sim.update(1 / 120, {})
    if (pilot.mode === 'off' || sim.crashes || (i > 1200 && sim.speed < 0.1)) break
  }
  const remaining = world.data.length - world.nearestRoad(sim.x, sim.z).along
  if (sim.crashes) console.log(JSON.stringify(trace))
  console.log(world.data.name, { density, seconds: Math.round(sim.elapsed), remaining,
    peakKmh: Math.round(sim.maxSpeed * 3.6), battery: Math.round(sim.fuel), crashes: sim.crashes,
    mode: pilot.mode, reason: sim.crashKind ?? pilot.reason })
  if (sim.crashes || pilot.mode === 'off' || Math.abs(remaining) > 10) process.exitCode = 1
}
