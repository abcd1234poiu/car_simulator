import test from 'node:test'
import assert from 'node:assert/strict'
import { HIGHWAY_WORLDS } from '../src/maps/highwayWorld.js'
import { FreeRoamVehiclePhysics } from '../src/engine/freeRoamPhysics.js'
import { CARS, ENGINES, TRANSMISSIONS } from '../src/constants/config.js'

for (const [direction, world] of Object.entries(HIGHWAY_WORLDS)) {
  test(`PLUS ${direction} route is locally bundled and spatially driveable`, () => {
    assert.ok(world.data.length > 800_000)
    assert.ok(world.points.length > 10_000)
    assert.ok(world.data.towns.length > 60)
    assert.ok(world.isOnRoad(world.SPAWN.x, world.SPAWN.z))
    for (const point of world.TELEPORT_POINTS) assert.ok(world.isOnRoad(point.x, point.z), point.name)
    for (const fraction of [0, 0.25, 0.5, 0.75, 0.99]) {
      const point = world.pointAtDistance(world.data.length * fraction)
      const nearest = world.nearestRoad(point.x, point.z)
      assert.ok(nearest.distance < 0.2)
      assert.ok(Number.isFinite(point.y))
      assert.ok(world.isOnRoad(point.x, point.z))
    }
  })

  test(`PLUS ${direction} vehicle uses highway surface and teleport points`, () => {
    const vehicle = new FreeRoamVehiclePhysics({ car: CARS[0], engine: ENGINES['eco-i4'],
      transmission: TRANSMISSIONS.automatic, world })
    assert.equal(vehicle.x, world.SPAWN.x)
    assert.equal(vehicle.z, world.SPAWN.z)
    const point = world.TELEPORT_POINTS[4]
    const snapshot = vehicle.teleport(point.x, point.z, point.heading)
    assert.ok(Math.abs(snapshot.y - world.surfaceHeightAt(point.x, point.z)) < 0.01)
    assert.ok(!snapshot.offRoad)
  })
}

test('highway longitudinal physics reads the selected world grade, not city terrain', () => {
  const base = HIGHWAY_WORLDS.north
  const options = { car: CARS[0], engine: ENGINES['eco-i4'],
    transmission: TRANSMISSIONS.automatic }
  const uphill = new FreeRoamVehiclePhysics({ ...options,
    world: { ...base, surfaceSlopeAlong: () => 0.1 } })
  const downhill = new FreeRoamVehiclePhysics({ ...options,
    world: { ...base, surfaceSlopeAlong: () => -0.1 } })
  for (const car of [uphill, downhill]) { car.speed = 20; car.setIgnition(true) }
  uphill.update(0.05, { throttle: 0 })
  downhill.update(0.05, { throttle: 0 })
  assert.ok(downhill.speed > uphill.speed + 0.08)
})

test('Civic manual approaches redline without repeated acceleration jolts', () => {
  const car = CARS.find((candidate) => candidate.id === 'civic-type-r')
  const vehicle = new FreeRoamVehiclePhysics({ car, engine: ENGINES[car.defaultEngine],
    transmission: TRANSMISSIONS.manual, world: HIGHWAY_WORLDS.north })
  vehicle.setIgnition(true)
  const speeds = []
  let lastSpeed = vehicle.speed
  let lastAcceleration = 0
  let largestAccelerationStep = 0
  for (let step = 0; step < 1200; step += 1) {
    const state = vehicle.update(1 / 120, { throttle: 1 })
    const acceleration = (vehicle.speed - lastSpeed) * 120
    if (step > 480) {
      speeds.push(state.speedKmh)
      largestAccelerationStep = Math.max(largestAccelerationStep,
        Math.abs(acceleration - lastAcceleration))
    }
    lastSpeed = vehicle.speed
    lastAcceleration = acceleration
  }
  assert.equal(vehicle.gear, 1)
  assert.ok(vehicle.rpm > vehicle.engine.redline - 150)
  assert.ok(largestAccelerationStep < 0.5)
  assert.ok(Math.max(...speeds) - Math.min(...speeds) < 0.5)
})

