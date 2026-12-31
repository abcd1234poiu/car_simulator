import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { routeData, corridors } from '../src/maps/eastCoast.js'
import { makeWorld } from '../src/maps/highwayWorld.js'
import { addBuildings, ridge } from '../src/engine/roadside.js'

test('online route sampling keeps a regular grid and the correct destinations', () => {
  for (const route of Object.values(corridors)) {
    const data = routeData(route, [[101, 3], [101, 3], [101, 3.02], [101, 3.06]])
    const world = makeWorld(data)
    assert.equal(world.TELEPORT_POINTS.at(-1).name, route.to)
    assert.ok(Math.abs(world.pointAtDistance(1200).z + 1200) < 0.01)
    assert.equal(world.nearestRoad(0, -800).along, 800)
  }
})

test('building meshes batch and remain local after origin shift', () => {
  const group = new THREE.Group()
  const points = [[101, 50], [111, 50], [111, 55], [101, 55]].map(([x,y]) => new THREE.Vector2(x,y))
  const house = { points, y: 30, height: 8 }
  addBuildings(group, [house, house], { x: 100, z: -50 })
  assert.equal(group.children.length, 1)
  const bounds = new THREE.Box3().setFromObject(group)
  assert.equal(bounds.min.x, 1)
  assert.equal(bounds.max.y, 38)
})

test('terrain strips join along the entire ridge on straight sections', () => {
  const a = [], b = []
  const p = z => ({ x: 0, y: 11, z })
  ridge(a, p(0), p(80), 1, 0, 1, 0)
  ridge(b, p(80), p(160), 1, 0, 1, 1)
  assert.equal(a.length, 108)
  for (let i = 0; i < a.length; i += 18) assert.deepEqual(a.slice(i+6,i+9), b.slice(i+3,i+6))
})
