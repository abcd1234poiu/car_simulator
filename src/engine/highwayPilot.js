// PLUS simulation only. Distances here are metres along the sampled route.
import { LANE, EDGE, RAIL } from '../maps/highwayDimensions.js'
const lanes = [
  { offset: -LANE, speed: 19, gap: 135, first: 36 },
  { offset: 0, speed: 24, gap: 168, first: 95 },
  { offset: LANE, speed: 30, gap: 205, first: 61 },
]
const clamp = (n, low, high) => Math.max(low, Math.min(n, high))
const turn = angle => Math.atan2(Math.sin(angle), Math.cos(angle))
const lateral = (road, x, z) =>
  (x - road.x) * Math.cos(road.heading) + (z - road.z) * Math.sin(road.heading)

const duration = 3.2
export const TRAFFIC_LEVELS = ['Empty', 'Light', 'Normal', 'Busy', 'Heavy']
export const CARS_PER_LANE = [0, 3, 7, 11, 17]
const extremeDuration = 1.95
const blend = n => n * n * (3 - 2 * n)
const position = npc => npc.offset ?? npc.lane.offset
// Reserve both lanes while crossing. Include the closing distance over the
// manoeuvre, not just the gap at the instant the signal comes on.
const occupies = (npc, lane) => npc.lane.offset === lane || npc.from === lane
function clearGap(distance, relativeSpeed, speed) {
  const predicted = distance + relativeSpeed * duration
  return distance > 0 ? Math.min(distance, predicted) > 8 + speed * 0.65
    : Math.max(distance, predicted) < -8 - Math.max(0, speed + relativeSpeed) * 0.6
}

// Route headings are constant between 80 m samples. Measure each change
// over its own segment instead of adding unrelated turns in a speed-dependent
// lookahead. The approach envelope allows coasting before a tighter bend.
export function bendLimit(world, along, speed, performance = false) {
  const { step, length } = world.data
  const deceleration = performance ? 5 : 3.5
  const preview = Math.max(step, speed * 0.6 + speed * speed / (2 * deceleration))
  const first = Math.max(1, Math.ceil((along - step / 2) / step))
  let limitSquared = Infinity
  let previous = world.pointAtDistance((first - 1) * step).heading
  for (let at = first * step; at < length && at <= along + preview; at += step) {
    const heading = world.pointAtDistance(at).heading
    const curvature = Math.abs(turn(heading - previous)) / step
    previous = heading
    if (curvature < 0.0001) continue
    // Carry speed through sweeping curves, tapering back to the original
    // cornering budget for tight bends (radius 250 m or less).
    const sweep = clamp((0.004 - curvature) / 0.002, 0, 1)
    const lateralLimit = (3.3 + 1.9 * sweep) * (performance ? 1.45 : 1)
    const distance = Math.max(0, at - along - Math.max(step / 2, speed * 0.6))
    // The sampled route turns abruptly at each join. Limit heading change
    // per second there so steering can settle before the next lane change.
    const cornerSquared = performance && curvature > 0.0025
      ? Math.min(lateralLimit / curvature, (0.098 / curvature) ** 2)
      : lateralLimit / curvature
    limitSquared = Math.min(limitSquared, cornerSquared + 2 * deceleration * distance)
  }
  return Math.sqrt(limitSquared)
}

export class HighwayPilot {
  constructor(world, along = 0, density = 2) {
    this.world = world
    this.cancel()
    this.setKmh = 100
    this.headway = 1.5
    this.attackGap = 0.1
    this.extremeGap = 0.05
    this.lane = 0
    this.target = 0
    this.serial = 0
    this.setTraffic(density, along)
  }

