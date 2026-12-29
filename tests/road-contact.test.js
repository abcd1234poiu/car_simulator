import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { rigRoadContact, placeCar } from '../src/engine/roadContact.js'

test('turning and suspension move the body, not the tyre contact points or shadow', () => {
  const group = new THREE.Group()
  const shadow = new THREE.Group()
  shadow.userData.contactShadow = true
  group.add(shadow)
  const wheels = []
  for (const x of [-0.8, 0.8]) for (const z of [-1.3, 1.3]) {
    const pivot = new THREE.Group()
    pivot.position.set(x, 0.32, z)
    group.add(pivot)
    wheels.push({ pivot, spin: new THREE.Group(), front: z < 0 })
  }
  const rig = rigRoadContact({ group, wheels }, { wheelRadius: 0.32 })
  const height = (x, z) => 3 + x * 0.03 - z * 0.05
  for (const sign of [-1, 1]) {
    placeCar(rig, { x: 0, z: 0, heading: sign, bodyRoll: sign * 0.03,
      bodyPitch: 0.04, suspensionTravel: 0.23, wheelSteer: sign * 0.12 },
    0, 0, height, 0.06, 1 / 60)
    assert.equal(shadow.parent, group)
    assert.equal(rig.body.rotation.z, sign * 0.03)
    for (const { pivot, front } of wheels) {
      const bottom = pivot.localToWorld(new THREE.Vector3(0, -0.32, 0))
      assert.ok(Math.abs(bottom.y - height(bottom.x, bottom.z) - 0.06) < 0.002)
      assert.equal(pivot.rotation.y, front ? sign * 0.12 : 0)
    }
  }
})
