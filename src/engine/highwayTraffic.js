import * as THREE from 'three'
import { roadJoin } from './roadJoin.js'
import { CARS_PER_LANE } from './highwayPilot.js'
import { LANE, OPPOSITE } from '../maps/highwayDimensions.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

const paints = [0xbd3836, 0xdce3e9, 0x314777, 0xb3ada5, 0x306358, 0xd89436]

export function trafficPose(world, distance, offset) {
  const p = world.pointAtDistance(distance)
  const a = world.pointAtDistance(distance - 5)
  const b = world.pointAtDistance(distance + 5)
  const heading = Math.atan2(b.x - a.x, a.z - b.z)
  // Follow the same joined edges as the lane markings. Rotating a long
  // lateral offset around the centreline makes oncoming cars surge at bends.
  const raw = p.distance / world.data.step
  const segments = world.segments
  const index = Math.min(Math.floor(raw), segments.length - 1)
  const from = roadJoin(segments[index - 1], segments[index])
  const to = roadJoin(segments[index], segments[index + 1])
  const t = index === segments.length - 1
    ? (p.distance - index * world.data.step) / (world.data.length - index * world.data.step)
    : raw - index
  return {
    x: p.x + (from.x + (to.x - from.x) * t) * offset,
    z: p.z + (from.z + (to.z - from.z) * t) * offset,
    y: p.y + 0.06, heading, pitch: Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z)),
  }
}

// Join transverse body sections from nose to tail. The narrower upper
// sections give the doors, windscreen and rear pillars their own rake.
function coachwork(sections) {
  const rings = sections.map(([z, w, base, top, crown]) => [
    [-w * 0.86, base, z], [w * 0.86, base, z],
    [w, base + (top - base) * 0.27, z], [w, top - 0.07, z],
    [crown, top, z], [-crown, top, z], [-w, top - 0.07, z],
    [-w, base + (top - base) * 0.27, z],
  ])
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(rings.flat(2), 3))
  const indices = []
  const end = (rings.length - 1) * 8
  for (let i = 0; i < end; i++) {
    const next = i % 8 === 7 ? i - 7 : i + 1
    indices.push(i, next, i + 8, next, next + 8, i + 8)
  }
  for (let i = 1; i < 7; i++) indices.push(0, i + 1, i, end, end + i, end + i + 1)
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry.toNonIndexed()
}

function vehicleParts(tall) {
  const shell = [], trim = [], rear = [], front = [], glass = [], alloy = []
  const box = (parts, w, h, d, x, y, z, radius = 0) => {
    const geo = radius ? new RoundedBoxGeometry(w, h, d, 1, radius)
      : new THREE.BoxGeometry(w, h, d).toNonIndexed()
    parts.push(geo.translate(x, y, z))
  }
  const roof = tall ? 1.7 : 1.43
  const belt = tall ? 1.07 : 0.95
  const tail = tall ? 1.78 : 0.98
  shell.push(coachwork([
    [-2.28, 0.78, 0.31, 0.85, 0.69], [-2.09, 0.91, 0.24, 0.9, 0.76],
    [-1.48, 0.94, 0.23, belt, 0.81], [-0.95, 0.91, 0.22, belt + 0.03, 0.81],
    [0.65, 0.9, 0.22, belt + 0.04, 0.8], [1.41, 0.94, 0.24, belt + 0.08, 0.82],
    [2.07, 0.92, 0.29, belt + 0.07, 0.82], [2.27, 0.82, 0.34, belt + 0.04, 0.75],
  ]))
  glass.push(coachwork([
    [-1.18, 0.81, belt - 0.05, belt + 0.05, 0.76],
    [-0.44, 0.83, belt - 0.03, roof - 0.04, 0.67],
    [0.2, 0.83, belt, roof, 0.69], [tail, 0.8, belt + 0.02, roof - 0.04, 0.68],
    [tall ? 2.12 : 1.87, 0.78, belt, belt + 0.1, 0.7],
  ]))
  box(shell, 1.42, 0.085, tail + 0.58, 0, roof - 0.018, (tail - 0.44) / 2, 0.04)
  box(trim, 1.69, 0.15, 4.42, 0, 0.29, 0)
  box(trim, 1.13, 0.24, 0.09, 0, 0.53, -2.26)
  box(trim, 1.55, 0.12, 0.09, 0, 0.38, 2.23)
  box(trim, 0.53, 0.18, 0.05, 0, 0.63, 2.27)
  box(alloy, 0.35, 0.055, 0.02, 0, 0.63, 2.3)
  box(alloy, 0.1, 0.065, 0.03, 0, 0.84, 2.28)
  box(rear, 0.38, 0.035, 0.045, 0, roof - 0.04, tail + 0.09)
  if (tall) box(shell, 1.51, 0.065, 0.28, 0, roof - 0.01, tail + 0.09)
  for (const side of [-1, 1]) {
    box(trim, 0.045, roof - belt, 0.105, side * 0.834, (roof + belt) / 2, 0.15)
    box(alloy, 0.04, 0.03, 2.56, side * 0.84, belt + 0.035, 0.23)
    for (const z of [-0.1, 0.94]) box(alloy, 0.04, 0.045, 0.19, side * 0.91, belt - 0.11, z)
    box(shell, 0.16, 0.1, 0.22, side * 0.98, 1.07, -0.9, 0.04)
    box(rear, 0.43, 0.085, 0.12, side * 0.63, 0.84, 2.25, 0.035)
    box(rear, 0.075, tall ? 0.26 : 0.15, 0.12, side * 0.8, 0.78, 2.24)
    box(front, 0.41, 0.09, 0.1, side * 0.62, 0.76, -2.26, 0.035)
    for (const axle of [-1, 1]) {
      const wheel = (parts, radius, depth, x) => parts.push(
        new THREE.CylinderGeometry(radius, radius, depth, 20).toNonIndexed()
          .rotateZ(Math.PI / 2).translate(side * x, 0.34, axle * 1.44))
      wheel(trim, 0.34, 0.24, 0.84)
      wheel(alloy, 0.238, 0.025, 0.956)
      wheel(trim, 0.205, 0.026, 0.96)
      for (let i = 0; i < 5; i++) alloy.push(new THREE.BoxGeometry(0.02, 0.44, 0.029)
        .toNonIndexed().rotateX(i * Math.PI / 5).translate(side * 0.976, 0.34, axle * 1.44))
    }
  }
  return [shell, trim, rear, front, glass, alloy].map(parts =>
    mergeGeometries(parts.map(part => part.deleteAttribute('uv'))))
}