  setTraffic(level, along, speed = 0) {
    this.density = clamp(Math.round(level), 0, CARS_PER_LANE.length - 1)
    const count = CARS_PER_LANE[this.density]
    this.cars = []
    this.passing = this.waitingFor = this.passStatus = this.gap = null
    this.blocked = false
    for (const lane of lanes) {
      const behind = Math.round(count * 0.3)
      for (let i = -behind; i < count - behind; i++) {
        const seed = ++this.serial
        // Stable driver personalities: some yield immediately, others wait
        // for sustained pressure. Never re-roll a delay on every frame.
        const yieldDelay = [0, 2.4, 0.5, 0, 3.2][seed % 5]
        // Some drivers never yield to a faster follower.
        // They still obey the same queue and collision rules as other traffic.
        const holdsLane = seed % 7 === 4 || seed % 7 === 0
        const spacing = this.density === 2 ? lane.gap : 1440 / count
        const first = this.density === 2 ? lane.first : 32 + lane.first * 0.18
        const position = first + i * spacing
        const closing = Math.max(0, speed - lane.speed)
        const buffer = closing * 0.45 + closing ** 2 / 16
        const distance = position + (position > 0 ? buffer : 0)
        this.cars.push({ seed, holdsLane, yieldDelay, waiting: 0, lane,
          along: along + distance, approachingWindow: distance > 1100,
          speed: lane.speed, home: lane, offset: lane.offset })
      }
    }
  }

  cancel() {
    this.extreme = false
    this.blocked = false
    this.waitingFor = null
    this.passStatus = null
    this.passing = null
    this.aggressive = false
    this.hardBrake = false
    this.change = null
    this.integral = 0
    this.lastSpeed = null
    this.acceleration = 0
    this.reference = null
    this.pedal = 0
    this.braking = false
    this.highDemand = 0
    this.shiftHold = 0
    this.cooldown = 0
    this.returnLeft = false
    this.reason = ''
    this.mode = 'off'
    this.gap = null
  }

  get currentGap() {
    if (this.extreme) return this.extremeGap
    return this.aggressive ? this.attackGap : this.headway
  }

  get closeFactor() {
    return clamp((0.5 - this.headway) / 0.4, 0, 1)
  }

  followDistance(speed) {
    return (this.extreme ? 1.4 : this.aggressive ? 1.8 : 4) + Math.max(0, speed) * this.currentGap
  }

  configure(action, car) {
    if (Number.isFinite(action?.density)) {
      this.setTraffic(action.density, this.world.nearestRoad(car.x, car.z).along, car.speed)
      return
    }
    const maximum = car?.car?.electric ? 600 : 500
    if (typeof action === 'object' && Number.isFinite(action?.setKmh)) this.setKmh = clamp(action.setKmh, 30, maximum)
    else if (Number.isFinite(action?.headway)) {
      if (this.extreme) this.extremeGap = clamp(action.headway, 0.05, 0.25)
      else if (this.aggressive) this.attackGap = clamp(action.headway, 0.1, 0.5)
      else this.headway = clamp(action.headway, 0.1, 3)
    }
    else if (typeof action === 'number') this.setKmh = clamp(this.setKmh + action, 30, maximum)
    else return this.engage(action, car)
  }

  engage(mode, car) {
    const extreme = mode === 'extreme'
    const aggressive = extreme || mode === 'aggressive'
    if (aggressive) mode = 'auto'
    if ((mode === this.mode && aggressive === this.aggressive && extreme === this.extreme) || mode === 'off') {
      this.cancel()
      return
    }
    const road = this.world.nearestRoad(car.x, car.z)
    if (mode === 'auto' && car.transmission.type !== 'manual' && car.gearboxMode !== 'D') return 'Select D for Auto Drive'
    if (!car.ignition || car.fuelStarved || car.gear <= 0 || car.speed < 0) return 'Start the engine and select a forward gear'
    if (!road || road.distance > EDGE || Math.abs(turn(road.heading - car.heading)) > 0.7) return 'Align with a PLUS lane first'
    this.cancel()
    this.lane = clamp(Math.round(lateral(road, car.x, car.z) / LANE), -1, 1) * LANE
    this.mode = mode
    this.aggressive = aggressive
    this.extreme = extreme
    if (extreme && car.car?.electric && this.setKmh === 100) this.setKmh = 600
    this.gap = null
  }

  clear(lane, along, speed, self) {
    return this.cars.every(npc => {
      if (npc === self || !occupies(npc, lane) ||
          npc.along < 0 || npc.along > this.world.data.length) return true
      const gap = npc.along - along
      const relative = npc.speed - speed
      if (self || !this.extreme) return clearGap(gap, relative, speed)
      // Tight arcade merges still need room for the whole crossing, including
      // a faster car arriving from behind while the player is moving over.
      const projected = gap + relative * extremeDuration
      if (gap > 0) return Math.min(gap, projected) > 6 + speed * 0.16
      return Math.max(gap, projected) < -6 - npc.speed * 0.2
    })
  }