function pilotVehicle(world = HIGHWAY_WORLDS.north) {
  return new FreeRoamVehiclePhysics({ car: CARS[0], engine: ENGINES['inline-4'],
    transmission: TRANSMISSIONS.automatic, world })
}

test('Auto Drive follows both PLUS routes and yields to steering', () => {
  for (const world of Object.values(HIGHWAY_WORLDS)) {
    const car = pilotVehicle(world)
    car.pilot.engage('auto', car)
    for (let i = 0; i < 3600; i++) car.update(1 / 60, {})
    assert.equal(car.pilot.mode, 'auto')
    assert.equal(car.crashes, 0)
    const road = world.nearestRoad(car.x, car.z)
    const offset = (car.x - road.x) * Math.cos(road.heading) + (car.z - road.z) * Math.sin(road.heading)
    assert.ok(Math.abs(offset - car.pilot.lane) < 2)
    assert.ok(car.speed > 18 && car.speed < 29)
    car.update(1 / 60, { steer: 0.3 })
    assert.equal(car.pilot.mode, 'off')
  }
})

test('ACC brakes behind slower traffic without steering and cancels on pedal input', () => {
  const car = pilotVehicle()
  car.speed = 30
  car.gear = 5
  car.pilot.engage('acc', car)
  car.pilot.cars = [{ along: 27, speed: 15, lane: { offset: 0 } }]
  const snapshot = car.update(0.02, { steer: 0.2 })
  assert.ok(snapshot.brake > 0)
  assert.ok(snapshot.steer > 0)
  assert.equal(snapshot.assist, 'acc')
  car.update(0.02, { brake: 0.2 })
  assert.equal(car.pilot.mode, 'off')
})

test('rear-end impacts reduce speed, count once and disable assists; reset repairs damage', () => {
  const car = pilotVehicle()
  car.speed = 35
  car.gear = 5
  car.pilot.engage('auto', car)
  const lead = car.pilot.cars.find(n => n.lane.offset === 0 && n.along > 0)
  lead.along = 4.6
  lead.speed = 14
  for (let i = 0; i < 10; i++) car.update(1 / 120, {})
  assert.equal(car.crashes, 1)
  assert.ok(car.damage > 0 && car.speed < 20)
  assert.equal(car.pilot.mode, 'off')
  car.reset()
  assert.equal(car.crashes, 0)
  assert.equal(car.damage, 0)
})

test('Auto Drive passes a slower left-lane car on the right and returns after clearing it', () => {
  const car = pilotVehicle()
  const p = car.world.pointAtDistance(100)
  car.teleport(p.x - Math.cos(p.heading) * 3.75, p.z - Math.sin(p.heading) * 3.75, p.heading)
  car.speed = 28
  car.gear = 5
  const lead = car.pilot.cars.find(n => n.lane.offset === -3.75)
  lead.along = 165
  car.pilot.cars = [lead]
  car.pilot.engage('auto', car)
  car.pilot.configure(20, car)
  let passed = false
  for (let i = 0; i < 1200; i++) {
    car.update(1 / 60, {})
    const road = car.world.nearestRoad(car.x, car.z)
    if (road.along > lead.along && road.distance < 2) passed = true
  }
  assert.ok(passed)
  assert.equal(car.crashes, 0)
  assert.equal(car.pilot.lane, -3.75)
  assert.equal(car.pilot.change, null)
})

test('NPCs yield left smoothly and wait when the adjacent lane is occupied', () => {
  const { pilot } = pilotVehicle()
  const lead = pilot.cars.find(n => n.lane.offset === 0)
  const blocking = pilot.cars.find(n => n.lane.offset === -3.75)
  lead.along = blocking.along = 60
  pilot.cars = [lead, blocking]
  pilot.advance(0.02, { along: 0 }, 0, 36)
  assert.equal(lead.offset, 0)
  pilot.cars = [lead]
  for (let i = 0; i < 80; i++) pilot.advance(0.02, { along: i * 0.72 }, 0, 36)
  assert.ok(lead.offset < 0 && lead.offset > -3.75)
  for (let i = 80; i < 170; i++) pilot.advance(0.02, { along: i * 0.72 }, 0, 36)
  assert.ok(Math.abs(lead.offset + 3.75) < 0.01)
})

