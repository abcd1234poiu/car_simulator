import test from 'node:test'
import assert from 'node:assert/strict'
import { interpolateTelemetry } from '../src/engine/renderTelemetry.js'

test('traffic follows stable identities through overtakes and skips recycled positions', () => {
  const previous = { traffic: [
    { seed: 1, along: 10, offset: 0 },
    { seed: 2, along: 10.1, offset: 3.75 },
    { seed: 3, along: 1100, offset: 0 },
  ] }
  const current = { traffic: [
    { seed: 3, along: -440, offset: 0 },
    { seed: 2, along: 10.2, offset: 3.75 },
    { seed: 1, along: 10.4, offset: 0.02, yaw: 0.04 },
  ] }
  const { traffic } = interpolateTelemetry(previous, current, 0.5)
  assert.equal(traffic[0].along, -440)
  assert.equal(traffic[1].offset, 3.75)
  assert.deepEqual(traffic[2], { seed: 1, along: 10.2, offset: 0.01, yaw: 0.02 })
})

test('fixed-step states interpolate smoothly between 120 Hz physics updates', () => {
  const previous = { x: 10, y: 2, z: -5, heading: 0.1, signedSpeed: 20, bodyRoll: 0 }
  const current = { x: 10.2, y: 2.1, z: -5.1, heading: 0.2, signedSpeed: 21, bodyRoll: 0.04 }
  const half = interpolateTelemetry(previous, current, 0.5)
  assert.ok(Math.abs(half.x - 10.1) < 1e-9)
  assert.ok(Math.abs(half.heading - 0.15) < 1e-9)
  assert.ok(Math.abs(half.bodyRoll - 0.02) < 1e-9)
  assert.equal(current.x, 10.2, 'physics snapshot is not mutated')
})

test('heading interpolation takes the short path across ±pi', () => {
  const a = { heading: Math.PI - 0.1 }
  const b = { heading: -Math.PI + 0.1 }
  const half = interpolateTelemetry(a, b, 0.5)
  assert.ok(Math.abs(Math.abs(half.heading) - Math.PI) < 1e-9)
})
