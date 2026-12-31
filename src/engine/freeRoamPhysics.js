import { HighwayPilot } from './highwayPilot.js'
import { Sprint } from './sprint.js'
/**
 * Free-roam extension of the vehicle simulation.
 *
 * The taxi sim drives along a generated route; this subclass keeps the same
 * engine, gearbox, clutch, range and traction logic but replaces the
 * route-relative lateral model with a world-space kinematic bicycle. The car
 * can now steer anywhere on the replacement road network, slide when grip
 * runs out and collide with the playable world's boundary.
 */

import { VehiclePhysics, clamp } from './physics.js'
import * as cityWorld from '../maps/roadWorld.js'

const G = 9.81
const WHEELBASE = 2.62
const COLLISION_RADIUS = 1.35

const approach = (current, target, dt, rate) =>
  current + (target - current) * (1 - Math.exp(-rate * dt))

const normalizeAngle = (angle) => {
  let value = angle
  while (value > Math.PI) value -= Math.PI * 2
  while (value < -Math.PI) value += Math.PI * 2
  return value
}

export class FreeRoamVehiclePhysics extends VehiclePhysics {
  constructor(options) {
    super(options)
    this.world = options.world ?? cityWorld
    // VehiclePhysics invokes reset() before the subclass constructor returns.
    // Reset again after assigning the selected world.
    this.reset()
  }

  reset() {
    super.reset()
    const { SPAWN, surfaceHeightAt } = this.world ?? cityWorld
    this.pilot = this.world?.pointAtDistance ? new HighwayPilot(this.world, 0, this.pilot?.density) : null
    this.crashes = 0
    this.damage = 0
    this.crashCooldown = 0
    this.crashKind = null
    this.x = SPAWN.x
    this.z = SPAWN.z
    this.y = surfaceHeightAt(SPAWN.x, SPAWN.z)
    this.heading = SPAWN.heading
    this.yawRate = 0
    this.slipAngle = 0
    this.impact = 0
    this.wheelspin = false
    this.filteredSteer = 0
    this.wheelSteer = 0
    this.suspensionTravel = 0
    this.chassisY = this.y
    this.verticalVelocity = 0
    this.pitchRate = 0
    this.rollRate = 0
    this.bodyPitch = 0
    this.bodyRoll = 0
  }

  repairHere() {
    const road = this.world.nearestRoad(this.x, this.z, true)
    const heading = this.pilot ? road.heading :
      this.world.nearestRoadHeading?.(road.x, road.z, this.heading) ?? road.heading
    // Keep trip, fuel, wear, ignition and driver settings intact.
    this.damage = this.crashCooldown = 0
    this.crashKind = null
    this.gear = 1
    this.preselectedGear = this.transmission.kind === 'dual-clutch' ? 2 : null
    this.cvtRatio = this.transmission.gearRatios[0]
    this.shiftTimer = this.shiftCooldown = this.upshiftHold = 0
    this.shiftTransfer = this.clutchBite = 1
    this.kickdownArmed = true
    this.sportDownshiftPending = false
    this.throttle = this.brake = this.clutch = this.steer = this.boost = 0
    this.engineTorqueNm = this.engineBraking = this.tyreSlip = 0
    this.handbrake = this.absActive = this.wheelsLocked = false
    this.tractionLimited = this.wheelspin = this.limiter = false
    this.rpm = this.ignition && !this.fuelStarved ? this.engine.idleRpm : 0
    return this.teleport(road.x, road.z, heading)
  }

  teleport(x, z, heading = this.heading) {
    this.sprint = new Sprint()
    if (this.pilot) {
      const { setKmh, headway, attackGap, extremeGap } = this.pilot
      this.pilot = new HighwayPilot(this.world, this.world.nearestRoad(x, z)?.along ?? 0, this.pilot.density)
      Object.assign(this.pilot, { setKmh, headway, attackGap, extremeGap })
    }
    const { surfaceHeightAt, isOnRoad } = this.world ?? cityWorld
    this.x = x
    this.z = z
    this.heading = heading
    this.speed = 0
    this.lateralVelocity = 0
    this.yawRate = 0
    this.slipAngle = 0
    this.impact = 0
    this.directionShock = 0
    this.mechanicalShock = 0
    this.shiftEvent = null
    this.pendingShiftEvent = null
    this.y = surfaceHeightAt(x, z)
    this.chassisY = this.y
    this.verticalVelocity = 0
    this.suspensionTravel = 0
    this.pitchRate = 0
    this.rollRate = 0
    this.bodyPitch = 0
    this.bodyRoll = 0
    this.filteredSteer = 0
    this.wheelSteer = 0
    this.offRoad = !isOnRoad(x, z)
    return this.snapshot()
  }