test('a fast car approaching from behind blocks an Auto Drive lane change', () => {
  const { pilot } = pilotVehicle()
  const lead = pilot.cars.find(n => n.lane.offset === 0)
  const rear = pilot.cars.find(n => n.lane.offset === 3.75)
  lead.along = 150
  rear.along = 55
  rear.speed = 44
  pilot.cars = [rear, lead]
  pilot.planLane(0.01, { along: 100 }, 0, 25, 35)
  assert.equal(pilot.change, null)
})

test('manual Myvi Auto Drive upshifts and tracks panel changes on a clear road', () => {
  const car = new FreeRoamVehiclePhysics({ world: HIGHWAY_WORLDS.north, car: CARS[0],
    engine: ENGINES[CARS[0].defaultEngine], transmission: TRANSMISSIONS.manual })
  car.pilot.cars = []
  car.pilot.configure('auto', car)
  car.pilot.configure(20, car)
  for (let i = 0; i < 2400; i++) car.update(1 / 60, {})
  assert.ok(car.gear > 1)
  assert.ok(Math.abs(car.speed * 3.6 - 120) < 5, String(car.speed * 3.6))
  car.pilot.configure(-40, car)
  for (let i = 0; i < 900; i++) car.update(1 / 60, {})
  assert.ok(Math.abs(car.speed * 3.6 - 80) < 4, String(car.speed * 3.6))
})

test('both speed controls support a 500 km/h cruise target', () => {
  const car = pilotVehicle()
  car.pilot.configure({ setKmh: 495 }, car)
  car.pilot.configure(5, car)
  assert.equal(car.snapshot().cruiseKmh, 500)
  car.pilot.configure(5, car)
  assert.equal(car.snapshot().cruiseKmh, 500)
  car.pilot.configure(-5, car)
  assert.equal(car.snapshot().cruiseKmh, 495)
})

test('BMW Auto Drive holds 100 without repeated braking and gear hunting', () => {
  const model = CARS.find(c => c.id === 'bmw-m4-csl')
  const car = new FreeRoamVehiclePhysics({ world: HIGHWAY_WORLDS.north, car: model,
    engine: ENGINES[model.defaultEngine], transmission: TRANSMISSIONS[model.defaultTransmission] })
  car.pilot.engage('auto', car)
  let shifts = 0, brakeApplications = 0, braking = false, sum = 0
  for (let i = 0; i < 90 * 120; i++) {
    const state = car.update(1 / 120, {})
    if (i < 20 * 120) continue
    sum += state.speedKmh
    if (state.shiftEvent) shifts++
    if (!braking && state.brake > 0.04) brakeApplications++
    braking = state.brake > 0.04
  }
  assert.equal(car.pilot.mode, 'auto')
  assert.ok(Math.abs(sum / (70 * 120) - 100) < 2)
  assert.ok(shifts <= 3)
  assert.ok(brakeApplications <= 1)
})

test('hesitant NPCs hold their lane before yielding and recheck adjacent traffic', () => {
  const { pilot } = pilotVehicle()
  const slow = pilot.cars.find(n => n.lane.offset === 0 && n.yieldDelay > 2)
  const blocker = pilot.cars.find(n => n.lane.offset === -3.75)
  slow.along = 55
  pilot.cars = [slow]
  for (let i = 0; i < 100; i++) pilot.advance(0.02, { along: i * 0.66 }, 0, 33)
  assert.equal(slow.offset, 0)
  blocker.along = slow.along
  pilot.cars.push(blocker)
  for (let i = 100; i < 170; i++) pilot.advance(0.02, { along: i * 0.66 }, 0, 33)
  assert.equal(slow.offset, 0)
  pilot.cars = [slow]
  pilot.advance(0.02, { along: 112 }, 0, 33)
  assert.ok(slow.offset < 0)
})

