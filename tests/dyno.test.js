import test from 'node:test'
import assert from 'node:assert/strict'
import { CARS, ENGINES, TRANSMISSIONS } from '../src/constants/config.js'
import { VehiclePhysics } from '../src/engine/physics.js'
import { dynoCurve } from '../src/engine/specs.js'

test('dyno covers idle to redline and converts torque into mechanical horsepower', () => {
  for (const engine of Object.values(ENGINES)) {
    const curve = dynoCurve(engine)
    assert.equal(curve[0].rpm, engine.idleRpm)
    assert.equal(curve.at(-1).rpm, engine.redline)
    for (const point of curve) {
      assert.ok(point.torqueNm > 0)
      assert.ok(Math.abs(point.powerHp - point.torqueNm * point.rpm / 7121) < 0.2)
    }
  }
})

test('live dyno responds to throttle and clears at shutdown', () => {
  const car = new VehiclePhysics({ car: CARS[0], engine: ENGINES['inline-4'], transmission: TRANSMISSIONS.automatic })
  for (let i = 0; i < 30; i++) car.update(1 / 60, { throttle: 1 })
  const { torqueNm, powerHp, rpm } = car.snapshot()
  assert.ok(torqueNm > 0 && powerHp > 0)
  assert.ok(Math.abs(powerHp - torqueNm * rpm / 7121) < 0.2)
  car.setIgnition(false)
  assert.equal(car.snapshot().powerHp, 0)
  assert.equal(car.snapshot().torqueNm, 0)
})

test('driving peaks retain the output and rpm of each independent maximum', () => {
  const car = new VehiclePhysics({ car: CARS[0], engine: ENGINES['inline-4'], transmission: TRANSMISSIONS.automatic })
  const samples = Array.from({ length: 300 }, () => car.update(1 / 60, { throttle: 1 }))
  car.setIgnition(false)
  for (const [key, field] of [['peakTorque', 'torqueNm'], ['peakPower', 'powerHp']]) {
    const peak = samples.reduce((a, b) => a[field] >= b[field] ? a : b)
    assert.deepEqual(car.snapshot()[key], { value: peak[field], rpm: peak.rpm })
    assert.ok(peak[field] > 0)
  }
  car.reset()
  assert.equal(car.snapshot().peakPower.value, 0)
})
