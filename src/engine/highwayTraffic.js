import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

const paints = [0xbd3836, 0xdce3e9, 0x314777, 0xb3ada5, 0x306358, 0xd89436]

export function trafficPose(world, distance, offset) {
  const p = world.pointAtDistance(distance)
  const a = world.pointAtDistance(distance - 5)
  const b = world.pointAtDistance(distance + 5)
  const heading = Math.atan2(b.x - a.x, a.z - b.z)
  return {
    x: p.x + Math.cos(heading) * offset, z: p.z + Math.sin(heading) * offset,
    y: p.y + 0.06, heading, pitch: Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z)),
  }
}

function vehicleParts(tall) {
  const shell = [], trim = [], rear = [], front = []
  const box = (parts, w, h, d, x, y, z, radius = 0) => {
    const geo = radius ? new RoundedBoxGeometry(w, h, d, 1, radius)
      : new THREE.BoxGeometry(w, h, d).toNonIndexed()
    parts.push(geo.translate(x, y, z))
  }
  const roof = tall ? 1.74 : 1.45
  box(shell, 1.88, 0.78, 4.55, 0, 0.69, 0, 0.19)
  box(trim, 1.67, roof - 0.9, tall ? 3.18 : 2.67, 0, (roof + 0.9) / 2, tall ? 0.47 : 0.19, 0.23)
  box(shell, 1.52, 0.1, tall ? 2.83 : 2.16, 0, roof, tall ? 0.47 : 0.19, 0.045)
  box(trim, 1.72, 0.13, 4.48, 0, 0.3, 0)
  box(trim, 0.94, 0.25, 0.08, 0, 0.6, -2.26)
  box(front, 0.4, 0.12, 0.04, 0, 0.59, 2.28)
  for (const side of [-1, 1]) {
    box(shell, 0.16, 0.1, 0.22, side * 0.98, 1.07, -0.9, 0.04)
    box(rear, 0.42, 0.14, 0.09, side * 0.66, 0.84, 2.26, 0.04)
    box(front, 0.46, 0.14, 0.09, side * 0.65, 0.81, -2.26, 0.04)
    for (const axle of [-1, 1]) {
      trim.push(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14).toNonIndexed()
        .rotateZ(Math.PI / 2).translate(side * 0.84, 0.34, axle * 1.44))
    }
  }
  return [shell, trim, rear, front].map(parts => mergeGeometries(parts))
}

export function createTraffic(scene, world) {
  const group = new THREE.Group()
  scene.add(group)
  const materials = [
    new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.25 }),
    new THREE.MeshStandardMaterial({ color: 0x101721, roughness: 0.45 }),
    new THREE.MeshBasicMaterial({ color: 0xff2315 }),
    new THREE.MeshBasicMaterial({ color: 0xfff5d5 }),
  ]
  const batches = [false, true].map(tall => vehicleParts(tall).map((geometry, i) => {
    const mesh = new THREE.InstancedMesh(geometry, materials[i], 40)
    mesh.frustumCulled = false
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    group.add(mesh)
    return mesh
  }))
  const car = new THREE.Object3D()
  const paint = new THREE.Color()
  return {
    group,
    update(cars, anchor) {
      for (const mesh of group.children) mesh.count = 0
      for (const { offset, along, seed, yaw = 0 } of cars) {
        if (along < 0 || along > world.data.length) continue
        const pose = trafficPose(world, along, offset)
        car.position.set(pose.x - anchor.x, pose.y, pose.z - anchor.z)
        car.rotation.set(pose.pitch, -pose.heading - yaw, 0, 'YXZ')
        car.updateMatrix()
        const parts = batches[seed % 3 === 0 ? 1 : 0]
        parts[0].setColorAt(parts[0].count, paint.setHex(paints[seed % paints.length]))
        for (const mesh of parts) mesh.setMatrixAt(mesh.count++, car.matrix)
      }
      for (const mesh of group.children) {
        mesh.instanceMatrix.needsUpdate = true
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      }
    },
  }
}
