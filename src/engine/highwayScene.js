import { roadJoin } from './roadJoin.js'
import { LANE, EDGE, PAVEMENT, RAIL, OPPOSITE } from '../maps/highwayDimensions.js'
import { addBuildings, buildingsNear, ridge } from './roadside.js'
import { addExitSigns, rainField } from './highwayDetails.js'
import { panorama, surface, surfaceMap } from './outdoorMaterials.js'
import { createTraffic } from './highwayTraffic.js'
import { TyreEffects } from './tyreEffects.js'
import { rigRoadContact, placeCar } from './roadContact.js'
import { drawSceneFrame } from './sceneFrame.js'
import { addLamps, glowMap } from './highwayLights.js'
import * as THREE from 'three'
import { createCarModel } from './carModel.js'
import { disposeCarVisual, loadGlbCarModel } from './glbCar.js'

const clamp = (n, a, b) => Math.max(a, Math.min(b, n))
const damp = (a, b, dt, rate) => a + (b - a) * (1 - Math.exp(-rate * dt))

function quad(out, a, b, width, yOffset = 0) {
  if (a.join && b.join) {
    const corner = (p, w) => [p.x + p.join.x * w, p.y + yOffset, p.z + p.join.z * w]
    const left = corner(a, -width)
    const right = corner(b, width)
    out.push(...corner(a, width), ...left, ...right, ...right, ...left, ...corner(b, -width))
    return
  }
  const length = Math.hypot(b.x - a.x, b.z - a.z) || 1
  const nx = -(b.z - a.z) / length * width
  const nz = (b.x - a.x) / length * width
  out.push(a.x + nx, a.y + yOffset, a.z + nz,
    a.x - nx, a.y + yOffset, a.z - nz,
    b.x + nx, b.y + yOffset, b.z + nz,
    b.x + nx, b.y + yOffset, b.z + nz,
    a.x - nx, a.y + yOffset, a.z - nz,
    b.x - nx, b.y + yOffset, b.z - nz)
}

function mesh(vertices, color, basic = false) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geometry.computeVertexNormals()
  const material = basic ? new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })
    : new THREE.MeshStandardMaterial({ color, roughness: 1, side: THREE.DoubleSide })
  const result = new THREE.Mesh(geometry, material)
  result.receiveShadow = false
  return result
}

function palmCrownGeometry() {
  const vertices = []
  for (let leaf = 0; leaf < 8; leaf += 1) {
    const angle = leaf * Math.PI / 4
    const dx = Math.cos(angle)
    const dz = Math.sin(angle)
    const sx = -dz
    const sz = dx
    const base = [0, 0, 0]
    const mid = [dx * 2.8, 0.6, dz * 2.8]
    const tip = [dx * 7, -1.7, dz * 7]
    const left = [mid[0] + sx * 1.25, mid[1] - 0.3, mid[2] + sz * 1.25]
    const right = [mid[0] - sx * 1.25, mid[1] - 0.3, mid[2] - sz * 1.25]
    vertices.push(...base, ...left, ...mid, ...base, ...mid, ...right,
      ...left, ...tip, ...mid, ...mid, ...tip, ...right)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geometry.computeVertexNormals()
  return geometry
}

function canopyGeometry() {
  const geometry = new THREE.IcosahedronGeometry(1, 3)
  const points = geometry.attributes.position
  const colors = []
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i), y = points.getY(i), z = points.getZ(i)
    const ripple = Math.cos(x * 14 + z * 9) * Math.sin(y * 17 + z * 3)
    const radius = 1 + ripple * 0.19
    points.setXYZ(i, x * radius, y * radius, z * radius)
    const light = 0.76 + y * 0.32 + ripple * 0.24
    colors.push(light, light, light * 0.92)
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  return geometry
}

function disposeGroup(group) {
  if (!group) return
  group.traverse((object) => {
    if (object.isInstancedMesh) object.dispose()
    if (object.geometry) object.geometry.dispose()
    if (object.material) {
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) material.dispose()
    }
  })
}

