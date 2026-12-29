import * as THREE from 'three'

function createSmokeTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const context = canvas.getContext('2d')
  const gradient = context.createRadialGradient(32, 32, 2, 32, 32, 31)
  gradient.addColorStop(0, 'rgba(225,230,235,0.62)')
  gradient.addColorStop(0.5, 'rgba(190,200,210,0.3)')
  gradient.addColorStop(1, 'rgba(170,180,190,0)')
  context.fillStyle = gradient
  context.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(canvas)
}

const CAPACITY = 1200

// Strength is visual, not extra tyre forces. ABS leaves intermittent scuffs;
// traction control still permits a little slip during a hard launch.
export function rubberIntensity(state, front, drive) {
  const speed = Math.abs(state.speed ?? 0)
  if (state.wheelsLocked && speed > 1) return 1
  if (!front && speed > 2 && (state.handbrake || Math.abs(state.slipAngle) > 0.12)) return 0.95
  if (state.absActive && speed > 2) return front ? 0.48 : 0.28
  const driven = drive === 'AWD' || (front ? drive === 'FWD' : drive === 'RWD')
  if (!driven || !state.ignition || !state.gear || state.clutch > 0.5) return 0
  if (state.wheelspin) return 1
  if (state.tractionLimited && state.throttle > 0.6) return 0.62
  return 0
}

export class TyreEffects {
  constructor(scene, drive) {
    this.drive = drive
    this.root = new THREE.Group()
    scene.add(this.root)
    this.texture = createSmokeTexture()
    this.clouds = Array.from({ length: 40 }, () => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.texture, transparent: true, depthWrite: false,
      }))
      sprite.visible = false
      this.root.add(sprite)
      return sprite
    })
    this.tracks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.235, 0.004, 1),
      new THREE.MeshBasicMaterial({ color: 0x050608, transparent: true, opacity: 0.84,
        depthWrite: false }), CAPACITY)
    this.tracks.count = 0
    this.tracks.frustumCulled = false
    this.tracks.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.root.add(this.tracks)
    this.cursor = this.cloud = this.clock = 0
    this.stamp = new THREE.Object3D()
    this.point = new THREE.Vector3()
    this.delta = new THREE.Vector3()
    this.origin = new THREE.Vector3()
  }

  update(state, rig, dt, anchor) {
    if (!state || !dt) return
    const ax = anchor?.x ?? 0, az = anchor?.z ?? 0
    // A stable local frame keeps marks in place as highway chunks rebase.
    if (Math.hypot(state.x - this.origin.x, state.z - this.origin.z) > 3000) {
      this.origin.set(state.x, 0, state.z)
      this.tracks.count = this.cursor = 0
      for (const sprite of this.clouds) sprite.visible = false
      for (const wheel of rig.wheels) wheel.lastMark = null
    }
    this.root.position.set(this.origin.x - ax, 0, this.origin.z - az)
    this.clock += dt
    const puff = this.clock >= 0.075
    if (puff) this.clock = 0
    for (const sprite of this.clouds) {
      if (!sprite.visible) continue
      sprite.position.y += dt * 0.7
      sprite.scale.addScalar(dt * 1.85)
      sprite.material.opacity *= Math.exp(-dt * 2.6)
      if (sprite.material.opacity < 0.035) sprite.visible = false
    }
    for (const wheel of rig.wheels) {
      const strength = rubberIntensity(state, wheel.front, this.drive)
      if (!strength) {
        wheel.lastMark = null
        continue
      }
      const point = this.point.set(0, -wheel.radius + 0.014, 0)
      wheel.pivot.localToWorld(point).sub(this.root.position)
      if (puff && (!state.absActive || wheel.front)) {
        const sprite = this.clouds[this.cloud++ % this.clouds.length]
        sprite.position.copy(point)
        sprite.position.y += 0.14
        sprite.scale.setScalar(0.65)
        sprite.material.opacity = strength * (state.absActive ? 0.45 : 0.98)
        sprite.visible = true
      }
      if (!wheel.lastMark) {
        wheel.lastMark = point.clone()
        continue
      }
      const d = this.delta.subVectors(point, wheel.lastMark)
      const length = d.length()
      if (length < 0.16) continue
      if (length < 6) {
        const stamp = this.stamp
        stamp.position.lerpVectors(wheel.lastMark, point, 0.5)
        stamp.rotation.set(-Math.asin(d.y / length), Math.atan2(d.x, d.z), 0, 'YXZ')
        stamp.scale.set(strength, 1, state.absActive ? length * 0.6 : length + 0.015)
        stamp.updateMatrix()
        this.tracks.setMatrixAt(this.cursor++ % CAPACITY, stamp.matrix)
        this.tracks.count = Math.min(this.cursor, CAPACITY)
        this.tracks.instanceMatrix.needsUpdate = true
      }
      wheel.lastMark.copy(point)
    }
  }

  dispose() {
    this.root.removeFromParent()
    this.texture.dispose()
    for (const sprite of this.clouds) sprite.material.dispose()
    this.tracks.dispose()
    this.tracks.geometry.dispose()
    this.tracks.material.dispose()
  }
}
