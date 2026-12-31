import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { surface, surfaceMap } from '../src/engine/outdoorMaterials.js'

test('road texture stays fixed when the highway render origin changes', () => {
  const map = surfaceMap()
  function sample(x, z) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([51 - x, 0, -82 - z], 3))
    const road = surface(new THREE.Mesh(geometry), map, 7, { x, z })
    return road.geometry.attributes.uv.array
  }
  const a = sample(0, 0), b = sample(160, -80)
  for (let i = 0; i < 2; i++) {
    const delta = a[i] - b[i]
    assert.ok(Math.abs(delta - Math.round(delta)) < 0.00001)
  }
  assert.equal(map.wrapS, THREE.RepeatWrapping)
  assert.equal(map.wrapT, THREE.RepeatWrapping)
  map.dispose()
})