/** A short streaming road window. No whole-country mesh or per-frame object allocation. */
export class HighwayScene {
  constructor(canvas, car, world) {
    this.canvas = canvas
    this.world = world
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 1.25)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.35
    this.scene = new THREE.Scene()
    this.glow = glowMap()
    this.night = true
    this.ambient = new THREE.HemisphereLight(0xe4efff, 0x59523e)
    this.sun = new THREE.DirectionalLight()
    this.sun.position.set(180, 290, -320)
    this.streetLights = Array.from({ length: 5 },
      () => new THREE.PointLight(0xffbb7d, 650, 36, 2))
    this.scene.add(this.ambient, this.sun, ...this.streetLights)
    this.pavement = surfaceMap()
    this.verge = surfaceMap(true)
    this.weather = 'clear'
    this.rain = rainField()
    this.scene.add(this.rain)
    this.setNight(true)
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.25, 2300)
    this.lookTarget = new THREE.Vector3()
    this.anchor = { x: world.SPAWN.x, z: world.SPAWN.z }
    this.centerIndex = -Infinity
    this.roadGroup = null
    this.footprints = []
    this.buildWindow(0)
    this.tyres = new TyreEffects(this.scene, car.drivetrain)
    this.traffic = createTraffic(this.scene, world, this.glow)
    const carModel = createCarModel(car, { plate: 'MTR 805' })
    carModel.headlight.intensity = 0
    this.beam = new THREE.SpotLight(0xffefd6, 450, 85, 0.48, 0.78, 1.35)
    this.beam.position.set(0, 0.95, -2)
    this.beam.target.position.set(0, -0.4, -24)
    this.lights = new THREE.Group()
    this.lights.add(this.beam, this.beam.target)
    this.tailGlow = new THREE.SpriteMaterial({
      map: this.glow, color: 0xff1910, blending: THREE.AdditiveBlending,
      transparent: true, depthWrite: false, toneMapped: false,
    })
    this.tails = [-1, 1].map(side => {
      const sprite = new THREE.Sprite(this.tailGlow)
      sprite.position.set(side * 0.63, 0.79, carModel.rearZ + 0.12)
      this.lights.add(sprite)
      return sprite
    })
    this.scene.add(this.lights)
    this.carGroup = carModel.group
    this.contact = rigRoadContact(carModel, car)
    this.brakeLightMaterial = carModel.brakeLightMaterial
    this.reverseLightMaterial = carModel.reverseLightMaterial
    this.carGroup.rotation.order = 'YXZ'
    this.scene.add(this.carGroup)
    this.disposed = false
    if (car.modelUrl) loadGlbCarModel(car).then((loaded) => {
      if (!loaded || this.disposed) { disposeCarVisual(loaded?.group); return }
      const old = this.carGroup
      // The contact shadow extends beyond the bumper; use the actual body.
      for (const tail of this.tails) {
        tail.position.z = loaded.group.userData.bodyLength / 2 + 0.04
        if (car.id === 'perodua-myvi') {
          tail.position.x = Math.sign(tail.position.x) * 0.72
          tail.position.y = 1.04
        }
      }
      this.contact = rigRoadContact(loaded, car)
      loaded.group.position.copy(old.position)
      loaded.group.rotation.copy(old.rotation)
      loaded.group.rotation.order = 'YXZ'
      this.carGroup = loaded.group
      this.brakeLightMaterial = loaded.brakeLightMaterial ?? this.brakeLightMaterial
      this.reverseLightMaterial = loaded.reverseLightMaterial
      this.scene.add(loaded.group)
      this.scene.remove(old)
      disposeCarVisual(old)
    }).catch(() => {})
    this.orbitYaw = 0
    this.orbitPitch = 0
    this.dragging = false
    this.lastPointer = { x: 0, y: 0 }
    this.pointerId = null
    canvas.style.touchAction = 'none'
    this.onDown = (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return
      this.dragging = true
      this.pointerId = event.pointerId
      this.lastPointer.x = event.clientX
      this.lastPointer.y = event.clientY
      canvas.setPointerCapture?.(event.pointerId)
    }
    this.onMove = (event) => {
      if (!this.dragging || event.pointerId !== this.pointerId) return
      this.orbitYaw = clamp(this.orbitYaw - (event.clientX - this.lastPointer.x) * 0.006, -2.7, 2.7)
      this.orbitPitch = clamp(this.orbitPitch + (event.clientY - this.lastPointer.y) * 0.004, -0.3, 0.8)
      this.lastPointer.x = event.clientX
      this.lastPointer.y = event.clientY
    }
    this.onUp = (event) => {
      if (event.pointerId !== this.pointerId) return
      this.dragging = false
      this.pointerId = null
    }
    canvas.addEventListener('pointerdown', this.onDown)
    window.addEventListener('pointermove', this.onMove)
    window.addEventListener('pointerup', this.onUp)
    window.addEventListener('pointercancel', this.onUp)
    this.resizeObserver = new ResizeObserver(() => drawSceneFrame(this, true))
    this.resizeObserver.observe(canvas.parentElement ?? canvas)
    this.camera.position.set(0, world.SPAWN.y + 3, 12)
    this.lastRenderAt = performance.now()
    this.frameTime = 16
    this.qualityClock = 0
    this.update(0, world.SPAWN)
  }

  async loadBuildings(along) {
    this.buildingRequest?.abort()
    this.buildingRequest = new AbortController()
    const { signal } = this.buildingRequest
    const footprints = await buildingsNear(this.world, along, signal)
    if (signal.aborted) return 0
    this.footprints = footprints
    this.buildWindow(this.centerIndex)
    return footprints.length
  }

  setWeather(weather) {
    this.weather = weather
    this.applyWeather()
  }

  applyWeather() {
    const wet = this.weather === 'rain'
    const cloud = this.weather !== 'clear'
    this.rain.visible = wet
    this.scene.backgroundIntensity = wet ? 0.38 : cloud ? 0.65 : 1
    this.scene.fog.far = wet ? 310 : this.night ? 480 : cloud ? 800 : 1200
    this.sun.intensity = (this.night ? 0.36 : 2.5) * (cloud ? 0.35 : 1)
    if (this.asphalt) {
      this.asphalt.material.roughness = wet ? 0.28 : 0.93
      this.asphalt.material.color.set(wet ? 0x303438 : 0x49494b)
    }
  }

  setNight(night) {
    this.night = night
    const scene = this.scene
    scene.background?.dispose()
    scene.background = panorama(night)
    scene.environment = scene.background
    scene.environmentIntensity = night ? 0.45 : 0.75
    scene.fog = new THREE.Fog(night ? 0x11192a : 0xd6dfd7, night ? 50 : 120,
      night ? 480 : 1200)
    this.ambient.intensity = night ? 0.32 : 1.55
    this.sun.color.set(night ? 0x91afff : 0xffe2b3)
    this.applyWeather()
    for (const light of this.streetLights) light.visible = night
    if (this.roadGroup) this.buildWindow(this.centerIndex)
  }

  buildWindow(index) {
    const { points, segments } = this.world
    const center = clamp(index, 0, segments.length - 1)
    const origin = points[center]
    const oldX = this.anchor.x
    const oldZ = this.anchor.z
    this.anchor = { x: origin.x, z: origin.z }
    if (this.roadGroup) {
      this.scene.remove(this.roadGroup)
      disposeGroup(this.roadGroup)
      this.camera.position.x += oldX - origin.x
      this.camera.position.z += oldZ - origin.z
      this.lookTarget.x += oldX - origin.x
      this.lookTarget.z += oldZ - origin.z
    }
    const group = new THREE.Group()
    const asphalt = [], shoulder = [], edge = [], dash = [], grass = [], hills = [], rails = []
    const radius = 22
    const posts = []
    const start = Math.max(0, center - radius)
    const end = Math.min(segments.length, center + radius + 1)
    for (let i = start; i < end; i += 1) {
      const segment = segments[i]
      const a = { x: segment.a.x - origin.x, z: segment.a.z - origin.z, y: segment.a.y }
      const b = { x: segment.b.x - origin.x, z: segment.b.z - origin.z, y: segment.b.y }
      const len = Math.sqrt(segment.lengthSq) || 1
      const nx = -(b.z - a.z) / len
      const nz = (b.x - a.x) / len
      // Continue the surface behind the starting grid for the chase camera.
      if (i === 0) {
        const back = { x: a.x - segment.dx, y: a.y, z: a.z - segment.dz }
        quad(grass, back, a, 180, -0.1)
        quad(shoulder, back, a, RAIL + 0.3, 0.03)
        quad(asphalt, back, a, PAVEMENT, 0.06)
      }
      a.join = roadJoin(segments[i - 1], segment)
      b.join = roadJoin(segment, segments[i + 1])
      const offset = (p, w) => ({ ...p, x: p.x + p.join.x * w, z: p.z + p.join.z * w })
      quad(shoulder, a, b, RAIL + 0.3, 0.03)
      quad(asphalt, a, b, PAVEMENT, 0.06)
      quad(shoulder, offset(a, OPPOSITE), offset(b, OPPOSITE), RAIL, 0.03)
      quad(asphalt, offset(a, OPPOSITE), offset(b, OPPOSITE), PAVEMENT, 0.06)
      for (const side of [-1, 1]) {
        const farEdge = OPPOSITE + side * EDGE
        quad(edge, offset(a, farEdge), offset(b, farEdge), 0.09, 0.09)
        const lineA = offset(a, side * EDGE)
        const lineB = offset(b, side * EDGE)
        quad(edge, lineA, lineB, 0.09, 0.09)
        const railA = offset(a, side * RAIL)
        const railB = offset(b, side * RAIL)
        quad(rails, railA, railB, 0.12, 0.82)
        const lowA = [railA.x, a.y + 0.48, railA.z]
        const lowB = [railB.x, b.y + 0.48, railB.z]
        const highA = [railA.x, a.y + 0.82, railA.z]
        const highB = [railB.x, b.y + 0.82, railB.z]
        rails.push(...lowA, ...lowB, ...highA, ...highA, ...lowB, ...highB)
        for (let d = 0; d < len; d += 5) {
          posts.push(new THREE.Matrix4().makeTranslation(railA.x + (railB.x - railA.x) * d / len,
            a.y + (b.y - a.y) * d / len + 0.34, railA.z + (railB.z - railA.z) * d / len))
        }
      }
      for (const lane of [-LANE / 2, LANE / 2, OPPOSITE - LANE / 2, OPPOSITE + LANE / 2]) {
        const from = offset(a, lane), to = offset(b, lane)
        for (let t = 0.025; t < 1; t += 0.125) {
          const t2 = Math.min(1, t + 0.05)
          const at = u => ({ x: from.x + (to.x - from.x) * u,
            z: from.z + (to.z - from.z) * u, y: a.y + (b.y - a.y) * u })
          quad(dash, at(t), at(t2), 0.075, 0.08)
        }
      }
      for (const side of [-1, 1]) {
        const outerA = { x: a.x + nx * side * 180, z: a.z + nz * side * 180,
          y: a.y - 1.5 + 4 * Math.sin((i + side * 3) * 0.23) }
        const outerB = { x: b.x + nx * side * 180, z: b.z + nz * side * 180,
          y: b.y - 1.5 + 4 * Math.sin((i + 1 + side * 3) * 0.23) }
        const verge = side < 0 ? -RAIL : OPPOSITE + RAIL
        const nearA = offset({ ...a, y: a.y - 0.1 }, verge)
        const nearB = offset({ ...b, y: b.y - 0.1 }, verge)
        if (side > 0) quad(grass, offset(a, OPPOSITE / 2), offset(b, OPPOSITE / 2), 0.85, 0.02)
        grass.push(nearA.x, nearA.y, nearA.z, outerA.x, outerA.y, outerA.z,
          nearB.x, nearB.y, nearB.z, nearB.x, nearB.y, nearB.z,
          outerA.x, outerA.y, outerA.z, outerB.x, outerB.y, outerB.z)
        ridge(hills, a, b, nx, nz, side, i, this.world.data.ridges)
      }
    }
    addBuildings(group, this.footprints, origin)
    addExitSigns(group, this.world, origin, start, end)
    this.fixtures = addLamps(group, segments, start, end, origin, this.glow, this.night)
    this.windowStart = start
    const supports = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 0.86, 0.14),
      new THREE.MeshStandardMaterial({ color: 0x747e7f }), posts.length)
    posts.forEach((matrix, i) => supports.setMatrixAt(i, matrix))
    group.add(supports)
    this.asphalt = surface(mesh(asphalt, 0x49494b), this.pavement, 7, origin)
    this.applyWeather()
    group.add(mesh(hills, 0x46644b), surface(mesh(grass, 0x758258), this.verge, 34, origin),
      surface(mesh(shoulder, 0x62605b), this.pavement, 9, origin),
      this.asphalt, mesh(edge, 0xffbd57),
      mesh(dash, 0xe9e7d9), mesh(rails, 0xbfc8bd))

    // Layer palm stands, broadleaf canopies and low growth in a few batches.
    const treeStride = 0.125
    const treeCount = Math.max(0, Math.ceil((end - start) / treeStride) * 2)
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.55, 0.8, 8, 5),
      new THREE.MeshStandardMaterial({ color: 0x70543d, roughness: 1 }), treeCount)
    const crowns = new THREE.InstancedMesh(palmCrownGeometry(),
      new THREE.MeshStandardMaterial({ color: 0x85a687, roughness: 1, side: THREE.DoubleSide }), treeCount)
    const dummy = new THREE.Object3D()
    const foliage = new THREE.InstancedMesh(canopyGeometry(),
      new THREE.MeshStandardMaterial({ roughness: 1, vertexColors: true, map: this.verge }), treeCount * 3)
    const signs = this.world.data.towns.map(town => town.s - 500)
    let leafCount = 0
    const leaf = new THREE.Color()
    let count = 0
    for (let i = start; i < end; i += treeStride) {
      const segment = segments[Math.floor(i)]
      const len = Math.sqrt(segment.lengthSq) || 1
      const nx = -segment.dz / len
      const nz = segment.dx / len
      for (const side of [-1, 1]) {
        const t = i % 1 + treeStride * 0.5
        const along = (Math.floor(i) + t) * this.world.data.step
        const clearSign = side < 0 && signs.some(s => s - along < 55 && s - along > -10)
        const margin = RAIL + (side > 0 ? OPPOSITE : 0)
        const distance = margin + (clearSign ? 16 : 6) + 24 * Math.abs(Math.sin(i * 37 + side * 29))
        const scale = 0.85 + 0.5 * Math.cos(i * 53 + side)
        const tx = segment.a.x + (segment.b.x - segment.a.x) * t - origin.x + nx * distance * side
        const tz = segment.a.z + (segment.b.z - segment.a.z) * t - origin.z + nz * distance * side
        const ty = segment.a.y + (segment.b.y - segment.a.y) * t
        for (let layer = 0; layer < 3; layer++) {
          if (clearSign && layer < 2) continue
          const variation = 0.5 + 0.5 * Math.sin(i * 79 + layer * 17 + side)
          const d = margin + [2.7, 11, 29][layer] + variation * (layer * 5 + 2)
          const r = [1.6, 5, 9][layer] * (0.8 + variation * 0.7)
          dummy.position.set(tx + nx * (d - distance) * side, ty + r * 0.66 - 0.6,
            tz + nz * (d - distance) * side)
          dummy.scale.set(r, r * (1 + variation * 0.6), r * 1.25)
          dummy.rotation.y = i * 13
          dummy.updateMatrix()
          foliage.setMatrixAt(leafCount, dummy.matrix)
          foliage.setColorAt(leafCount++, leaf.setHSL(0.22 + variation * 0.09,
            0.39, 0.19 + 0.09 * Math.cos(i * 11 + layer) + (layer === 0 ? 0.08 : 0)))
        }
        dummy.position.set(tx, ty + 4 * scale - 1, tz)
        dummy.scale.setScalar(scale)
        dummy.rotation.y = i * 31
        dummy.updateMatrix()
        trunks.setMatrixAt(count, dummy.matrix)
        dummy.position.y = ty + 8 * scale - 1
        dummy.updateMatrix()
        crowns.setMatrixAt(count, dummy.matrix)
        crowns.setColorAt(count, new THREE.Color().setHSL(
          0.22 + 0.055 * Math.sin(i * 17 + side), 0.42, 0.42 + 0.09 * Math.cos(i * 41 + side)))
        count += 1
      }
    }
    trunks.count = count
    crowns.count = count
    trunks.instanceMatrix.needsUpdate = true
    crowns.instanceMatrix.needsUpdate = true
    foliage.count = leafCount
    group.add(trunks, crowns, foliage)
    this.scene.add(group)
    this.roadGroup = group
    this.centerIndex = center
  }

  setStops() {}
  spawnExhaustFire() {}

  update(dt, telemetry) {
    const { x, z, heading = 0, speed = 0 } = telemetry
    const nearest = this.world.nearestRoad(x, z)
    if (nearest && Math.abs(nearest.segment.index - this.centerIndex) >= 4) {
      this.buildWindow(nearest.segment.index)
    }
    const step = clamp(dt, 0, 0.05)
    const groundY = telemetry.y ?? this.world.surfaceHeightAt(x, z)
    const localX = x - this.anchor.x
    const localZ = z - this.anchor.z
    const deck = nearest && nearest.distance > PAVEMENT ? 0.03 : 0.06
    placeCar(this.contact, telemetry, localX, localZ, this.world.surfaceHeightAt, deck, step)
    this.tyres.update(telemetry, this.contact, step, this.anchor)
    this.traffic.update(telemetry.traffic ?? [], this.anchor, nearest.along, step, this.night,
      this.weather === 'rain', telemetry.trafficDensity)
    this.contact.body.getWorldPosition(this.lights.position)
    this.contact.body.getWorldQuaternion(this.lights.quaternion)
    this.beam.visible = this.night
    const braking = telemetry.brake > 0.08
    this.tailGlow.opacity = braking ? 1 : this.night ? 0.72 : 0
    for (const tail of this.tails) tail.scale.setScalar(braking ? 1.35 : 0.84)
    if (nearest && this.night) {
      const center = Math.floor((nearest.segment.index + nearest.t - this.windowStart) * 2)
      const first = clamp(center - Math.floor(this.streetLights.length / 2), 0,
        this.fixtures.length - this.streetLights.length)
      this.streetLights.forEach((light, i) => light.position.copy(this.fixtures[first + i]))
    }
    if (this.brakeLightMaterial) this.brakeLightMaterial.emissiveIntensity = telemetry.brake > 0.08 ? 3.4 : 0.9
    if (this.reverseLightMaterial) this.reverseLightMaterial.emissiveIntensity = telemetry.gear === -1 ? 2.4 : 0.04
    if (!this.dragging && Math.abs(telemetry.signedSpeed ?? speed) > 2) {
      this.orbitYaw = damp(this.orbitYaw, 0, step, 3)
      this.orbitPitch = damp(this.orbitPitch, 0, step, 3)
    }
    const bumper = this.view === 'Bumper'
    const wide = this.view === 'Wide'
    const cameraYaw = heading + (bumper ? 0 : this.orbitYaw)
    const pace = clamp(Math.abs(speed) / 35, 0, 1)
    const distance = bumper ? -2.1 : (wide ? 10 : 6.4) + pace + Math.max(0, 1 / this.camera.aspect - 1) * 2
    const slope = nearest ? clamp((nearest.segment.b.y - nearest.segment.a.y) /
      (Math.sqrt(nearest.segment.lengthSq) || 1), -0.15, 0.15) * Math.cos(cameraYaw - nearest.heading) : 0
    const height = groundY - distance * slope + (bumper ? 0.85 : (wide ? 4.2 : 2.7) + this.orbitPitch * 4)
    const aim = groundY + slope * 7 + (bumper ? 0.69 : wide ? -0.35 : 0.25)
    this.carGroup.visible = !bumper
    const fov = (bumper ? 68 : wide ? 55 : 48) + pace * 5
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov = fov
      this.camera.updateProjectionMatrix()
    }
    const desiredX = localX - Math.sin(cameraYaw) * distance
    const desiredZ = localZ + Math.cos(cameraYaw) * distance
    // Carry the camera with the interpolated chassis before damping the
    // relative view. Variable frame lengths must not change the chase gap.
    if (this.lastCar && Math.hypot(x - this.lastCar.x, z - this.lastCar.z) < 20) {
      for (const point of [this.camera.position, this.lookTarget]) {
        point.x += x - this.lastCar.x
        point.z += z - this.lastCar.z
        point.y += groundY - this.lastCar.y
      }
    }
    this.lastCar = { x, y: groundY, z }
    if (bumper || this.lastView !== this.view || dt === 0 || Math.hypot(desiredX - this.camera.position.x, desiredZ - this.camera.position.z) > 30) {
      this.lastView = this.view
      this.camera.position.set(desiredX, height, desiredZ)
      this.lookTarget.set(localX + Math.sin(cameraYaw) * 7, aim, localZ - Math.cos(cameraYaw) * 7)
    }
    const followRate = this.dragging ? 30 : 13
    this.camera.position.x = damp(this.camera.position.x, desiredX, step, followRate)
    this.camera.position.z = damp(this.camera.position.z, desiredZ, step, followRate)
    this.camera.position.y = damp(this.camera.position.y, height,
      step, 10 + Math.abs(speed) * 0.5)
    this.lookTarget.x = damp(this.lookTarget.x, localX + Math.sin(cameraYaw) * 7, step, followRate)
    this.lookTarget.z = damp(this.lookTarget.z, localZ - Math.cos(cameraYaw) * 7, step, followRate)
    this.lookTarget.y = damp(this.lookTarget.y, aim, step, 10)
    this.camera.lookAt(this.lookTarget)
    if (this.rain.visible) this.rain.userData.advance(step, this.camera)

    // Adapt resolution rather than silently dropping simulation frames.
    const now = performance.now()
    const frameMs = now - this.lastRenderAt
    this.lastRenderAt = now
    if (frameMs < 120) this.frameTime = this.frameTime * 0.96 + frameMs * 0.04
    this.qualityClock += step
    if (this.qualityClock >= 2) {
      this.qualityClock = 0
      const maxRatio = Math.min(window.devicePixelRatio || 1, 1.4)
      const overBudget = 17.5
      const underBudget = 9
      const next = this.frameTime > overBudget ? Math.max(0.7, this.pixelRatio - 0.08)
        : this.frameTime < underBudget ? Math.min(maxRatio, this.pixelRatio + 0.04) : this.pixelRatio
      this.pixelRatio = next
    }
    drawSceneFrame(this)
  }

  dispose() {
    this.buildingRequest?.abort()
    this.disposed = true
    this.resizeObserver.disconnect()
    this.canvas.removeEventListener('pointerdown', this.onDown)
    window.removeEventListener('pointermove', this.onMove)
    window.removeEventListener('pointerup', this.onUp)
    window.removeEventListener('pointercancel', this.onUp)
    disposeGroup(this.roadGroup)
    disposeCarVisual(this.carGroup)
    this.tyres.dispose()
    disposeGroup(this.traffic.group)
    disposeGroup(this.rain)
    this.pavement.dispose()
    this.verge.dispose()
    this.tailGlow.dispose()
    this.glow.dispose()
    this.scene.background.dispose()
    this.renderer.dispose()
  }
}