test('following slider changes braking onset for both assists, without disabling emergency braking', () => {
  for (const mode of ['auto', 'acc']) {
    const car = pilotVehicle()
    car.speed = 25
    car.pilot.engage(mode, car)
    const leader = car.pilot.cars.find(n => n.lane.offset === 0)
    leader.along = 46
    leader.cooldown = 10
    car.pilot.cars = [leader]
    car.pilot.configure({ headway: 0.5 }, car)
    assert.equal(car.snapshot().followDistance, 16.5)
    assert.equal(car.pilot.update(0.02, car, {}).brake, 0)
    car.pilot.configure({ headway: 3 }, car)
    assert.ok(car.pilot.update(0.02, car, {}).brake > 0)
    leader.along = 13
    leader.speed = 5
    car.pilot.configure({ headway: 0.5 }, car)
    assert.ok(car.pilot.update(0.02, car, {}).brake > 0.5)
  }
})

for (const mode of ['auto', 'aggressive', 'extreme']) {
  test(`${mode} holds 200 km/h on a sweeping curve but slows for a tight bend`, () => {
    for (const angle of [0.12, 0.42]) {
      const car = pilotVehicle()
      const world = car.world
      car.pilot.world = {
        ...world,
        pointAtDistance(distance) {
          const point = world.pointAtDistance(distance)
          return { ...point, heading: world.SPAWN.heading + (distance >= 80 ? angle : 0) }
        },
      }
      car.speed = 200 / 3.6
      car.pilot.cars = []
      car.pilot.configure({ setKmh: 200 }, car)
      car.pilot.engage(mode, car)
      const command = car.pilot.update(1 / 60, car, {})
      if (angle === 0.12) {
        assert.equal(car.pilot.target, car.speed)
        assert.equal(command.brake, 0)
      } else {
        assert.equal(car.pilot.reason, 'Bend')
        assert.ok(command.brake > 0)
      }
    }
  })
}

test('close follow permits a tighter approach but still brakes for rapid closing', () => {
  const car = pilotVehicle()
  car.speed = 28
  const pilot = car.pilot
  const lead = pilot.cars.find(n => n.lane.offset === 0)
  pilot.cars = [lead]
  lead.cooldown = 10
  lead.along = 22
  lead.speed = 24
  pilot.engage('auto', car)
  pilot.configure({ headway: 0.5 }, car)
  assert.ok(pilot.update(0.02, car, {}).brake > 0)
  pilot.cancel()
  pilot.engage('auto', car)
  pilot.configure({ headway: 0.1 }, car)
  assert.ok(Math.abs(pilot.followDistance(car.speed) - 6.8) < 0.001)
  assert.equal(pilot.update(0.02, car, {}).brake, 0)
  lead.speed = 5
  assert.ok(pilot.update(0.02, car, {}).brake > 0.5)
})

test('Aggressive builds throttle progressively and settles at cruise without braking', () => {
  const car = pilotVehicle()
  const pilot = car.pilot
  pilot.cars = []
  pilot.setKmh = 100
  pilot.engage('aggressive', car)
  for (let frame = 1; frame <= 120 * 15; frame++) {
    const before = pilot.pedal
    const state = car.update(1 / 120, {})
    assert.ok(pilot.pedal - before <= 0.0071)
    if (frame === 120) assert.ok(pilot.pedal > 0.8)
    assert.equal(state.brake, 0)
    assert.ok(car.speed * 3.6 < 102)
  }
  assert.ok(Math.abs(car.speed * 3.6 - 100) < 1.5)
})