  update(dt, controls = {}) {
    if (!this.pilot) return super.update(dt, controls)
    const input = this.pilot.update(clamp(dt, 0.001, 0.05), this, controls)
    return super.update(dt, input)
  }

  integrateMotion(step, driveForce, stoppingAcceleration, handbrake = false) {
    const { WORLD_BOUNDS, isOnRoad, nearestRoadHeading, resolveCollision,
      surfaceHeightAt, surfaceSlopeAlong } = this.world ?? cityWorld
    const previousSpeed = this.speed
    this.crashCooldown = Math.max(0, this.crashCooldown - step)
    driveForce *= 1 - this.damage * 0.6
    const throttleLift = this.gear === 0 && this.throttle < 0.08 ? 0.7 : 0

    if (this.gear === 0) {
      const coastSpeed = Math.max(0, Math.abs(this.speed) - stoppingAcceleration * step)
      this.speed = coastSpeed === 0 ? 0 : Math.sign(this.speed) * coastSpeed
    } else if (this.gear === -1) {
      if (this.speed > 0) {
        this.speed = Math.max(0, this.speed - (stoppingAcceleration + 18) * step)
      } else {
        const acceleration = driveForce / this.car.mass + stoppingAcceleration
        this.speed = Math.max(-8.33, Math.min(0, this.speed + acceleration * step))
      }
    } else {
      if (this.speed < 0) {
        this.speed = Math.min(0, this.speed + (stoppingAcceleration + 18) * step)
      } else {
        const acceleration = driveForce / this.car.mass - stoppingAcceleration - throttleLift
        this.speed = Math.max(0, this.speed + acceleration * step)
      }
    }
    // Drag, gearing and engine power determine top speed; there is no
    // arbitrary forward speed ceiling.

    const speedAbs = Math.abs(this.speed)
    // Keyboard steering should not command near-parking-lot wheel lock on a
    // highway. A progressive rack leaves low-speed turns available but makes
    // small corrections predictable at 80-120 km/h.
    const maxSteer = 0.68 / (1 + (speedAbs / 13) ** 1.25)
    const vectoring = this.engine.electric && this.pilot?.extreme
    this.filteredSteer = approach(this.filteredSteer, this.steer, step,
      vectoring ? 32 : Math.abs(this.steer) < Math.abs(this.filteredSteer) ? 18 : 12)
    // The shared input controller reports left as positive; the bicycle model
    // below uses right as positive, so invert here.
    const steerAngle = -this.filteredSteer * maxSteer * (this.wheelsLocked ? 0.12 : 1)
    this.wheelSteer = -steerAngle
    const kinematicYaw = speedAbs > 0.15 ? (this.speed / WHEELBASE) * Math.tan(steerAngle) : 0

    const powerOversteer = this.car.drivetrain === 'RWD' && !this.tractionControl &&
      this.throttle > 0.55 && speedAbs > 8
      ? clamp((this.throttle - 0.55) * speedAbs / 22, 0, 0.35) : 0
    const lateralGrip = (this.wheelsLocked ? 0.15 : 1) * (this.effectiveGrip ?? this.car.grip) * G * (this.offRoad ? 0.7 : 1) *
      (handbrake ? 0.38 : 1) * (this.tractionControl ? 1 : 0.88) *
      (0.9 + this.suspension.spring * 0.16) * (1 - powerOversteer)
    let yawTarget
    if (speedAbs < 2.2) {
      yawTarget = clamp(kinematicYaw, -2.1, 2.1)
    } else {
      const yawLimit = (lateralGrip / speedAbs) * 1.5
      yawTarget = clamp(kinematicYaw, -yawLimit, yawLimit)
      // Handbrake yaw assist must follow the same handedness as the steering
      // input (left is positive steer, which produces a negative yaw).
      if (handbrake) yawTarget -= this.filteredSteer * Math.sign(this.speed) * 0.95 *
        clamp(speedAbs / 12, 0, 1)

      // Keyboard steer assist: when the driver is not actively steering, ease
      // the heading back toward the road direction under the car. This makes
      // arrow-key driving much less twitchy without taking control away.
      if (this.pilot?.mode !== 'auto' && !handbrake && !this.offRoad && Math.abs(this.steer) < 0.08 &&
        Math.abs(this.slipAngle) < 0.09 && Math.abs(this.yawRate) < 0.35) {
        const roadHeading = nearestRoadHeading(this.x, this.z, this.heading)
        if (roadHeading !== null) {
          const error = normalizeAngle(roadHeading - this.heading)
          // Never auto-turn across an intersection or fight an intentional
          // lane change; only trim small heading errors on a straight road.
          if (Math.abs(error) < 0.28) {
            yawTarget += clamp(error * 0.65, -0.15, 0.15) *
              clamp(speedAbs / 16, 0, 1)
          }
        }
      }

      const allowedYaw = handbrake ? yawLimit + 0.75 : yawLimit * 1.35
      yawTarget = clamp(yawTarget, -allowedYaw, allowedYaw)
    }

    this.yawRate = approach(this.yawRate, yawTarget, step,
      handbrake ? 5.5 : vectoring ? 18 : 4.5 + this.suspension.damper * 5)
    this.heading += this.yawRate * step

    const requiredLateral = this.yawRate * this.speed
    const excess = Math.max(0, Math.abs(requiredLateral) - lateralGrip)
    let slipTarget = 0
    if (excess > 0) {
      slipTarget =
        -Math.sign(requiredLateral) *
        Math.min(excess / Math.max(lateralGrip, 1), 2.2) *
        Math.min(speedAbs * 0.34, 8)
    }
    this.lateralVelocity = approach(this.lateralVelocity, slipTarget, step,
      handbrake ? 3.2 : 2.5 + this.suspension.damper * 4)
    this.slipAngle = Math.atan2(this.lateralVelocity, Math.max(speedAbs, 1.2))

    const sin = Math.sin(this.heading)
    const cos = Math.cos(this.heading)
    const forwardX = sin
    const forwardZ = -cos
    const rightX = cos
    const rightZ = sin
    const velocityX = forwardX * this.speed + rightX * this.lateralVelocity
    const velocityZ = forwardZ * this.speed + rightZ * this.lateralVelocity

    let nextX = this.x + velocityX * step
    let nextZ = this.z + velocityZ * step
    this.impact = Math.max(0, this.impact - step * 2.4)

    const hit = this.pilot?.collision(this, nextX, nextZ) ??
      resolveCollision(nextX, nextZ, COLLISION_RADIUS)
    if (hit) {
      nextX = hit.x
      nextZ = hit.z
      const normalSpeed = velocityX * hit.nx + velocityZ * hit.nz - (hit.velocity ?? 0)
      if (normalSpeed < 0) {
        const tangentX = velocityX - normalSpeed * hit.nx
        const tangentZ = velocityZ - normalSpeed * hit.nz
        this.speed = tangentX * forwardX + tangentZ * forwardZ
        this.lateralVelocity = tangentX * rightX + tangentZ * rightZ
        if (!hit.kind) {
          this.speed *= 0.72
          this.lateralVelocity *= 0.65
        } else {
          this.speed *= 1 - Math.min(0.3, -normalSpeed / 70)
        }
        if (normalSpeed < -1 && this.crashCooldown <= 0) {
          this.pilot?.cancel()
          this.sprint.running = false
          this.crashes++
          this.crashKind = hit.kind ?? 'Collision'
          this.crashCooldown = 0.9
          this.damage = Math.min(1, this.damage + Math.min(1, (normalSpeed / 27) ** 2))
        }
        this.yawRate *= -0.2
        this.impact = Math.max(this.impact, Math.min(1, Math.abs(normalSpeed) / 14))
      }
    }

    const travelled = Math.hypot(nextX - this.x, nextZ - this.z)
    this.x = clamp(nextX, WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX)
    this.z = clamp(nextZ, WORLD_BOUNDS.minZ, WORLD_BOUNDS.maxZ)
    const previousY = this.y
    this.y = surfaceHeightAt(this.x, this.z)
    this.slope = surfaceSlopeAlong(this.x, this.z, this.heading)
    // Damping acts on relative motion. A steady climb should not compress
    // the springs continuously. Sample separate front and rear road inputs.
    const { spring, damper } = this.suspension
    const omega = (7.5 + spring * 5) * Math.sqrt(1400 / this.car.mass)
    const damping = 2 * omega * (0.34 + damper * 0.58)
    const phase = this.offRoad ? 2.4 : 0.8
    const amplitude = this.offRoad ? 0.055 : 0.008
    const front = Math.sin(this.odometer * phase) * amplitude
    const rear = Math.sin((this.odometer - (this.car.wheelbase ?? 2.65)) * phase) * amplitude
    const roadRate = clamp((this.y - previousY) / step, -8, 8)
    const displacement = (front + rear) / 2 - this.suspensionTravel
    this.verticalVelocity += (omega ** 2 * displacement - damping * (this.verticalVelocity - roadRate)) * step
    const travel = this.chassisY + this.verticalVelocity * step - this.y
    this.suspensionTravel = clamp(travel, -0.08, 0.12)
    if (travel !== this.suspensionTravel) this.verticalVelocity = roadRate
    this.chassisY = this.y + this.suspensionTravel
    const acceleration = (this.speed - previousSpeed) / step
    const pitch = clamp(acceleration * 0.009 / (0.7 + spring) + (front - rear) / 2.65, -0.075, 0.075)
    const roll = clamp(this.yawRate * this.speed * 0.0024 / (0.7 + spring), -0.043, 0.043)
    this.pitchRate += (omega ** 2 * (pitch - this.bodyPitch) - damping * this.pitchRate) * step
    this.rollRate += (omega ** 2 * (roll - this.bodyRoll) - damping * this.rollRate) * step
    this.bodyPitch = clamp(this.bodyPitch + this.pitchRate * step, -0.075, 0.075)
    this.bodyRoll = clamp(this.bodyRoll + this.rollRate * step, -0.043, 0.043)
    this.distance += travelled
    this.odometer += Math.abs(this.speed) * step
    this.elapsed += step
    this.maxSpeed = Math.max(this.maxSpeed, Math.abs(this.speed))
    this.offRoad = !isOnRoad(this.x, this.z)
    this.wheelspin = this.tractionLimited && (!this.tractionControl || handbrake)
  }

