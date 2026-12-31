/**
 * Lightweight, locally bundled PLUS route geometry. Coordinates and elevations
 * are sampled from the OSM/SRTM-derived Berkelana route packs (see README).
 * Only a short window is sent to the renderer; the complete route stays in a
 * compact spatial index for driving and map interaction.
 */
import north from './data/north.json' with { type: 'json' }
import south from './data/south.json' with { type: 'json' }

const CELL = 240
import { PAVEMENT as ROAD_HALF_WIDTH } from './highwayDimensions.js'
const SHOULDER = 2
const key = (x, z) => `${x},${z}`
const clamp = (value, low, high) => Math.max(low, Math.min(high, value))

export function makeWorld(data) {
  const points = data.points.map(([x, z, y]) => ({ x, z, y }))
  const segments = points.slice(1).map((b, index) => {
    const a = points[index]
    const dx = b.x - a.x
    const dz = b.z - a.z
    return { a, b, index, dx, dz, lengthSq: dx * dx + dz * dz,
      minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x),
      minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z) }
  })
  const hash = new Map()
  for (const segment of segments) {
    for (let cx = Math.floor((segment.minX - 20) / CELL); cx <= Math.floor((segment.maxX + 20) / CELL); cx += 1) {
      for (let cz = Math.floor((segment.minZ - 20) / CELL); cz <= Math.floor((segment.maxZ + 20) / CELL); cz += 1) {
        const cell = key(cx, cz)
        if (!hash.has(cell)) hash.set(cell, [])
        hash.get(cell).push(segment)
      }
    }
  }
  const bounds = {
    minX: Math.min(...points.map((p) => p.x)) - 1000,
    maxX: Math.max(...points.map((p) => p.x)) + 1000,
    minZ: Math.min(...points.map((p) => p.z)) - 1000,
    maxZ: Math.max(...points.map((p) => p.z)) + 1000,
  }
  const headingAt = (segment) => Math.atan2(segment.dx, -segment.dz)
  const lastIndex = segments.length - 1
  const lastLength = data.length - lastIndex * data.step
  const pointAtDistance = (distance) => {
    const along = clamp(distance, 0, data.length)
    const index = Math.min(lastIndex, Math.floor(along / data.step))
    const t = (along - index * data.step) / (index === lastIndex ? lastLength : data.step)
    const segment = segments[index]
    return { x: segment.a.x + segment.dx * t, z: segment.a.z + segment.dz * t,
      y: segment.a.y + (segment.b.y - segment.a.y) * t,
      heading: headingAt(segment), distance: along }
  }
  const nearby = (x, z) => {
    const cx = Math.floor(x / CELL)
    const cz = Math.floor(z / CELL)
    const seen = new Set()
    const result = []
    for (let dx = -1; dx <= 1; dx += 1) for (let dz = -1; dz <= 1; dz += 1) {
      for (const segment of hash.get(key(cx + dx, cz + dz)) ?? []) {
        if (!seen.has(segment.index)) { seen.add(segment.index); result.push(segment) }
      }
    }
    return result
  }
  const nearestRoad = (x, z, searchAll = false) => {
    let best = null
    let bestSq = Infinity
    const inspect = (candidates) => {
      for (const segment of candidates) {
        const t = clamp(((x - segment.a.x) * segment.dx + (z - segment.a.z) * segment.dz) /
          (segment.lengthSq || 1), 0, 1)
        const px = segment.a.x + segment.dx * t
        const pz = segment.a.z + segment.dz * t
        const dSq = (x - px) ** 2 + (z - pz) ** 2
        if (dSq < bestSq) {
          bestSq = dSq
          best = { x: px, z: pz, y: segment.a.y + (segment.b.y - segment.a.y) * t,
            distance: Math.sqrt(dSq), heading: headingAt(segment), segment, t,
            along: segment.index * data.step + t * (segment.index === lastIndex ? lastLength : data.step) }
        }
      }
    }
    inspect(nearby(x, z))
    if (!best || searchAll) inspect(segments)
    return best
  }
  const surfaceHeightAt = (x, z) => nearestRoad(x, z)?.y ?? points[0].y
  const surfaceSlopeAlong = (x, z, heading, distance = 4) => {
    const dx = Math.sin(heading) * distance
    const dz = -Math.cos(heading) * distance
    return (surfaceHeightAt(x + dx, z + dz) - surfaceHeightAt(x - dx, z - dz)) / (2 * distance)
  }
  const isOnRoad = (x, z) => (nearestRoad(x, z)?.distance ?? Infinity) <= ROAD_HALF_WIDTH + SHOULDER
  const nearestRoadHeading = (x, z, heading = 0) => {
    const nearest = nearestRoad(x, z)
    if (!nearest || nearest.distance > ROAD_HALF_WIDTH + SHOULDER) return null
    const h = nearest.heading
    const opposite = h + Math.PI
    const turn = (target) => Math.abs(Math.atan2(Math.sin(target - heading), Math.cos(target - heading)))
    return turn(h) < turn(opposite) ? h : opposite
  }
  const resolveCollision = (x, z, radius) => {
    if (x < bounds.minX + radius) return { x: bounds.minX + radius, z, nx: 1, nz: 0 }
    if (x > bounds.maxX - radius) return { x: bounds.maxX - radius, z, nx: -1, nz: 0 }
    if (z < bounds.minZ + radius) return { x, z: bounds.minZ + radius, nx: 0, nz: 1 }
    if (z > bounds.maxZ - radius) return { x, z: bounds.maxZ - radius, nx: 0, nz: -1 }
    return null
  }
  const spawn = pointAtDistance(0)
  const chosenTowns = data.towns.filter((_, index) => index % 7 === 0)
  const northbound = data.name.includes('northbound')
  const from = data.from ?? (northbound ? 'Johor Bahru' : 'Bukit Kayu Hitam')
  const to = data.to ?? (northbound ? 'Bukit Kayu Hitam' : 'Johor Bahru')
  const teleportPoints = [
    { distance: 0, name: from },
    ...chosenTowns.map((town) => ({ distance: town.s, name: town.name })),
    { distance: data.length - 200, name: to },
  ].map((point, index) => ({ ...pointAtDistance(point.distance), id: `${data.name}-${index}`, name: point.name }))
  const labelAt = (x, z) => {
    const along = nearestRoad(x, z)?.along ?? 0
    const next = data.towns.find((town) => town.s >= along)
    return next?.name ?? to
  }
  return { data, points, segments, bounds, SPAWN: spawn, WORLD_BOUNDS: bounds,
    ROAD_HALF_WIDTH, TELEPORT_POINTS: teleportPoints, pointAtDistance, nearestRoad,
    isOnRoad, surfaceHeightAt, surfaceSlopeAlong, nearestRoadHeading, resolveCollision,
    labelAt }
}

export const HIGHWAY_WORLDS = Object.freeze({ north: makeWorld(north), south: makeWorld(south) })
