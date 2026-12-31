import test from 'node:test'
import assert from 'node:assert/strict'
import { getCar, getTransmission, getEngine } from '../src/constants/config.js'
import { FreeRoamVehiclePhysics } from '../src/engine/freeRoamPhysics.js'
import { performanceSummary } from '../src/engine/specs.js'
import { HIGHWAY_WORLDS } from '../src/maps/highwayWorld.js'

const car = getCar('volt-r')
const engine = getEngine(car.defaultEngine)
const transmission = getTransmission(car.defaultTransmission)
const vehicle = world => new FreeRoamVehiclePhysics({ car, engine, transmission, world })

test('Volt R launches on a fixed reduction and recovers battery energy under braking', () => {
  const spec = performanceSummary(car, engine, transmission)
  assert.equal(spec.gearCount, 1)
  assert.ok(spec.zeroTo100 > 0 && spec.zeroTo100 < 2)
  assert.ok(spec.topSpeedKmh > 600)
  const sim = vehicle(HIGHWAY_WORLDS.north)
  sim.pilot.configure({ density: 0 }, sim)
  for (let i = 0; i < 180; i++) sim.update(1 / 60, { throttle: 1 })
  assert.ok(sim.fuel < sim.fuelCapacity)
  for (let i = 0; i < 30; i++) sim.update(1 / 60, { brake: 1 })
  assert.ok(sim.fuelRate < 0)
})

test('traffic changes apply immediately and survive a teleport', () => {
  const sim = vehicle(HIGHWAY_WORLDS.north)
  let previous = -1
  for (let density = 0; density <= 4; density++) {
    sim.pilot.configure({ density }, sim)
    assert.ok(sim.pilot.cars.length > previous)
    previous = sim.pilot.cars.length
    assert.ok(sim.pilot.cars.every(npc => Math.abs(npc.along) > 25))
  }
  const p = sim.world.pointAtDistance(50000)
  sim.teleport(p.x, p.z, p.heading)
  assert.equal(sim.snapshot().trafficDensity, 4)
  assert.equal(sim.pilot.cars.length, previous)
})

for (const [name, world] of Object.entries(HIGHWAY_WORLDS)) {
  for (const density of [0, 1, 2, 4]) {
    test(`Volt R Extreme ${name} · traffic ${density}`, () => {
      const sim = vehicle(world)
      const pilot = sim.pilot
      pilot.configure({ density }, sim)
      pilot.engage('extreme', sim)
      assert.equal(pilot.setKmh, 600)
      for (let i = 0; i < 120 * 90; i++) {
        sim.update(1 / 120, {})
        if (pilot.mode === 'off' || sim.crashes) {
          assert.fail(`${sim.crashKind ?? 'disengaged'} at ${i / 120}s · ${world.nearestRoad(sim.x, sim.z).along}m`)
        }
      }
      assert.ok(world.nearestRoad(sim.x, sim.z).along > (density ? 2200 : 7000))
    })
  }
}
