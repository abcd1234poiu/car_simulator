import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export function ridge(out, a, b, nx, nz, side, index, ridges) {
  // Shared boundary samples prevent elevation cracks when streaming.
  const row = (p, i) => [180, 215, 270, 355, 475, 650, 900].map((d, k) => {
    const foothill = -1.5 + 4 * Math.sin((i + side * 3) * 0.23)
    const relief = 9 + 5 * Math.sin(i * 0.13 + side * 7 + k * 0.47) +
      3 * Math.cos(i * 0.4 - k) + 1.6 * Math.sin(i * 1.78 + side * k)
    const measured = ridges?.[i]?.[side < 0 ? 0 : 1]?.[k - 1]
    const y = measured == null ? p.y + foothill + k * relief
      : THREE.MathUtils.lerp(p.y + foothill, measured, Math.min(1, k / 3))
    return [p.x + nx * side * d, y, p.z + nz * side * d]
  })
  const left = row(a, index), right = row(b, index + 1)
  for (let j = 1; j < left.length; j++) {
    out.push(...left[j - 1], ...left[j], ...right[j], ...right[j], ...right[j - 1], ...left[j - 1])
  }
}

export async function buildingsNear(world, along, signal) {
  const p = world.pointAtDistance(along)
  const { origin, lonScale = 110930 } = world.data
  const lat = origin.lat - p.z / 111195, lon = origin.lon + p.x / lonScale
  const query = `[out:json][timeout:15];way["building"](around:650,${lat},${lon});out geom 600;`
  const res = await fetch('https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(query),
    { signal: AbortSignal.any([signal, AbortSignal.timeout(22000)]) })
  if (!res.ok) throw new Error('Buildings unavailable')
  const { elements } = await res.json()
  return elements.flatMap(({ geometry, tags }) => {
    if (!geometry || geometry.length < 4 || geometry.length > 160) return []
    const points = geometry.map(q => new THREE.Vector2((q.lon - origin.lon) * lonScale,
      (q.lat - origin.lat) * 111195))
    if (!points[0].equals(points.at(-1))) return []
    const road = world.nearestRoad(points[0].x, -points[0].y)
    if (!road || road.distance > 168 || points.some(q => {
      const distance = world.nearestRoad(q.x, -q.y)?.distance
      return distance == null || distance < 30
    })) return []
    const height = parseFloat(tags.height) || parseFloat(tags['building:levels']) * 3 || 7
    return [{ points, y: road.y, height: THREE.MathUtils.clamp(height, 2, 150) }]
  })
}

export function addBuildings(group, footprints, origin) {
  const parts = []
  for (const { points, y, height } of footprints) {
    if (Math.hypot(points[0].x - origin.x, points[0].y + origin.z) > 900) continue
    const shape = new THREE.Shape(points.map(q => new THREE.Vector2(q.x - origin.x, q.y + origin.z)))
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: height + 4, bevelEnabled: false })
    parts.push(geometry.rotateX(-Math.PI / 2).translate(0, y - 4, 0))
  }
  if (!parts.length) return
  const merged = mergeGeometries(parts)
  parts.forEach(part => part.dispose())
  group.add(new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ color: 0xbdb7a8 })))
}
