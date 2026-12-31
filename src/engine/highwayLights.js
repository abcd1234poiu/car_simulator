import * as THREE from 'three'
import { RAIL } from '../maps/highwayDimensions.js'

export function glowMap() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  for (const [radius, alpha] of [[0, 1], [0.06, 1], [0.12, 0.55], [0.32, 0.18], [1, 0]]) {
    gradient.addColorStop(radius, 'rgba(255,255,255,' + alpha + ')')
  }
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 128, 128)
  return new THREE.CanvasTexture(canvas)
}

// Batch the distant lamps. Only the nearest fixtures need real point lights.
export function addLamps(group, segments, start, end, origin, map, night) {
  const count = (end - start) * 2
  const steel = new THREE.MeshStandardMaterial({ color: 0x859099 })
  const poles = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 10, 0.16), steel, count)
  const arms = new THREE.InstancedMesh(new THREE.BoxGeometry(6, 0.12, 0.14), steel, count)
  const bulbs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.74, 0.24, 0.38),
    new THREE.MeshBasicMaterial({ color: night ? 0xffde93 : 0x777777 }), count * 2)
  const glow = []
  const fixtures = []
  const matrix = new THREE.Matrix4()
  for (let i = start; i < end; i++) {
    const { a, b, dx, dz } = segments[i]
    const angle = Math.atan2(dx, -dz)
    const nx = Math.cos(angle), nz = Math.sin(angle)
    for (const t of [0.25, 0.75]) {
      const x = a.x - origin.x + dx * t + nx * (RAIL + 0.6)
      const z = a.z - origin.z + dz * t + nz * (RAIL + 0.6)
      const y = a.y + (b.y - a.y) * t
      const id = fixtures.length
      poles.setMatrixAt(id, matrix.makeTranslation(x, y + 5, z))
      matrix.makeRotationY(-angle)
      arms.setMatrixAt(id, matrix.setPosition(x, y + 10, z))
      for (const side of [-1, 1]) {
        const bx = x + nx * side * 3, bz = z + nz * side * 3
        bulbs.setMatrixAt(id * 2 + Number(side > 0), matrix.setPosition(bx, y + 9.9, bz))
        glow.push(bx, y + 9.85, bz)
      }
      fixtures.push(new THREE.Vector3(x - nx * 4, y + 9, z - nz * 4))
    }
  }
  group.add(poles, arms, bulbs)
  if (night) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(glow, 3))
    group.add(new THREE.Points(geometry, new THREE.PointsMaterial({
      map, size: 15, color: 0xff833a, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending,
    })))
  }
  return fixtures
}
