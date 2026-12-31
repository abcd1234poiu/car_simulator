import * as THREE from 'three'

// Periodic value noise keeps the seams invisible, including at the sky wrap.
function noiseField(seed) {
  const values = new Float32Array(256 * 256)
  for (let i = 0; i < values.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    values[i] = seed / 4294967296
  }
  return (u, v, n) => {
    const x = u * n, y = v * n
    const i = Math.floor(x), j = Math.floor(y)
    const a = x - i, b = y - j
    const next = (i + 1) % n
    const row = j * 256, below = ((j + 1) % n) * 256
    return (1 - b) * ((1 - a) * values[row + i] + a * values[row + next]) +
      b * ((1 - a) * values[below + i] + a * values[below + next])
  }
}

export function surfaceMap(vegetation = false) {
  const size = 512
  const data = new Uint8Array(size * size * 4)
  const noise = noiseField(vegetation ? 74 : 92)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size
    const patches = noise(u, v, 5) * 0.6 + noise(u, v, 23) * 0.4
    const grit = noise(u, v, 256)
    const fine = noise(v, u, 251)
    const shade = vegetation ? 80 + 112 * patches + 60 * grit : 89 + 42 * patches + 76 * grit + 48 * fine
    const i = (y * size + x) * 4
    data[i] = shade
    data[i + 1] = vegetation ? Math.min(255, shade * (0.88 + patches * 0.28)) : shade
    data[i + 2] = vegetation ? shade * 0.85 : shade
    data[i + 3] = 255
  }
  const map = new THREE.DataTexture(data, size, size)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.magFilter = THREE.LinearFilter
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}

// Anchor UVs to the world, not to the moving highway render window.
export function surface(mesh, map, metres, origin = { x: 0, z: 0 }) {
  const positions = mesh.geometry.attributes.position
  const uv = new Float32Array(positions.count * 2)
  for (let i = 0; i < positions.count; i++) {
    uv[i * 2] = (positions.getX(i) + origin.x % metres) / metres
    uv[i * 2 + 1] = (positions.getZ(i) + origin.z % metres) / metres
  }
  mesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  mesh.material.map = map
  return mesh
}

function cloudLayer(ctx, night) {
  const noise = noiseField(371)
  const sky = ctx.getImageData(0, 0, 1024, 256)
  const pixels = sky.data
  for (let y = 0; y < 256; y++) for (let x = 0; x < 1024; x++) {
    const u = x / 1024, v = y / 256
    const density = noise(u, v, 9) * 0.5 + noise(u, v, 22) * 0.26 +
      noise(u, v, 53) * 0.15 + noise(u, v, 131) * 0.09
    const cover = THREE.MathUtils.smoothstep(density, 0.45, 0.73) * Math.sin(v * Math.PI)
    const i = (y * 1024 + x) * 4
    const light = night ? 47 : 216 + 39 * noise(u, v, 22)
    for (let c = 0; c < 3; c++) pixels[i + c] += cover * (light + c * 6 - pixels[i + c])
  }
  ctx.putImageData(sky, 0, 0)
}

// A single panorama lights the paint and glass as well as the backdrop.
export function panorama(night) {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 512
  const ctx = canvas.getContext('2d')
  const sky = ctx.createLinearGradient(0, 0, 0, 512)
  for (const [stop, color] of night ? [
    [0, '#030617'], [0.39, '#101a34'], [0.5, '#394566'], [0.51, '#090f1a'], [1, '#050712'],
  ] : [[0, '#235989'], [0.37, '#68aeda'], [0.47, '#c3dce1'],
    [0.5, '#ffe6bf'], [0.51, '#576949'], [0.6, '#363a40'], [1, '#17191e']]) {
    sky.addColorStop(stop, color)
  }
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, 1024, 512)
  cloudLayer(ctx, night)
  const glow = ctx.createRadialGradient(320, 226, 4, 320, 226, 145)
  glow.addColorStop(0, '#fffde5')
  glow.addColorStop(0.08, '#ffedbeaa')
  glow.addColorStop(1, '#ffd89e00')
  ctx.fillStyle = glow
  if (!night) ctx.fillRect(0, 0, 1024, 256)
  const map = new THREE.CanvasTexture(canvas)
  map.mapping = THREE.EquirectangularReflectionMapping
  map.colorSpace = THREE.SRGBColorSpace
  return map
}