  snapshot() {
    const snapshot = super.snapshot()
    return {
      ...snapshot,
      // The pilot mutates and sorts cars in place on every physics step.
      traffic: this.pilot?.cars.map(({ seed, along, offset, yaw = 0 }) =>
        ({ seed, along, offset, yaw })),
      assist: this.pilot?.mode ?? 'off',
      cruiseKmh: this.pilot?.setKmh,
      trafficDensity: this.pilot?.density,
      aggressive: this.pilot?.aggressive,
      extreme: this.pilot?.extreme,
      laneBlocked: this.pilot?.blocked,
      passStatus: this.pilot?.passStatus,
      headway: this.pilot?.currentGap,
      followDistance: this.pilot?.followDistance(this.speed),
      leadGap: this.pilot?.gap,
      pilotTarget: Math.round((this.pilot?.target ?? 0) * 3.6),
      pilotLimit: this.pilot?.reason,
      pilotMove: this.pilot?.change
        ? (this.pilot.lane > this.pilot.change.from ? 'Passing right'
          : this.pilot.change.passing ? 'Passing left' : 'Moving left')
        : this.pilot?.passing ? 'Overtaking' : null,
      damage: this.damage,
      crashes: this.crashes,
      crashKind: this.crashKind,
      x: this.x,
      y: this.y,
      z: this.z,
      heading: this.heading,
      slope: this.slope,
      signedSpeed: this.speed,
      wheelSteer: this.wheelSteer,
      slipAngle: this.slipAngle,
      impact: this.impact,
      wheelspin: this.wheelspin,
      suspensionTravel: this.suspensionTravel,
      bodyPitch: this.bodyPitch,
      bodyRoll: this.bodyRoll,
      suspension: this.suspension,
      distance: this.distance,
      distanceKm: this.odometer / 1000,
    }
  }
}
