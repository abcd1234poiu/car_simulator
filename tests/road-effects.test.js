import { HighwayPilot } from '../src/engine/highwayPilot.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { rubberIntensity } from '../src/engine/tyreEffects.js'
import { createTraffic } from '../src/engine/highwayTraffic.js'
import { HIGHWAY_WORLDS } from '../src/maps/highwayWorld.js'

test('rubber follows driven wheels and ABS scuffs are lighter than lock-up', () => {
  const state = { ignition: true, speed: 9, gear: 1, throttle: 1, tractionLimited: true }
  for (const drive of ['FWD', 'RWD', 'AWD']) {
    assert.equal(rubberIntensity(state, true, drive) > 0, drive !== 'RWD')
    assert.equal(rubberIntensity(state, false, drive) > 0, drive !== 'FWD')
  }
  const abs = rubberIntensity({ speed: 15, absActive: true }, true, 'RWD')
  assert.ok(abs > 0 && abs < rubberIntensity({ speed: 15, wheelsLocked: true }, true, 'RWD'))
  assert.equal(rubberIntensity({ speed: 20 }, false, 'RWD'), 0)
})

test('PLUS traffic moves in both routes and remains bounded after a long teleport', () => {
  for (const world of Object.values(HIGHWAY_WORLDS)) {
    const traffic = createTraffic(new THREE.Scene(), world)
    const pilot = new HighwayPilot(world)
    const matrix = new THREE.Matrix4()
    const position = dt => {
      pilot.advance(dt, { along: 0 }, 0, 0)
      traffic.update(pilot.cars, world.SPAWN)
      traffic.group.children[0].getMatrixAt(0, matrix)
      return new THREE.Vector3().setFromMatrixPosition(matrix)
    }
    assert.ok(position(0).distanceTo(position(0.1)) > 1)
    const middle = world.data.length / 2
    traffic.update(new HighwayPilot(world, middle).cars, world.pointAtDistance(middle), middle, 0.1, true, true)
    for (const mesh of traffic.group.children) {
      assert.ok(mesh.count > 0 && mesh.count <= mesh.instanceMatrix.count)
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix)
        assert.ok(Math.hypot(matrix.elements[12], matrix.elements[14]) < 1100)
      }
    }
  }
})