export function createTraffic(scene, world, glow) {
  const group = new THREE.Group()
  scene.add(group)
  const materials = [
    new THREE.MeshPhysicalMaterial({ roughness: 0.27, metalness: 0.42, clearcoat: 0.75, clearcoatRoughness: 0.15 }),
    new THREE.MeshStandardMaterial({ color: 0x101721, roughness: 0.45 }),
    new THREE.MeshBasicMaterial({ color: 0xff2315 }),
    new THREE.MeshBasicMaterial({ color: 0xfff5d5 }),
    new THREE.MeshStandardMaterial({ color: 0x182834, roughness: 0.11, metalness: 0.55 }),
    new THREE.MeshStandardMaterial({ color: 0xc4c9cf, roughness: 0.3, metalness: 0.75 }),
  ]
  const batches = [false, true].map(tall => vehicleParts(tall).map((geometry, i) => {
    const mesh = new THREE.InstancedMesh(geometry, materials[i], 96)
    mesh.frustumCulled = false
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    group.add(mesh)
    return mesh
  }))
  const car = new THREE.Object3D()
  const paint = new THREE.Color()
  let elapsed = 0
  const batch = (geometry, color) => {
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({
      color, map: glow, transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
    }), 192)
    mesh.frustumCulled = false
    group.add(mesh)
    return mesh
  }
  const halos = batch(new THREE.PlaneGeometry(2.4, 1.7), 0xff2111)
  const beams = batch(new THREE.PlaneGeometry(3, 2), 0xffedcf)
  const streaks = batch(new THREE.PlaneGeometry(1.8, 9).rotateX(-Math.PI / 2), 0xffffff)
  const meshes = group.children
  const local = new THREE.Matrix4()
  const matrix = new THREE.Matrix4()
  return {
    group,
    update(cars, anchor, distance = anchor.distance ?? 0, dt = 0, night = false, wet = false, density = 2) {
      elapsed += dt
      for (const mesh of meshes) mesh.count = 0
      const draw = (offset, along, seed, yaw, opposing) => {
        if (along < 0 || along > world.data.length) return
        const pose = trafficPose(world, along, offset)
        car.position.set(pose.x - anchor.x, pose.y, pose.z - anchor.z)
        car.rotation.set(opposing ? -pose.pitch : pose.pitch, -pose.heading - yaw, 0, 'YXZ')
        car.updateMatrix()
        const parts = batches[seed % 3 === 0 ? 1 : 0]
        parts[0].setColorAt(parts[0].count, paint.setHex(paints[seed % paints.length]))
        for (const mesh of parts) mesh.setMatrixAt(mesh.count++, car.matrix)
        if (!night) return
        const lamp = opposing ? beams : halos
        const direction = opposing ? -1 : 1
        for (const side of [-1, 1]) {
          local.makeTranslation(side * 0.66, 0.83, direction * 2.35)
          lamp.setMatrixAt(lamp.count++, matrix.multiplyMatrices(car.matrix, local))
          if (wet) {
            local.makeTranslation(side * 0.66, 0.055, direction * 5)
            streaks.setColorAt(streaks.count, lamp.material.color)
            streaks.setMatrixAt(streaks.count++, matrix.multiplyMatrices(car.matrix, local))
          }
        }
      }
      for (const { offset, along, seed, yaw = 0 } of cars) draw(offset, along, seed, yaw, false)
      // Opposing vehicles remain beyond the median. Anchor spacing to route
      // distance so passing speeds stay independent of the player's speed.
      const spacing = 230 * 7 / CARS_PER_LANE[density]
      for (let lane = -1; density > 0 && lane <= 1; lane++) {
        const phase = elapsed * (26 - lane * 4) + lane * 73
        const first = Math.floor((distance + phase) / spacing)
        for (let i = first - Math.ceil(220 / spacing); i <= first + Math.ceil(920 / spacing); i++) {
          draw(OPPOSITE + lane * LANE, i * spacing - phase, Math.abs(i * 7 + lane), Math.PI, true)
        }
      }
      for (const mesh of meshes) {
        mesh.instanceMatrix.needsUpdate = true
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      }
    },
  }
}