  yieldLane(npc, road, offset, speed, dt) {
    if (npc.holdsLane) return
    const index = lanes.indexOf(npc.lane)
    if (index < 0 || npc.along < 0 || npc.speed < 5) return
    const gap = npc.along - road.along
    const approaching = (distance, rearSpeed) => rearSpeed - npc.speed > 1.5 &&
      distance > 8 && distance < 32 + (rearSpeed - npc.speed) * 4
    const catching = (this.mode === 'acc' || (this.mode === 'auto' && this.lane === npc.lane.offset)) &&
      speed >= npc.speed - 1 && this.setKmh / 3.6 > npc.speed + 1 &&
      gap > 10 && gap < 25 + speed * this.currentGap + 3 * Math.max(0, speed - npc.speed)
    const pressured = Math.abs(offset - npc.lane.offset) < 2.6 && (approaching(gap, speed) || catching)
    const trailing = this.cars.some(other => other !== npc && occupies(other, npc.lane.offset) &&
      approaching(npc.along - other.along, other.speed))
    // Keep left for faster vehicles. Return to the preferred lane only once
    // the passing vehicle has cleared the front bumper.
    // A driver still notices a close follower after it has matched speed.
    const stillBehind = npc.waiting > 0 && gap > 5 && gap < 50 + speed * this.currentGap &&
      Math.abs(offset - npc.lane.offset) < 2.6 && speed >= npc.speed - 2
    const yielding = pressured || trailing || stillBehind
    npc.waiting = yielding ? (npc.waiting ?? 0) + dt : 0
    if (yielding && npc.waiting < npc.yieldDelay) return
    const next = yielding ? lanes[index - 1] : npc.home && npc.home.offset > npc.lane.offset
      ? lanes[index + 1] : null
    if (!next || (!yielding && gap > -25 && gap < 110)) return
    const reserved = Math.abs(offset - next.offset) < 2.6 ||
      (this.mode === 'auto' && this.lane === next.offset)
    if (reserved && !clearGap(-gap, speed - npc.speed, npc.speed)) return
    if (!this.clear(next.offset, npc.along, npc.speed, npc)) return
    npc.waiting = 0
    npc.from = npc.lane.offset
    npc.lane = next
    npc.progress = 0
  }

  advance(dt, road, offset, speed) {
    for (const npc of this.cars) {
      // Vehicles staged further ahead after a density change must enter
      // normally, not all recycle at the same point behind the player.
      if (npc.approachingWindow) {
        if (npc.along - road.along > 1100) {
          npc.along += npc.speed * dt
          continue
        }
        npc.approachingWindow = false
      }
      if (npc.along > road.along + 1100 || npc.along < road.along - 480) {
        npc.along = road.along + (npc.along > road.along ? -440 : 1020)
        npc.lane = npc.home ?? npc.lane
        npc.offset = npc.lane.offset
        npc.speed = npc.lane.speed
        npc.from = null
        npc.yaw = 0
        npc.waiting = 0
        npc.cooldown = 0
      }
      npc.cooldown = Math.max(0, (npc.cooldown ?? 0) - dt)
      if (npc.from == null && !npc.cooldown) this.yieldLane(npc, road, offset, speed, dt)
      if (npc.from != null) {
        npc.progress = Math.min(1, npc.progress + dt / duration)
        const delta = npc.lane.offset - npc.from
        npc.offset = npc.from + delta * blend(npc.progress)
        npc.yaw = Math.atan2(delta * 6 * npc.progress * (1 - npc.progress) / duration,
          Math.max(5, npc.speed))
        if (npc.progress === 1) {
          npc.from = null
          npc.cooldown = 4
        }
      }
      let target = npc.home?.speed ?? npc.lane.speed ?? npc.speed
      for (const other of this.cars) {
        const gap = other.along - npc.along
        if (gap <= 0 || gap > 100 || (!occupies(other, npc.lane.offset) &&
          (npc.from == null || !occupies(other, npc.from)))) continue
        target = Math.min(target, other.speed + (gap - 7 - npc.speed * 1.25) * 0.5)
      }
      if (Math.abs(offset - position(npc)) < 2.5 && npc.along < road.along) {
        target = Math.min(target, speed + (road.along - npc.along - 8 - npc.speed * 1.25) * 0.5)
      }
      npc.speed += clamp(Math.max(0, target) - npc.speed, -7 * dt, 2 * dt)
      // A queued vehicle outside the route must not materialize inside
      // the player when crossing the start line.
      if (npc.along < 0 && npc.along + npc.speed * dt >= 0 &&
          (Math.abs(offset - position(npc)) < 2.6 || (this.mode === 'auto' && occupies(npc, this.lane))) &&
          road.along < 8 + Math.max(0, npc.speed - speed) ** 2 / 14) {
        npc.speed = 0
        continue
      }
      npc.along += npc.speed * dt
    }
    this.cars.sort((a, b) => a.along - b.along)
  }