test('Aggressive uses its own following gap and restores normal Auto Drive settings', () => {
  const car = pilotVehicle()
  const pilot = car.pilot
  pilot.configure({ headway: 2 }, car)
  pilot.configure('aggressive', car)
  assert.equal(pilot.mode, 'auto')
  assert.equal(car.snapshot().aggressive, true)
  assert.equal(pilot.followDistance(30), 4.8)
  pilot.configure({ headway: 0.3 }, car)
  pilot.configure('auto', car)
  assert.equal(pilot.mode, 'auto')
  assert.equal(pilot.followDistance(30), 64)
  pilot.configure('aggressive', car)
  assert.equal(pilot.currentGap, 0.3)
  car.update(1 / 120, { brake: 1 })
  assert.equal(pilot.mode, 'off')
  assert.equal(pilot.aggressive, false)
})

test('Aggressive brakes late into ABS then settles behind a slower blocked lead car', () => {
  const car = pilotVehicle()
  const p = car.world.SPAWN
  car.teleport(p.x + 3.75 * Math.cos(p.heading), p.z + 3.75 * Math.sin(p.heading), p.heading)
  car.speed = 38
  car.gear = 5
  const pilot = car.pilot
  pilot.configure({ setKmh: 137 }, car)
  pilot.configure('aggressive', car)
  const lead = pilot.cars.find(n => n.lane.offset === 3.75)
  Object.assign(lead, { along: 95, speed: 20, home: { speed: 20 }, cooldown: 100 })
  pilot.cars = [lead]
  pilot.cooldown = 100
  let abs = false
  for (let i = 0; i < 1800; i++) {
    const state = car.update(1 / 120, {})
    if (state.leadGap > 45) assert.ok(state.brake < 0.1)
    if (state.absActive) abs = true
  }
  assert.ok(abs)
  assert.equal(car.crashes, 0)
  assert.ok(pilot.gap > 0 && pilot.gap < 8)
  assert.ok(Math.abs(car.speed - lead.speed) < 2)
})

test('lane holders stay put under prolonged pressure even with an empty passing gap', () => {
  const { pilot } = pilotVehicle()
  const npc = pilot.cars.find(n => n.holdsLane && n.lane.offset === 0)
  npc.along = 60
  pilot.cars = [npc]
  for (let i = 0; i < 600; i++) pilot.advance(1 / 60, { along: i * 27 / 60 }, 0, 27)
  assert.equal(npc.offset, 0)
  assert.equal(npc.from, undefined)
  assert.ok(npc.along > 290)
})

test('Extreme keeps a separate gap and reports a right-lane blocker', () => {
  const car = pilotVehicle()
  const p = car.world.SPAWN
  car.teleport(p.x + 3.75 * Math.cos(p.heading), p.z + 3.75 * Math.sin(p.heading), p.heading)
  const pilot = car.pilot
  const lead = pilot.cars.find(n => n.holdsLane && n.lane.offset === 3.75)
  lead.along = 40
  const adjacent = pilot.cars.find(n => n.lane.offset === 0)
  adjacent.along = 2
  pilot.cars = [adjacent, lead]
  car.speed = 34
  car.gear = 5
  pilot.configure({ setKmh: 140 }, car)
  pilot.configure('extreme', car)
  assert.equal(pilot.followDistance(30), 2.9)
  const state = car.update(1 / 120, {})
  assert.ok(state.extreme && state.laneBlocked)
  pilot.configure({ headway: 0.15 }, car)
  pilot.configure('aggressive', car)
  assert.ok(pilot.aggressive && !pilot.extreme)
  assert.equal(pilot.currentGap, 0.1)
  pilot.configure('extreme', car)
  assert.equal(pilot.currentGap, 0.15)
  car.update(1 / 120, { steer: 1 })
  assert.equal(pilot.mode, 'off')
})

