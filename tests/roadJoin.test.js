import test from 'node:test'
import assert from 'node:assert/strict'
import { roadJoin } from '../src/engine/roadJoin.js'

test('shared corner preserves perpendicular width on both segments', () => {
  const north = { dx: 0, dz: -80, lengthSq: 6400 }
  const east = { dx: 40, dz: 0, lengthSq: 1600 }
  assert.deepEqual(roadJoin(north, east), { x: 1, z: 1 })
  assert.deepEqual(roadJoin(null, north), { x: 1, z: 0 })
  assert.deepEqual(roadJoin(north, null), { x: 1, z: 0 })
})