  planLane(dt, road, offset, v, desired) {
    this.cooldown = Math.max(0, this.cooldown - dt)
    if (this.change) {
      this.change.time += dt
      if (this.change.time >= this.change.duration && Math.abs(this.lane - offset) < 0.65) {
        this.change = null
        this.cooldown = this.extreme ? 0.12 : 1.4
      }
      return
    }
    if (this.passing && road.along > this.passing.along + 8 + this.passing.speed * 0.6) {
      this.passing = null
    }
    if (this.cooldown || (!this.extreme && v < 3) || Math.abs(offset - this.lane) > 1 ||
        road.along + 150 > this.world.data.length) return
    const index = lanes.findIndex(l => l.offset === this.lane)
    const ahead = lane => this.cars.find(n => n.along > road.along &&
      n.along <= this.world.data.length && occupies(n, lane))
    const lead = ahead(this.lane)
    const closing = lead ? Math.max(0, v - lead.speed) : 0
    // Request a pass before following control matches the slower vehicle.
    // Keep requesting it at matched speed, including very short gap settings.
    const preview = this.extreme
      ? Math.max(100, v * 3, 18 + closing * 6 + closing ** 2 / 13)
      : Math.max(65, 24 + v * this.currentGap + closing * 5)
    const wantsPass = lead && lead.speed < desired - 0.25 &&
      lead.along - road.along < preview
    const right = lanes[index + 1], left = lanes[index - 1]
    this.waitingFor = wantsPass ? lead : null
    this.passStatus = null

    // Project the space remaining after merging at our actual speed. A high
    // cruise setting isn't the speed we'll reach during a single lane change.
    const score = lane => {
      if (!lane || !this.clear(lane.offset, road.along, v)) return -Infinity
      const other = ahead(lane.offset)
      if (!other) return Infinity
      if (other === this.passing && other.speed <= v) return -Infinity
      const space = other.along - road.along
      const projected = space + (other.speed - v) * (this.extreme ? extremeDuration : duration)
      const advantage = other.speed - lead.speed
      if (this.extreme) {
        // Avoid diving into a queue just to brake for the next vehicle.
        const closingNext = Math.max(0, v - other.speed)
        const runway = projected - closingNext ** 2 / 13
        if (runway < 8 || (advantage <= 0 && space < lead.along - road.along + 8)) return -Infinity
        return runway + advantage * 2
      }
      // Reject an immediate second queue but allow a pass in a flowing lane.
      if (advantage <= 0 && projected < 15 + v * 1.4) return -Infinity
      return projected + advantage * 3
    }
    let next
    if (wantsPass) {
      const rightScore = score(right)
      const leftScore = this.aggressive ? score(left) : -Infinity
      if (rightScore > -Infinity || leftScore > -Infinity) {
        next = leftScore > rightScore ? left : right
      } else {
        this.passStatus = this.aggressive ? 'Waiting for a passing gap'
          : right ? 'Waiting for right lane' : 'Rightmost lane · Following'
      }
    } else if (!this.passing && left && this.clear(left.offset, road.along, v)) {
      const leftLead = ahead(left.offset)
      const returningIntoTraffic = leftLead && leftLead.speed < desired - 0.25 &&
        leftLead.along - road.along < 12 + v * this.currentGap +
          Math.max(0, Math.min(desired, v + 5) - leftLead.speed) * 10
      const rear = v > 12 && this.cars.some(n => n.along >= 0 && occupies(n, this.lane) && n.speed > v + 2 &&
        n.along < road.along && road.along - n.along < 70)
      if (!returningIntoTraffic && (rear || index === 2 || this.returnLeft)) next = left
    }
    if (next) {
      this.change = { from: this.lane, time: 0, passing: Boolean(wantsPass),
        duration: this.extreme ? extremeDuration : duration }
      this.passing = wantsPass ? lead : null
      this.waitingFor = null
      this.returnLeft = next === right
      this.lane = next.offset
    }
  }