test('Aggressive and Extreme pass a right-lane blocker after matching its speed', () => {
  for (const mode of ['aggressive', 'extreme']) {
    const car = pilotVehicle()
    const p = car.world.pointAtDistance(100)
    car.teleport(p.x + 3.75 * Math.cos(p.heading), p.z + 3.75 * Math.sin(p.heading), p.heading)
    car.speed = 30
    car.gear = 5
    const pilot = car.pilot
    const lead = pilot.cars.find(n => n.holdsLane && n.lane.offset === 3.75)
    lead.along = 130
    pilot.cars = [lead]
    pilot.configure({ setKmh: 140 }, car)
    pilot.configure(mode, car)
    let movedLeft = false
    for (let i = 0; i < 1500; i++) {
      const state = car.update(1 / 60, {})
      if (state.pilotMove === 'Passing left') movedLeft = true
    }
    assert.ok(movedLeft, mode)
    assert.ok(car.world.nearestRoad(car.x, car.z).along > lead.along + 5, mode)
    assert.equal(car.crashes, 0)
  }
})

test('Aggressive waits for blocked lanes and retries when the gap opens', () => {
  const car = pilotVehicle()
  const { pilot } = car
  pilot.configure('aggressive', car)
  const lead = pilot.cars.find(n => n.holdsLane && n.lane.offset === 0)
  const right = pilot.cars.find(n => n.lane.offset > 0)
  const left = pilot.cars.find(n => n.lane.offset < 0)
  lead.along = 135
  left.along = right.along = 101
  pilot.cars = [left, right, lead]
  for (let i = 0; i < 120; i++) pilot.planLane(1 / 60, { along: 100 }, 0, 24, 35)
  assert.equal(pilot.change, null)
  pilot.cars = [right, lead]
  pilot.planLane(1 / 60, { along: 100 }, 0, 24, 35)
  assert.equal(pilot.lane, -3.75)
})

test('Normal never passes left; aggressive presets immediately choose the open left lane', () => {
  for (const mode of ['auto', 'aggressive', 'extreme']) {
    const car = pilotVehicle()
    const pilot = car.pilot
    const lead = pilot.cars.find(n => n.holdsLane && n.lane.offset === 0)
    const right = pilot.cars.find(n => n.lane.offset > 0)
    lead.along = 135
    right.along = 101
    pilot.cars = [right, lead]
    pilot.configure(mode, car)
    pilot.planLane(1 / 60, { along: 100 }, 0, 24, 35)
    if (mode !== 'auto') {
      assert.equal(pilot.lane, -3.75)
      continue
    }
    for (let i = 0; i < 300; i++) pilot.planLane(1 / 60, { along: 100 }, 0, 24, 35)
    assert.equal(pilot.lane, 0)
    assert.equal(pilot.passStatus, 'Waiting for right lane')
    pilot.cars = [lead]
    pilot.planLane(1 / 60, { along: 100 }, 0, 24, 35)
    assert.equal(pilot.lane, 3.75)
  }
})

test('high set speed does not veto an open passing gap at matched speed', () => {
  const car = pilotVehicle()
  const pilot = car.pilot
  const lead = pilot.cars.find(n => n.holdsLane && n.lane.offset === 0)
  const right = pilot.cars.find(n => n.lane.offset > 0)
  lead.along = 145
  right.along = 195
  pilot.cars = [lead, right]
  pilot.configure('auto', car)
  pilot.planLane(1 / 60, { along: 100 }, 0, 24, 250 / 3.6)
  assert.equal(pilot.lane, 3.75)
  assert.equal(pilot.passing, lead)
})

test('repair returns to the local highway, stopped, without restarting the trip', () => {
  const car = pilotVehicle()
  const point = car.world.pointAtDistance(42000)
  car.teleport(point.x, point.z, point.heading + Math.PI)
  Object.assign(car, { speed: 28, damage: 0.9, crashes: 2, fuel: 12, odometer: 24000 })
  car.pilot.setKmh = 210
  car.repairHere()
  assert.ok(Math.hypot(car.x - point.x, car.z - point.z) < 1)
  assert.equal(car.speed, 0)
  assert.equal(car.damage, 0)
  assert.equal(car.crashes, 2)
  assert.equal(car.odometer, 24000)
  assert.equal(car.fuel, 12)
  assert.equal(car.pilot.setKmh, 210)
  assert.ok(Math.cos(car.heading - point.heading) > 0.99)
})

