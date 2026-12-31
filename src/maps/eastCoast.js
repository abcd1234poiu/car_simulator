import { makeWorld } from './highwayWorld.js'

export const corridors = {
  karak: { title: 'E8 · KL–Karak', from: 'Gombak', to: 'Karak',
    via: [[101.732, 3.255], [101.85, 3.359], [102.033, 3.417]] },
  lpt: { title: 'E8 · LPT1', from: 'Karak', to: 'Kuantan',
    via: [[102.033, 3.417], [102.424, 3.49], [103.225, 3.827]] },
}

// Sample by arc length, not by the density of nodes in the OSM source.
export function routeData(route, coordinates) {
  const [lon, lat] = coordinates[0]
  const lonScale = 111195 * Math.cos(lat * Math.PI / 180)
  const step = 40
  const points = [[0, 0, 0]]
  let x = 0, z = 0, distance = 0
  for (const [lng, latitude] of coordinates) {
    const bx = (lng - lon) * lonScale, bz = (lat - latitude) * 111195
    const length = Math.hypot(bx - x, bz - z)
    if (!Number.isFinite(length) || length > 10000) throw new Error('Invalid route')
    while (points.length * step <= distance + length) {
      const t = (points.length * step - distance) / length
      points.push([x + t * (bx - x), z + t * (bz - z), 0])
    }
    x = bx
    z = bz
    distance += length
  }
  if (distance < 1000) throw new Error('Incomplete route')
  return { ...route, name: route.title, origin: { lat, lon }, lonScale, points, step,
    length: (points.length - 1) * step, towns: [], restStops: [] }
}

async function terrain(data) {
  const tiles = new Map()
  async function sample(x, z) {
    const lon = data.origin.lon + x / data.lonScale
    const lat = data.origin.lat - z / 111195
    const u = (lon + 180) / 360 * 1024
    const v = (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) * 512
    const key = Math.floor(u) + '/' + Math.floor(v)
    if (!tiles.has(key)) tiles.set(key, (async () => {
      const response = await fetch('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/10/' + key + '.png',
        { signal: AbortSignal.timeout(12000) })
      if (!response.ok) throw new Error('DEM unavailable')
      const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' })
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 256
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image, 0, 0)
      image.close()
      return ctx.getImageData(0, 0, 256, 256).data
    })())
    const pixels = await tiles.get(key)
    const i = (Math.floor(v % 1 * 256) * 256 + Math.floor(u % 1 * 256)) * 4
    return pixels[i] * 256 + pixels[i + 1] + pixels[i + 2] / 256 - 32768
  }
  const heights = await Promise.all(data.points.map(([x, z]) => sample(x, z)))
  // Sample cross sections as well as the centreline. Keep only heights,
  // allowing the decoded tiles to be collected when loading finishes.
  data.ridges = await Promise.all(data.points.map(async ([x, z], i) => {
    const a = data.points[Math.max(0, i - 1)]
    const b = data.points[Math.min(data.points.length - 1, i + 1)]
    const dx = b[0] - a[0], dz = b[1] - a[1]
    const len = Math.hypot(dx, dz) || 1
    return Promise.all([-1, 1].map(side => Promise.all([215, 270, 355, 475, 650, 900].map(d =>
      sample(x - dz / len * side * d, z + dx / len * side * d)))))
  }))
  // A DEM measures bare earth, not bridge decks. Smooth and bound road grade.
  for (let i = 0; i < heights.length; i++) {
    const window = heights.slice(Math.max(0, i - 6), i + 7)
    const mean = window.reduce((sum, y) => sum + y, 0) / window.length
    const last = data.points[i - 1]?.[2] ?? mean
    data.points[i][2] = Math.min(last + 3.2, Math.max(last - 3.2, mean))
  }
}

const cache = new Map()
export async function loadCorridor(id) {
  if (cache.has(id)) return cache.get(id)
  const route = corridors[id]
  const url = 'https://router.project-osrm.org/route/v1/driving/' + route.via.join(';')
  const res = await fetch(url + '?overview=full&geometries=geojson', { signal: AbortSignal.timeout(18000) })
  if (!res.ok) throw new Error('Routing unavailable')
  const data = routeData(route, (await res.json()).routes[0].geometry.coordinates)
  try { await terrain(data) } catch { data.flat = true }
  const world = makeWorld(data)
  cache.set(id, world)
  return world
}