  update(dt, car, input) {
    const road = this.world.nearestRoad(car.x, car.z)
    if (!road) { this.cancel(); return input }
    const offset = lateral(road, car.x, car.z)
    this.advance(dt, road, offset, Math.max(0, car.speed))
    if (this.mode === 'off') return input
    const auto = this.mode === 'auto'
    if ((auto && car.transmission.type !== 'manual' && car.gearboxMode !== 'D') ||
      !car.ignition || car.fuelStarved || car.gear <= 0 || car.speed < 0 || road.distance > EDGE + 0.5 ||
      input.brake > 0.01 || input.handbrake || input.clutch > 0.05 || input.throttle > 0.05 ||
      (auto && Math.abs(input.steer ?? 0) > 0.03) || Math.abs(turn(road.heading - car.heading)) > 0.95) {
      this.cancel()
      return input
    }
    const v = car.speed
    let target = this.setKmh / 3.6
    if (auto) this.planLane(dt, road, offset, v, target)
    this.reason = ''
    let coastingPast = false
    const leader = this.cars.find(npc => {
      if (!(npc.along > road.along && npc.along <= this.world.data.length)) return false
      if (auto && npc.lane.offset === this.lane) return true
      if (Math.abs(position(npc) - offset) >= 2.8) return false
      if (this.change?.passing && npc === this.passing && npc.from == null) {
        if (this.extreme) {
          // The stopping-distance trigger assumes we stay in this lane.
          // Instead project bumper spacing until the bodies clear sideways.
          const direction = Math.sign(this.lane - this.change.from)
          const progress = (offset - position(npc)) * direction
          const sideways = v * Math.sin(turn(car.heading - road.heading)) * direction
          const elapsed = this.change.time
          const scheduled = Math.max(0, this.change.duration * 0.78 - elapsed)
          const measured = (2.25 - progress) / Math.max(0.01, sideways)
          // Steering builds progressively; extrapolating the very first
          // sideways velocity makes a normal turn look like a stalled one.
          const minimumProgress = 1.8 * blend(clamp((elapsed - 0.4) / 1.2, 0, 1))
          const tracking = progress + 0.1 >= minimumProgress && sideways > -0.5
          const seconds = elapsed < 1.05 && tracking ? scheduled : Math.max(scheduled, measured)
          const gap = npc.along - road.along - 4.6
          const closing = Math.max(0, v - npc.speed)
          if (progress >= 2.25) return false
          if (v >= 8 && progress >= -0.25 && seconds < 2 &&
              gap > 1.8 + closing * seconds) {
            coastingPast = gap < 6 + closing * this.change.duration
            return false
          }
          return true
        }
        // Only retire the old lead when lateral progress and time to
        // clearance leave room for the pass. Keep watching the target lane.
        const separation = Math.abs(offset - position(npc))
        const remaining = Math.max(0.35, this.change.duration * 0.66 - this.change.time)
        const clearance = npc.along - road.along - 4.6 - Math.max(0, v - npc.speed) * remaining
        if (separation > 0.45 && clearance > 5 + 2 * remaining ** 2) return false
      }
      return true
    })
    this.gap = leader ? Math.max(0, leader.along - road.along - 4.6) : null
    this.blocked = Boolean(!this.change && leader && (this.waitingFor === leader ||
      (leader.holdsLane && this.gap < 80 && leader.speed < target)))
    const closing = leader ? Math.max(0, v - leader.speed) : 0
    if (leader) {
      const spare = this.gap - this.followDistance(v)
      // Short arcade gaps allow a quicker approach, but taper back to the
      // standard controller near the desired spacing to avoid pedal hunting.
      const approach = 0.42 + this.closeFactor * 0.36 * clamp((spare - 3) / 10, 0, 1)
      const allowedClosing = this.aggressive
        ? spare * (0.75 + (this.extreme ? 1.35 : 0.85) * clamp(spare / 7, 0, 1)) : spare * approach
      // Coast rather than rebuilding headway during steering onset. Keep
      // the leader for emergency braking until lateral movement is visible.
      const leaving = this.change?.passing && leader === this.passing &&
        leader.from == null && this.change.time < 1 &&
        this.gap > Math.max(6 + closing * this.change.duration, this.followDistance(v) * 0.6)
      // High-grip EVs can accelerate much harder than the service brakes
      // can decelerate. Taper closing speed before the emergency threshold.
      const followTarget = leader.speed + (car.car?.electric && spare > 0
        ? Math.min(allowedClosing, Math.sqrt(12 * spare)) : allowedClosing)
      target = Math.min(target, Math.max(leaving ? v : 0, followTarget))
    }
    if (target < this.setKmh / 3.6) this.reason = 'Traffic'
    let steer = input.steer ?? 0
    const remaining = this.world.data.length - road.along
    const finish = Math.sqrt(5 * Math.max(0, remaining - 9))
    if (finish < target) { target = finish; this.reason = 'Route end' }
    if (auto) {
      const vectoring = this.extreme && car.car?.electric
      const look = Math.max(7, v * (vectoring ? 0.5 : 0.72))
      const point = this.world.pointAtDistance(road.along + look)
      const aim = this.change ? this.change.from + (this.lane - this.change.from) *
        blend(Math.min(1, (this.change.time + (vectoring ? 0.32 : 0.45)) / this.change.duration)) : this.lane
      const dx = point.x + Math.cos(point.heading) * aim - car.x
      const dz = point.z + Math.sin(point.heading) * aim - car.z
      const error = turn(Math.atan2(dx, -dz) - car.heading)
      const rack = 0.68 / (1 + (v / 13) ** 1.25)
      steer = clamp(-Math.atan2(5.24 * Math.sin(error), look) / rack, -1, 1)
      const bendSpeed = bendLimit(this.world, road.along, v, vectoring)
      if (bendSpeed < target) { target = bendSpeed; this.reason = 'Bend' }
    }
    if (coastingPast) target = Math.min(target, v)
    this.target = target
    // Ease back up after a bend or a lane change, but never delay a
    // reduction in the target for traffic ahead.
    const acceleratingPast = this.extreme && this.passing && !this.reason
    const sport = this.aggressive && !this.extreme
    const recovery = this.extreme && car.car?.electric ? 12 :
      acceleratingPast ? 7 : this.extreme ? 5.5 : sport ? 3.8 : 2.2
    // A previous queue may have left the filtered setpoint below our
    // speed. Drop that deficit, not the ramp for further acceleration.
    if (this.change?.passing && target >= v) {
      if (this.reference < v) this.reference = v
      if (this.extreme && this.pedal < 0) this.pedal = 0
    }
    this.reference = Math.min(target, (this.reference ?? target) + recovery * dt)
    const error = this.reference - v
    const acceleration = (v - (this.lastSpeed ?? v)) / dt
    this.lastSpeed = v
    this.acceleration += (acceleration - this.acceleration) * (1 - Math.exp(-dt * 3))
    // Arcade late braking uses relative speed and the simulated tyre limit.
    // Latch through the braking zone, then ease off before matching the NPC.
    const grip = Math.min(12, (car.effectiveGrip ?? car.baseGrip) * 9.81 * (car.absEnabled ? 0.9 : 0.65))
    const brakeAt = this.followDistance(leader?.speed ?? 0) + closing * (car.car?.electric ? 0.48 : this.extreme ? 0.2 : 0.24) +
      closing ** 2 / (2 * Math.max(2, grip))
    const wasBraking = this.hardBrake
    this.hardBrake = this.aggressive && !!leader && closing > (this.hardBrake ? 1.3 : 3) &&
      this.gap < brakeAt + (this.hardBrake ? 3 : 0)
    if (wasBraking && !this.hardBrake) {
      // Release the pedal promptly; the brake hydraulics already decay in physics.
      this.pedal = 0
      this.reference = Math.min(target, v)
    }
    const urgent = leader && (this.aggressive
      ? this.hardBrake || (v >= leader.speed && this.gap < 1.25 + closing * 0.55)
      : this.gap < 4 + closing * 2 || this.gap < 3 + closing ** 2 / 8)
    const stopping = target < 0.3
    // Hold the learned road load through small overshoots. Resetting the
    // integral on every lift made the controller repeatedly stab the pedal.
    if (stopping || urgent) this.integral = 0
    else if (car.shiftTimer <= 0) {
      const correction = Math.abs(error) < 0.08 ? 0 : clamp(error, -2, 2)
      if (error < 0 || (this.pedal < 0.95 && (error < 2 || this.acceleration < 0.4))) {
        this.integral = clamp(this.integral + correction * dt * 0.055, -0.09, 0.87)
      }
    }

    // One signed command prevents simultaneous brake and throttle requests.
    // Coast through minor speed errors. Brake sooner for closing traffic,
    // bypassing comfort limits for a short gap or the end of the route.
    const traffic = this.reason === 'Traffic'
    const overspeed = -error
    const threshold = this.braking ? 0.35 : traffic ? 0.9 : 1.65
    this.braking = stopping || urgent || overspeed > threshold
    // Blend extra pedal pressure out over the last few m/s so cruise
    // corrections keep their usual gain and don't cause repeated kickdowns.
    const push = sport ? blend(clamp((error - 1) / 5, 0, 1)) : 0
    const drive = clamp(0.09 + this.integral + error * 0.115 + push * 0.18 - this.acceleration * 0.045, 0, 1)
    const braking = stopping ? 0.7 : clamp((overspeed - 0.25) * 0.068, 0, 1)
    const demand = this.braking ? -braking : overspeed > 0.9 ? 0 : drive
    if (this.hardBrake) {
      this.pedal = -1
      this.reason = 'Late braking'
    } else if (urgent || stopping) {
      this.pedal = -Math.max(braking, urgent ? clamp(closing * 0.09, 0.3, 1) : 0)
    } else {
      const release = car.car?.electric ? (this.braking ? 6 : 3.5) : this.braking ? 2.8 : 1.25
      const attack = this.pedal < 0 ? 1 : this.extreme ? 1.55 : 0.48 + push * 0.36
      this.pedal += clamp(demand - this.pedal, -release * dt, attack * dt)
    }
    if (coastingPast) this.pedal = Math.min(0, this.pedal)
    // Feed forward the deceleration needed to stop on the final segment;
    // speed-error feedback alone lags behind the falling finish target.
    if (auto && remaining < 160 && finish <= v + 0.5 && v > 0.2) {
      const decel = v * v / (2 * Math.max(0.5, remaining - 4))
      this.pedal = Math.min(this.pedal, -clamp(decel / 12, 0, 1))
    }
    const throttle = Math.max(0, this.pedal)
    const brake = Math.max(0, -this.pedal)
    this.highDemand = throttle > 0.72 && error > 3 ? this.highDemand + dt : 0
    this.shiftHold = car.shiftTimer > 0 ? 2.4 : Math.max(0, this.shiftHold - dt)
    return { ...input, steer, throttle, pedalDemand: throttle, brake }
  }

