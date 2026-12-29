import * as THREE from 'three'

const clamp = THREE.MathUtils.clamp

// Keep wheel pivots and the shadow on the road plane. Only the sprung body
// should follow the suspension, otherwise cornering lifts the inside tyres.
export function rigRoadContact({ group, wheels }, car) {
  const body = new THREE.Group()
  const pivots = new Set(wheels.map(wheel => wheel.pivot))
  for (const child of [...group.children]) {
    if (!pivots.has(child) && !child.userData.contactShadow) body.add(child)
  }
  group.add(body)
  for (const wheel of wheels) {
    wheel.driven = car.drivetrain === 'AWD' || (wheel.front ? car.drivetrain === 'FWD' : car.drivetrain === 'RWD')
    wheel.restY = wheel.pivot.position.y
    wheel.radius = car.wheelRadius
    if (group.userData.glbModel) {
      const bounds = new THREE.Box3().setFromObject(wheel.pivot, true)
      const radius = wheel.restY - bounds.min.y
      if (radius > 0.18 && radius < 0.55) wheel.radius = radius
    }
  }
  return { group, wheels, body, halfBase: (car.wheelbase ?? 2.65) / 2 }
}

export function placeCar(rig, state, localX, localZ, heightAt, deck, dt) {
  const { body, group, wheels, halfBase } = rig
  const { x, z, heading = 0, signedSpeed = state.speed ?? 0 } = state
  const sin = Math.sin(heading), cos = Math.cos(heading)
  const ground = state.y ?? heightAt(x, z)
  const front = heightAt(x + sin * halfBase, z - cos * halfBase)
  const rear = heightAt(x - sin * halfBase, z + cos * halfBase)
  const right = heightAt(x + cos * 0.8, z + sin * 0.8)
  const left = heightAt(x - cos * 0.8, z - sin * 0.8)
  const pitch = clamp(Math.atan((front - rear) / (2 * halfBase)), -0.3, 0.3)
  const bank = clamp(Math.atan((right - left) / 1.6), -0.18, 0.18)
  group.position.set(localX, ground + deck, localZ)
  group.rotation.set(pitch, -heading, bank, 'YXZ')
  if (wheels.length === 4) {
    body.position.y = clamp(state.suspensionTravel ?? 0, -0.035, 0.035)
    body.rotation.set(clamp(state.bodyPitch ?? 0, -0.034, 0.034), 0,
      clamp(state.bodyRoll ?? 0, -0.04, 0.04))
  }
  const up = Math.cos(pitch) * Math.cos(bank)
  for (const wheel of wheels) {
    const { pivot, radius } = wheel
    const lateral = pivot.position.x, longitudinal = pivot.position.z
    const road = heightAt(x + cos * lateral - sin * longitudinal,
      z + sin * lateral + cos * longitudinal)
    const plane = ground + lateral * Math.cos(pitch) * Math.sin(bank) - longitudinal * Math.sin(pitch)
    pivot.position.y = radius + clamp((road - plane) / up, -0.075, 0.075)
    if (wheel.front) pivot.rotation.y = state.wheelSteer ?? 0
    if (!state.wheelsLocked && !(state.handbrake && !wheel.front)) {
      const slip = wheel.driven && state.tractionLimited ? (state.wheelspin ? 8 : 1.2) : 0
      const spinSpeed = signedSpeed + (state.gear === -1 ? -slip : slip)
      wheel.spin.rotation.x -= spinSpeed * dt / radius
    }
  }
}
