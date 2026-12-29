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

// A single panorama lights the paint and glass as well as the backdrop.
function panorama(night) {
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

function quad(out, a, b, width, yOffset = 0) {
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
    this.setNight(true)
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.25, 2300)
    this.lookTarget = new THREE.Vector3()
    this.anchor = { x: world.SPAWN.x, z: world.SPAWN.z }
    this.centerIndex = -Infinity
    this.roadGroup = null
    this.buildWindow(0)
    this.tyres = new TyreEffects(this.scene, car.drivetrain)
    this.traffic = createTraffic(this.scene, world)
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
      const bounds = new THREE.Box3().setFromObject(loaded.group)
      for (const tail of this.tails) tail.position.z = bounds.max.z + 0.04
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
    this.sun.intensity = night ? 0.36 : 2.5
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
        quad(shoulder, back, a, 15.5, 0.03)
        quad(asphalt, back, a, 11.2, 0.06)
      }
      quad(shoulder, a, b, 15.5, 0.03)
      quad(asphalt, a, b, 11.2, 0.06)
      for (const side of [-1, 1]) {
        const lineA = { x: a.x + nx * side * 10.3, z: a.z + nz * side * 10.3, y: a.y }
        const lineB = { x: b.x + nx * side * 10.3, z: b.z + nz * side * 10.3, y: b.y }
        quad(edge, lineA, lineB, 0.09, 0.09)
        const railA = { x: a.x + nx * side * 15.2, z: a.z + nz * side * 15.2, y: a.y }
        const railB = { x: b.x + nx * side * 15.2, z: b.z + nz * side * 15.2, y: b.y }
        quad(rails, railA, railB, 0.12, 0.82)
        const lowA = [railA.x, a.y + 0.48, railA.z]
        const lowB = [railB.x, b.y + 0.48, railB.z]
        const highA = [railA.x, a.y + 0.82, railA.z]
        const highB = [railB.x, b.y + 0.82, railB.z]
        rails.push(...lowA, ...lowB, ...highA, ...highA, ...lowB, ...highB)
        for (let d = 0; d < len; d += 5) {
          posts.push(new THREE.Matrix4().makeTranslation(railA.x + segment.dx * d / len,
            a.y + (b.y - a.y) * d / len + 0.34, railA.z + segment.dz * d / len))
        }
      }
      for (const offset of [-3.55, 3.55]) {
        for (let t = 0.025; t < 1; t += 0.125) {
          const t2 = Math.min(1, t + 0.05)
          const da = { x: a.x + (b.x - a.x) * t + nx * offset,
            z: a.z + (b.z - a.z) * t + nz * offset, y: a.y + (b.y - a.y) * t }
          const db = { x: a.x + (b.x - a.x) * t2 + nx * offset,
            z: a.z + (b.z - a.z) * t2 + nz * offset, y: a.y + (b.y - a.y) * t2 }
          quad(dash, da, db, 0.1, 0.1)
        }
      }
      for (const side of [-1, 1]) {
        const outerA = { x: a.x + nx * side * 180, z: a.z + nz * side * 180,
          y: a.y - 1.5 + 4 * Math.sin((i + side * 3) * 0.23) }
        const outerB = { x: b.x + nx * side * 180, z: b.z + nz * side * 180,
          y: b.y - 1.5 + 4 * Math.sin((i + 1 + side * 3) * 0.23) }
        const nearA = { x: a.x + nx * side * 15.2, z: a.z + nz * side * 15.2, y: a.y - 0.1 }
        const nearB = { x: b.x + nx * side * 15.2, z: b.z + nz * side * 15.2, y: b.y - 0.1 }
        grass.push(nearA.x, nearA.y, nearA.z, outerA.x, outerA.y, outerA.z,
          nearB.x, nearB.y, nearB.z, nearB.x, nearB.y, nearB.z,
          outerA.x, outerA.y, outerA.z, outerB.x, outerB.y, outerB.z)
        const farA = { x: a.x + nx * side * 650, z: a.z + nz * side * 650,
          y: a.y + 24 + 18 * Math.sin((i + side * 11) * 0.12) }
        const farB = { x: b.x + nx * side * 650, z: b.z + nz * side * 650,
          y: b.y + 24 + 18 * Math.sin((i + 1 + side * 11) * 0.12) }
        hills.push(outerA.x, outerA.y, outerA.z, farA.x, farA.y, farA.z,
          outerB.x, outerB.y, outerB.z, outerB.x, outerB.y, outerB.z,
          farA.x, farA.y, farA.z, farB.x, farB.y, farB.z)
      }
    }
    this.fixtures = addLamps(group, segments, start, end, origin, this.glow, this.night)
    this.windowStart = start
    const supports = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 0.86, 0.14),
      new THREE.MeshStandardMaterial({ color: 0x747e7f }), posts.length)
    posts.forEach((matrix, i) => supports.setMatrixAt(i, matrix))
    group.add(supports)
    group.add(mesh(hills, 0x46644b), mesh(grass, 0x56734d), mesh(shoulder, 0x505357),
      mesh(asphalt, 0x383b40), mesh(edge, 0xffbd57),
      mesh(dash, 0xe9e7d9), mesh(rails, 0xbfc8bd))

    // Instancing keeps roadside vegetation to two draw calls per streamed window.
    const treeStride = 0.125
    const treeCount = Math.max(0, Math.ceil((end - start) / treeStride) * 2)
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.55, 0.8, 8, 5),
      new THREE.MeshStandardMaterial({ color: 0x70543d, roughness: 1 }), treeCount)
    const crowns = new THREE.InstancedMesh(palmCrownGeometry(),
      new THREE.MeshStandardMaterial({ color: 0x285c3c, roughness: 1, side: THREE.DoubleSide }), treeCount)
    const dummy = new THREE.Object3D()
    let count = 0
    for (let i = start; i < end; i += treeStride) {
      const segment = segments[Math.floor(i)]
      const len = Math.sqrt(segment.lengthSq) || 1
      const nx = -segment.dz / len
      const nz = segment.dx / len
      for (const side of [-1, 1]) {
        const t = i % 1 + treeStride * 0.5
        const distance = 22 + 34 * Math.abs(Math.sin(i * 37 + side * 29))
        const scale = 0.85 + 0.5 * Math.cos(i * 53 + side)
        const tx = segment.a.x + (segment.b.x - segment.a.x) * t - origin.x + nx * distance * side
        const tz = segment.a.z + (segment.b.z - segment.a.z) * t - origin.z + nz * distance * side
        const ty = segment.a.y + (segment.b.y - segment.a.y) * t
        dummy.position.set(tx, ty + 4 * scale - 1, tz)
        dummy.scale.setScalar(scale)
        dummy.rotation.y = i * 31
        dummy.updateMatrix()
        trunks.setMatrixAt(count, dummy.matrix)
        dummy.position.y = ty + 8 * scale - 1
        dummy.updateMatrix()
        crowns.setMatrixAt(count, dummy.matrix)
        count += 1
      }
    }
    trunks.count = count
    crowns.count = count
    trunks.instanceMatrix.needsUpdate = true
    crowns.instanceMatrix.needsUpdate = true
    group.add(trunks, crowns)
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
    const deck = nearest && nearest.distance > 11.2 ? 0.03 : 0.06
    placeCar(this.contact, telemetry, localX, localZ, this.world.surfaceHeightAt, deck, step)
    this.tyres.update(telemetry, this.contact, step, this.anchor)
    this.traffic.update(telemetry.traffic ?? [], this.anchor)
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
    const cameraYaw = heading + this.orbitYaw
    const distance = 7.2 + clamp(Math.abs(speed) / 35, 0, 1) + Math.max(0, 1 / this.camera.aspect - 1) * 2
    const desiredX = localX - Math.sin(cameraYaw) * distance
    const desiredZ = localZ + Math.cos(cameraYaw) * distance
    if (dt === 0 || Math.hypot(desiredX - this.camera.position.x, desiredZ - this.camera.position.z) > 30) {
      this.camera.position.set(desiredX, groundY + 2.7, desiredZ)
      this.lookTarget.set(localX + Math.sin(cameraYaw) * 7, groundY - 0.35, localZ - Math.cos(cameraYaw) * 7)
    }
    const followRate = 9 + Math.abs(speed) * 2.5
    this.camera.position.x = damp(this.camera.position.x, desiredX, step, followRate)
    this.camera.position.z = damp(this.camera.position.z, desiredZ, step, followRate)
    this.camera.position.y = damp(this.camera.position.y, groundY + 2.7 + this.orbitPitch * 4,
      step, 10 + Math.abs(speed) * 0.5)
    this.lookTarget.x = damp(this.lookTarget.x, localX + Math.sin(cameraYaw) * 7, step, followRate)
    this.lookTarget.z = damp(this.lookTarget.z, localZ - Math.cos(cameraYaw) * 7, step, followRate)
    this.lookTarget.y = damp(this.lookTarget.y, groundY - 0.35, step, 10)
    this.camera.lookAt(this.lookTarget)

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
    this.tailGlow.dispose()
    this.glow.dispose()
    this.scene.background.dispose()
    this.renderer.dispose()
  }
}