  collision(car, x, z) {
    const road = this.world.nearestRoad(x, z)
    if (!road) return null
    const offset = lateral(road, x, z)
    const sin = Math.sin(road.heading), cos = Math.cos(road.heading)
    const sideHit = (side, depth, kind) => ({
      x: x + cos * side * depth, z: z + sin * side * depth,
      nx: cos * side, nz: sin * side, kind, velocity: 0,
    })
    const angle = car.heading - road.heading
    const halfWidth = 0.94 * Math.abs(Math.cos(angle)) + 2.2 * Math.abs(Math.sin(angle))
    const limit = RAIL - 0.12 - halfWidth
    if (Math.abs(offset) > limit && road.distance < 18) {
      return sideHit(-Math.sign(offset), Math.abs(offset) - limit, 'Guardrail')
    }
    for (const npc of this.cars) {
      if (npc.along < 0 || npc.along > this.world.data.length) continue
      const dzAlong = road.along - npc.along
      const dxAcross = offset - position(npc)
      const overlap = 4.55 - Math.abs(dzAlong)
      const side = halfWidth + 0.94 - Math.abs(dxAcross)
      if (overlap <= 0 || side <= 0) continue
      if (side < overlap) return sideHit(Math.sign(dxAcross) || 1, side, 'Sideswipe')
      const sign = Math.sign(dzAlong) || -1
      const nx = sin * sign, nz = -cos * sign
      return { x: x + nx * overlap, z: z + nz * overlap, nx, nz,
        velocity: npc.speed * sign, kind: 'Vehicle' }
    }
    return null
  }
}