test('Extreme finds a tight flowing gap but rejects rapidly closing rear traffic', () => {
  const car = pilotVehicle()
  const pilot = car.pilot
  pilot.configure('extreme', car)
  const lead = pilot.cars.find(n => n.lane.offset === 0)
  const rear = pilot.cars.find(n => n.lane.offset > 0)
  const left = pilot.cars.find(n => n.lane.offset < 0)
  Object.assign(lead, { along: 122, speed: 20 })
  Object.assign(rear, { along: 84, speed: 35 })
  left.along = 101
  pilot.cars = [rear, left, lead]
  pilot.planLane(1 / 120, { along: 100 }, 0, 25, 45)
  assert.equal(pilot.change, null)
  rear.speed = 25
  pilot.planLane(1 / 120, { along: 100 }, 0, 25, 45)
  assert.equal(pilot.lane, 3.75)
})

test('Extreme can start a pass from crawling speed in dense traffic', () => {
  for (const world of Object.values(HIGHWAY_WORLDS)) {
    const car = pilotVehicle(world)
    const pilot = car.pilot
    pilot.configure('extreme', car)
    pilot.setKmh = 220
    for (const npc of pilot.cars) npc.along *= 0.4
    let moves = 0
    for (let i = 0; i < 120 * 60; i++) {
      const lane = pilot.lane
      car.update(1 / 120, {})
      if (lane !== pilot.lane) moves++
      if (i === 0) assert.ok(pilot.change)
    }
    assert.equal(car.crashes, 0)
    assert.ok(moves >= 3)
    assert.equal(pilot.mode, 'auto')
  }
})

test('Extreme clears a slower left-lane car without braking into an open right lane', () => {
  for (const [speed, distance] of [[40, 40], [44, 46], [50, 56], [25, 16]]) {
    const car = pilotVehicle()
    const p = car.world.pointAtDistance(100)
    car.teleport(p.x - 3.75 * Math.cos(p.heading), p.z - 3.75 * Math.sin(p.heading), p.heading)
    car.speed = speed
    car.gear = 5
    const pilot = car.pilot
    pilot.configure('extreme', car)
    pilot.setKmh = 220
    const lead = pilot.cars.find(n => n.lane.offset < 0)
    Object.assign(lead, { along: 100 + distance, holdsLane: true })
    pilot.cars = [lead]
    for (let i = 0; i < 300; i++) {
      const state = car.update(1 / 120, {})
      assert.equal(state.brake, 0, `${speed} m/s at frame ${i}: ${pilot.reason}`)
    }
    assert.equal(pilot.lane, 0)
    assert.equal(car.crashes, 0)
    assert.ok(car.world.nearestRoad(car.x, car.z).distance < 0.65)
  }
})

test('Extreme begins a clear pass early without tapping the brakes', () => {
  const car = pilotVehicle()
  const pilot = car.pilot
  const lead = pilot.cars.find(n => n.holdsLane && n.lane.offset === 0)
  lead.along = 155
  pilot.cars = [lead]
  car.speed = 45
  car.gear = 5
  pilot.configure('extreme', car)
  pilot.setKmh = 220
  car.update(1 / 60, {})
  assert.equal(pilot.passing, lead)
  for (let i = 0; i < 180; i++) assert.equal(car.update(1 / 60, {}).brake, 0)
})

for (const mode of ['auto', 'aggressive', 'extreme']) {
  test(`${mode} releases the previous following target when a pass opens`, () => {
    const car = pilotVehicle()
    const pilot = car.pilot
    const lead = pilot.cars.find(n => n.holdsLane && n.lane.offset === 0)
    lead.along = car.world.nearestRoad(car.x, car.z).along + 46
    pilot.cars = [lead]
    car.speed = 32
    car.gear = 5
    pilot.configure(mode, car)
    pilot.setKmh = 160
    pilot.reference = 28
    for (let i = 0; i < 150; i++) {
      assert.equal(car.update(1 / 60, {}).brake, 0)
      assert.equal(pilot.passing, lead)
    }
  })
}
