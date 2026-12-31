import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

const mix = THREE.MathUtils.lerp
const bell = (x, spread) => Math.exp(-((x / spread) ** 2))

// Smooth longitudinal sections with separate cross-sections for the sill,
// shoulder and crown. Local +Z points toward the rear bumper.
export function addSportBody(group, car, shape, paint, glass, trim, metal) {
  const gt = car.bodyStyle === 'gt'
  const half = shape.length / 2
  const axle = car.wheelbase / 2
  const radius = car.wheelRadius
  const arch = radius + 0.042
  const point = (x, y, z) => new THREE.Vector3(x, y, z)
  const mesh = (name, geometry, material) => {
    const part = new THREE.Mesh(geometry, material)
    part.name = name
    part.castShadow = true
    group.add(part)
    return part
  }
  function panel(name, cols, rows, at, material, reverse = false) {
    const vertices = [], faces = []
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        vertices.push(at(i / cols, j / rows))
        if (!i || !j) continue
        const d = vertices.length - 1, a = d - cols - 2
        if (reverse) faces.push(a, d - 1, a + 1, a + 1, d - 1, d)
        else faces.push(a, a + 1, d - 1, a + 1, d, d - 1)
      }
    }
    const geometry = new THREE.BufferGeometry().setFromPoints(vertices)
    geometry.setIndex(faces)
    geometry.computeVertexNormals()
    return mesh(name, geometry, material)
  }
  function seam(at, material = trim, size = 0.004) {
    const path = new THREE.CatmullRomCurve3(Array.from({ length: 21 }, (_, i) => at(i / 20)))
    mesh('panel-edge', new THREE.TubeGeometry(path, 32, size, 6), material)
  }
  const width = z => shape.width / 2 - 0.045 + 0.06 * bell(Math.abs(z) - axle, 0.56)
    - 0.045 * (Math.abs(z) / half) ** 10
  const wrap = (x, z) => z - Math.sign(z) * 0.14 * x ** 10 * (Math.abs(z) / half) ** 12
  const deck = z => 0.946 + 0.052 * z - 0.072 * bell(z + half, 0.42)
    + (gt ? 0.042 : 0.01) * bell(z - axle, 0.82) - 0.04 * bell(z - half, 0.21)
  const shoulder = z => deck(z) - 0.07 + 0.048 * bell(Math.abs(z) - axle, 0.56)
  const top = (x, z) => point(width(z) * x,
    mix(deck(z), shoulder(z), x ** 8) + 0.018 * bell(Math.abs(x) - 0.74, 0.1), wrap(x, z))
  panel('sculpted-deck', 48, 100, (u, v) => top(u * 2 - 1, mix(-half, half, v)), paint, true)
  for (const side of [-1, 1]) {
    const flank = (z, t) => {
      const d = Math.abs(Math.abs(z) - axle)
      const bottom = d < arch ? radius + Math.sqrt(arch ** 2 - d ** 2) : 0.19
      const y = mix(bottom, shoulder(z), t)
      const x = width(z) - 0.045 * (1 - t) ** 4 + 0.012 * Math.sin(t * Math.PI)
        - 0.026 * bell(t - 0.34, 0.23) * bell(z, 0.85)
      return point(side * x, y, wrap(1, z))
    }
    panel('quarter-panel', 240, 16, (u, v) => flank(mix(-half, half, u), v), paint, side > 0)
    for (const end of [-1, 1]) {
      const edge = (u, inset) => {
        const a = u * Math.PI
        const z = end * axle + Math.cos(a) * arch
        return point(side * (width(z) - inset), radius + Math.sin(a) * arch, z)
      }
      panel('wheel-well', 48, 1, (u, v) => edge(u, mix(0.034, 0.32, v)), trim, side < 0)
      seam(u => edge(u, 0.021), paint, 0.026)
    }
    for (const z of [-0.82, 0.78]) {
      seam(t => flank(z - 0.07 * (1 - t) ** 2, t).add(point(side * 0.002, 0, 0)))
    }
    seam(t => top(side * (0.51 + t * 0.14), mix(-half + 0.16, -0.96, t)), trim, 0.003)
    seam(t => top(side * 0.73, mix(1.6, half, t)), trim, 0.003)
    const mirror = mesh('mirror-cap', new THREE.SphereGeometry(1, 24, 14), paint)
    mirror.scale.set(0.118, 0.064, 0.092)
    mirror.position.set(side * 1.018, 1.01, -0.69)
    const lens = mesh('mirror-glass', new THREE.SphereGeometry(1, 24, 12), metal)
    lens.scale.set(0.097, 0.048, 0.023)
    lens.position.set(side * 1.018, 1.012, -0.63)
    seam(t => point(side * mix(0.8, 1.01, t), mix(0.91, 1, t), -0.69), trim, 0.025)
    const handle = mesh('flush-handle', new RoundedBoxGeometry(0.03, 0.034, 0.17, 2, 0.014), metal)
    handle.position.copy(flank(0.55, 0.82))
  }
  for (const end of [-1, 1]) {
    const z = end * half
    panel('bumper', 48, 14, (u, t) => {
      const x = 2 * u - 1
      return point(x * (width(z) - 0.045 * (1 - t) ** 4 + 0.012 * Math.sin(t * Math.PI)),
        mix(0.19, top(x, z).y, t), wrap(x, z) + end * 0.025 * (1 - x ** 4) * Math.sin(Math.PI * t))
    }, paint, end < 0)
  }

  // Bow the windscreens across the roof and sweep the outer edges back
  // into painted pillars. The fastback has a longer, lower rear slope.
  const roofFront = car.electric ? -0.59 : gt ? -0.41 : -0.31
  const roofRear = car.electric ? 0.32 : gt ? 0.55 : 0.48
  const nose = car.electric ? -1.46 : gt ? -1.19 : -1.07
  const tail = car.electric ? 1.91 : gt ? 1.61 : 1.84
  const roof = (x, v) => point(x * (0.686 + 0.018 * Math.sin(Math.PI * v)),
    (car.electric ? 1.28 : gt ? 1.367 : 1.348) + 0.025 * Math.sin(Math.PI * v) - 0.068 * x ** 4,
    mix(roofFront + 0.072 * x ** 2, roofRear - 0.066 * x ** 2, v))
  panel('roof-skin', 36, 16, (u, v) => roof(2 * u - 1, v), car.electric ? glass : paint, true)
  for (const rear of [false, true]) {
    const screen = (x, t) => {
      const z = rear ? tail - x ** 2 * 0.17 : nose + x ** 2 * 0.12
      const lower = top(x * 0.91, z)
      const p = lower.lerp(roof(x, Number(rear)), t)
      p.y += Math.sin(t * Math.PI) * (rear ? 0.041 : 0.018)
      return p
    }
    const edge = rear ? 0.81 : 0.94
    panel(rear ? 'backlight' : 'windscreen', 34, 18,
      (u, v) => screen((2 * u - 1) * edge, v), glass, !rear)
    for (const side of [-1, 1]) {
      panel('roof-pillar', 8, 18, (u, v) => screen(side * mix(edge, 1, u), v), paint, rear === (side < 0))
      seam(t => screen(side * edge, t), trim, 0.009)
    }
    seam(u => screen(2 * u - 1, 0.99), trim, 0.007)
  }
  for (const side of [-1, 1]) {
    const sideWindow = (u, t) => {
      const z = mix(nose + 0.12, tail - 0.17, u)
      const p = top(side * 0.91, z).lerp(roof(side, u), t)
      p.y += Math.sin(Math.PI * t) * mix(0.018, 0.041, u)
      return p
    }
    const division = gt ? 0.79 : 0.75
    for (const [a, b, material] of [[0, 0.035, paint], [0.035, 0.51, glass],
      [0.51, 0.55, trim], [0.55, division, glass], [division, 1, paint]]) {
      panel('sail-panel', 16, 18, (u, v) => sideWindow(mix(a, b, u), v), material, side > 0)
    }
    seam(t => sideWindow(t * division, 0.016), trim, 0.012)
    seam(t => sideWindow(t * division, 0.98), trim, 0.012)
  }
}
