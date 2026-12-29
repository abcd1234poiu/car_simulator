import test from 'node:test'
import assert from 'node:assert/strict'
import { ASPIRATIONS, CARS, ENGINES, TRANSMISSIONS, TYRES } from '../src/constants/config.js'
import { VehiclePhysics } from '../src/engine/physics.js'
import { estimatedFuelConsumption, performanceSummary } from '../src/engine/specs.js'
import { InputController } from '../src/engine/input.js'
import { pedalLevelAt } from '../src/engine/pedals.js'

const create = (engine = 'inline-4', transmission = 'manual', car = CARS[0]) =>
  new VehiclePhysics({ car, engine: ENGINES[engine], transmission: TRANSMISSIONS[transmission] })

test('every offered engine and gearbox produces a finite performance estimate', () => {
  for (const car of CARS) {
    for (const engineId of car.engines) {
      for (const gearboxId of car.transmissions) {
        const result = performanceSummary(car, ENGINES[engineId], TRANSMISSIONS[gearboxId])
        assert.ok(result.zeroTo100 > 0, `${car.id}/${engineId}/${gearboxId}`)
        assert.ok(result.topSpeedKmh > 30, `${car.id}/${engineId}/${gearboxId}`)
      }
    }
  }
})

test('manual transmission needs the clutch and clutch disconnects drive', () => {
  const car = create()
  assert.equal(car.shiftUp().ok, false)
  for (let i = 0; i < 20; i += 1) car.update(0.05, { clutch: 1 })
  assert.equal(car.shiftUp().ok, true)
  assert.equal(car.gear, 2)
  car.reset()
  for (let i = 0; i < 40; i += 1) car.update(0.05, { throttle: 1, clutch: 1 })
  assert.equal(car.speed, 0)
})

test('automatic gearbox offers D and M with manual shifts only in M', () => {
  const car = create('inline-4', 'automatic')
  assert.equal(car.snapshot().gearboxMode, 'D')
  assert.equal(car.shiftUp().ok, false)
  assert.equal(car.setGearboxMode('M'), true)
  assert.equal(car.shiftUp().ok, true)
  assert.equal(car.snapshot().gear, 2)
  assert.equal(car.setGearboxMode('D'), true)
})

test('CVT varies its ratio in D and allows virtual manual gears', () => {
  const car = create('eco-i4', 'cvt', CARS[3])
  const firstRatio = car.cvtRatio
  for (let i = 0; i < 250; i += 1) car.update(0.05, { throttle: 1 })
  assert.ok(car.cvtRatio < firstRatio)
  assert.equal(car.setGearboxMode('M'), true)
  const gear = car.gear
  const result = gear < car.gearCount ? car.shiftUp() : car.shiftDown()
  assert.equal(result.ok, true)
  assert.notEqual(car.gear, gear)
})

test('full pedal keeps RPM demand when changing from Sport to Eco', () => {
  for (const transmission of ['automatic', 'dsg', 'cvt']) {
    const car = create('eco-i4', transmission, CARS[3])
    car.setDriveMode('sport')
    for (let i = 0; i < 170; i += 1) car.update(0.05, { throttle: 1 })
    const before = car.rpm
    const beforeGear = car.gear
    car.setDriveMode('eco')
    for (let i = 0; i < 10; i += 1) car.update(0.05, { throttle: 1 })
    assert.ok(car.rpm > before * 0.85,
      `${transmission}: RPM fell from ${before.toFixed(0)} to ${car.rpm.toFixed(0)}`)
    if (transmission !== 'cvt') assert.ok(car.gear >= beforeGear)
  }
})

test('Sport to Eco does not trigger an early upshift with a held full pedal', () => {
  const car = create('inline-4', 'automatic')
  car.gear = 3
  car.speed = 6200 / car.rpmForSpeed(1, 3)
  car.rpm = 6200
  car.throttle = 1
  car.setDriveMode('sport')
  car.setDriveMode('eco')
  car.update(0.05, { throttle: 1 })
  assert.equal(car.gear, 3)
  assert.ok(car.rpm > 6100)
})

test('full-throttle sport shifting does not stick on the rev limiter', () => {
  const gtr = CARS.find((car) => car.id === 'nissan-gt-r')
  const car = create('v6', 'dsg', gtr)
  car.setDriveMode('sport')
  car.selectRange('D')

  for (let i = 0; i < 240; i += 1) car.update(0.05, { throttle: 1 })
  assert.ok(car.gear >= 3,
    `Nissan GT-R DSG should leave second gear by 12 s, stayed in ${car.gear}`)
  assert.ok(car.rpm <= ENGINES.v6.maxRpm + 1, `rpm ${car.rpm} exceeded max RPM`)

  for (const model of CARS) {
    for (const engineId of model.engines) {
      for (const gearboxId of ['automatic', 'dsg', 'pdk', 'cvt']) {
        const vehicle = create(engineId, gearboxId, model)
        vehicle.setDriveMode('sport')
        vehicle.selectRange('D')
        let limiterRun = 0
        let worstLimiterRun = 0
        for (let i = 0; i < 600; i += 1) {
          vehicle.update(0.05, { throttle: 1 })
          if (vehicle.gear < vehicle.gearCount && vehicle.limiter) {
            limiterRun += 0.05
            worstLimiterRun = Math.max(worstLimiterRun, limiterRun)
          } else {
            limiterRun = 0
          }
        }
        assert.ok(worstLimiterRun < 1.5,
          `${model.id}/${engineId}/${gearboxId} spent ${worstLimiterRun}s on the limiter`)
      }
    }
  }
})

test('Nissan GT-R V6 supercharger DSG reaches seventh and passes 320 km/h', () => {
  const gtr = CARS.find((car) => car.id === 'nissan-gt-r')
  for (const mode of ['eco', 'normal', 'sport']) {
    const vehicle = new VehiclePhysics({
      car: gtr,
      engine: ENGINES.v6,
      transmission: TRANSMISSIONS.dsg,
      aspiration: ASPIRATIONS.supercharger,
    })
    vehicle.setDriveMode(mode)
    for (let i = 0; i < 2000; i += 1) vehicle.update(0.05, { throttle: 1 })
    assert.equal(vehicle.gear, 7, `${mode} stayed in gear ${vehicle.gear}`)
    assert.ok(vehicle.snapshot().speedKmh > 320, `${mode} did not exceed 320 km/h`)
  }
})

test('drive modes and traction control appear in telemetry', () => {
  const car = create()
  assert.equal(car.setDriveMode('sport'), true)
  car.setTractionControl(false)
  const state = car.snapshot()
  assert.equal(state.driveMode, 'sport')
  assert.equal(state.tractionControl, false)
  assert.equal(car.setDriveMode('invalid'), false)
})

test('on-screen pedal positions produce proportional input instead of a binary press', () => {
  assert.equal(pedalLevelAt(100, 100, 100), 1)
  assert.equal(pedalLevelAt(150, 100, 100), 0.5)
  assert.equal(pedalLevelAt(200, 100, 100), 0.05)
  const input = new InputController()
  input.setTouch('throttle', 0.35)
  input.setTouch('brake', 0.6)
  for (let i = 0; i < 30; i += 1) input.update(0.05)
  assert.ok(Math.abs(input.throttle - 0.35) < 0.01)
  assert.ok(Math.abs(input.brake - 0.6) < 0.01)
  input.setTouch('throttle', 0)
  for (let i = 0; i < 30; i += 1) input.update(0.05)
  assert.ok(input.throttle < 0.01)
})

test('PDK skips directly to a safe kickdown gear on full throttle', () => {
  const car = create('twin-turbo-v6', 'pdk')
  car.speed = 28
  car.gear = 7
  car.rpm = car.rpmForSpeed(car.speed)
  car.update(0.05, { throttle: 1 })
  assert.ok(car.gear <= 4, `Expected multi-gear kickdown, got ${car.gear}`)
  assert.equal(car.snapshot().shiftEvent, 'down')
  assert.ok(car.rpmForSpeed(car.speed) < car.engine.redline)
  const kickedGear = car.gear
  for (let i = 0; i < 10; i += 1) car.update(0.05, { throttle: 1 })
  assert.equal(car.gear, kickedGear, 'Kickdown should not be followed by an immediate upshift')
})

test('Sport mode requests a direct downshift while PDK is in D, but not M', () => {
  const car = create('twin-turbo-v6', 'pdk')
  car.speed = 28
  car.gear = 7
  car.rpm = car.rpmForSpeed(car.speed)
  car.setDriveMode('sport')
  car.update(0.05, { throttle: 0 })
  assert.ok(car.gear <= 4)

  car.reset()
  car.speed = 28
  car.gear = 7
  car.setGearboxMode('M')
  car.setDriveMode('sport')
  car.update(0.05, { throttle: 1 })
  assert.equal(car.gear, 7)
})

test('D mode upshifts at lower RPM under a held light pedal and keeps shifting as speed builds', () => {
  for (const gearbox of ['automatic', 'dsg', 'pdk']) {
    const light = create('inline-4', gearbox)
    const full = create('inline-4', gearbox)
    let lightFirstShift = null
    let fullFirstShift = null
    let lightDownshifts = 0
    for (let i = 0; i < 1600; i += 1) {
      const lightState = light.update(0.05, { throttle: 0.25 })
      const fullState = full.update(0.05, { throttle: 1 })
      if (lightState.shiftEvent === 'up' && lightFirstShift === null) lightFirstShift = lightState.rpm
      if (fullState.shiftEvent === 'up' && fullFirstShift === null) fullFirstShift = fullState.rpm
      if (lightState.shiftEvent === 'down') lightDownshifts += 1
    }
    assert.ok(lightFirstShift < fullFirstShift - 1500, gearbox)
    assert.ok(light.gear >= 5, `${gearbox} stayed in ${light.gear} under a held pedal`)
    assert.equal(lightDownshifts, 0, `${gearbox} hunted between gears`)
  }
})

test('torque-converter, DSG, and PDK have distinct shift durations and torque transfer', () => {
  const boxes = ['automatic', 'dsg', 'pdk'].map((id) => {
    const car = create('inline-4', id)
    car.setGearboxMode('M')
    car.speed = 15
    car.rpm = car.rpmForSpeed(car.speed)
    assert.equal(car.shiftUp().ok, true)
    return car
  })
  const [automatic, dsg, pdk] = boxes
  assert.ok(automatic.shiftTimer > dsg.shiftTimer)
  assert.ok(dsg.shiftTimer > pdk.shiftTimer)
  assert.ok(automatic.shiftTransfer < dsg.shiftTransfer)
  assert.ok(dsg.shiftTransfer < pdk.shiftTransfer)
  for (const car of boxes) {
    const firstFrame = car.update(0.05, { throttle: 0.7 })
    assert.equal(firstFrame.shiftEvent, 'up')
    assert.equal(firstFrame.shiftActive, true)
    for (let i = 0; i < 15; i += 1) car.update(0.05, { throttle: 0.7 })
    assert.equal(car.snapshot().shiftActive, false)
  }
})

test('DSG performs a safe multi-gear kickdown without immediately upshifting', () => {
  const car = create('inline-4', 'dsg')
  car.speed = 28
  car.gear = 7
  car.rpm = car.rpmForSpeed(car.speed)
  car.update(0.05, { throttle: 0.9 })
  assert.ok(car.gear <= 4)
  assert.ok(car.rpmForSpeed(car.speed) < car.engine.redline * 0.83)
  const gear = car.gear
  for (let i = 0; i < 12; i += 1) car.update(0.05, { throttle: 0.9 })
  assert.equal(car.gear, gear)
})

test('dual-clutch boxes shift faster when the next gear was preselected', () => {
  for (const id of ['dsg', 'pdk']) {
    const prepared = create('inline-4', id)
    const unprepared = create('inline-4', id)
    for (const car of [prepared, unprepared]) {
      car.setGearboxMode('M')
      car.gear = 3
      car.speed = 22
    }
    prepared.preselectedGear = 4
    unprepared.preselectedGear = 2
    assert.equal(prepared.shiftUp().ok, true)
    assert.equal(unprepared.shiftUp().ok, true)
    assert.ok(prepared.shiftTimer < unprepared.shiftTimer, id)
  }
})

test('CVT varies ratio continuously in D without discrete shift events', () => {
  const car = create('eco-i4', 'cvt', CARS[3])
  const ratios = []
  let shifts = 0
  for (let i = 0; i < 600; i += 1) {
    const state = car.update(0.05, { throttle: 0.7 })
    if (state.shiftEvent) shifts += 1
    if (state.speedKmh > 30 && state.speedKmh < 100) ratios.push(car.cvtRatio)
  }
  assert.equal(shifts, 0)
  assert.ok(new Set(ratios.map((ratio) => ratio.toFixed(2))).size > 15)
})

test('D mode downshifts under braking without selecting first gear too early', () => {
  const car = create('inline-4', 'dsg')
  car.speed = 25
  car.gear = 5
  car.rpm = car.rpmForSpeed(car.speed)
  let firstGearSpeed = null
  for (let i = 0; i < 180; i += 1) {
    const state = car.update(0.05, { brake: 0.5 })
    if (state.gear === 1 && firstGearSpeed === null) firstGearSpeed = state.speedKmh
  }
  assert.ok(firstGearSpeed !== null)
  assert.ok(firstGearSpeed < 20)
})

test('automated M mode holds the requested gear at speed but protects a stop', () => {
  const car = create('inline-4', 'pdk')
  car.setGearboxMode('M')
  car.gear = 2
  car.speed = 15
  car.rpm = car.rpmForSpeed(car.speed)
  for (let i = 0; i < 300; i += 1) car.update(0.05, { throttle: 1 })
  assert.equal(car.gear, 2)
  car.speed = 0
  car.gear = 7
  car.shiftCooldown = 0
  for (let i = 0; i < 80; i += 1) car.update(0.05, { brake: 1 })
  assert.equal(car.gear, 1)
})

test('converter and CVT creep gently, while a manual car remains stopped', () => {
  for (const id of ['automatic', 'dsg', 'pdk', 'cvt']) {
    const car = create('inline-4', id)
    for (let i = 0; i < 300; i += 1) car.update(0.05)
    assert.ok(car.speed > 0, id)
    assert.ok(car.speed * 3.6 < 9, id)
  }
  const manual = create()
  for (let i = 0; i < 300; i += 1) manual.update(0.05)
  assert.equal(manual.speed, 0)
})

test('automatic ranges provide reverse, neutral free-revving, and direction changes', () => {
  for (const id of ['automatic', 'cvt', 'dsg', 'pdk']) {
    const car = create('eco-i4', id)
    assert.equal(car.selectRange('R').ok, true, `${id}: reverse can be selected without the brake`)
    for (let i = 0; i < 60; i += 1) car.update(0.05, { throttle: 0.6 })
    assert.ok(car.speed < -1, `${id}: should actually reverse`)
    assert.ok(car.distance < 0, `${id}: road position should move backward`)
    assert.ok(car.snapshot().speedKmh > 0 && car.snapshot().gearRatio < 0)
    assert.equal(car.selectRange('D').ok, true, `${id}: can change direction while rolling`)
    assert.ok(car.snapshot().mechanicalShock > 0, `${id}: direction change should shock the transmission`)
    assert.equal(car.selectRange('N').ok, true, `${id}: neutral while rolling`)
    const neutralSpeed = car.speed
    for (let i = 0; i < 10; i += 1) car.update(0.05, { throttle: 1 })
    assert.ok(car.speed > neutralSpeed, `${id}: neutral should coast toward a stop, not accelerate backward`)
    assert.equal(car.snapshot().gearRatio, 0)
    assert.ok(car.rpm > car.engine.idleRpm * 2, `${id}: neutral should free-rev`)
    for (let i = 0; i < 100; i += 1) car.update(0.05, { brake: 1 })
    assert.equal(car.speed, 0)
    assert.equal(car.selectRange('D').ok, true)
    assert.ok(car.gear > 0)
    assert.ok(car.snapshot().distanceKm > 0, `${id}: odometer includes reverse travel`)
  }
})

test('manual gearbox shifts through reverse, neutral and first with the clutch', () => {
  const car = create('eco-i4', 'manual')
  assert.equal(car.selectRange('N').ok, false)
  for (let i = 0; i < 20; i += 1) car.update(0.05, { clutch: 1 })
  assert.equal(car.shiftDown().ok, true)
  assert.equal(car.gear, 0)
  assert.equal(car.shiftDown().ok, true)
  assert.equal(car.gear, -1)
  assert.equal(car.shiftUp().ok, true)
  assert.equal(car.gear, 0)
  assert.equal(car.shiftUp().ok, true)
  assert.equal(car.gear, 1)
})

test('manual reverse drives backward only after the clutch is released', () => {
  const car = create('eco-i4', 'manual')
  for (let i = 0; i < 20; i += 1) car.update(0.05, { clutch: 1 })
  assert.equal(car.selectRange('R').ok, true)
  for (let i = 0; i < 30; i += 1) car.update(0.05, { clutch: 1, throttle: 0.7 })
  assert.equal(car.speed, 0)
  for (let i = 0; i < 80; i += 1) car.update(0.05, { throttle: 0.7 })
  assert.ok(car.speed < 0)
  assert.ok(car.snapshot().speedKmh > 0)
  assert.ok(car.distance < 0)
})

test('range keyboard shortcuts invoke reverse, neutral and drive selectors', () => {
  const input = new InputController()
  const selected = []
  input.onRange = (range) => selected.push(range)
  for (const code of ['KeyV', 'KeyN', 'KeyF']) {
    input.handleKeyDown({ code, repeat: false, preventDefault() {} })
  }
  assert.deepEqual(selected, ['R', 'N', 'D'])
})

test('engine braking retards the car and ties rpm to road speed off throttle', () => {
  const geared = create('inline-4', 'automatic')
  for (let i = 0; i < 220; i += 1) geared.update(0.05, { throttle: 1 })
  const speedBefore = geared.speed
  const rpmBefore = geared.rpm
  for (let i = 0; i < 40; i += 1) geared.update(0.05, {})
  assert.ok(geared.speed < speedBefore - 0.8, 'geared car should slow noticeably')
  assert.ok(geared.rpm < rpmBefore, 'rpm should follow the falling road speed')
  assert.ok(geared.engineBraking > 0.1, 'engine braking force should be reported')

  const neutral = create('inline-4', 'automatic')
  for (let i = 0; i < 220; i += 1) neutral.update(0.05, { throttle: 1 })
  neutral.selectRange('N')
  for (let i = 0; i < 40; i += 1) neutral.update(0.05, {})
  assert.ok(neutral.speed > geared.speed, 'neutral should coast farther than in gear')
  assert.equal(neutral.engineBraking, 0)
})

test('ignition switches drive torque and engine idle on and off', () => {
  const car = create('inline-4', 'automatic')
  car.setIgnition(false)
  assert.equal(car.snapshot().ignition, false)
  for (let i = 0; i < 120; i += 1) car.update(0.05, { throttle: 1 })
  assert.equal(car.speed, 0, 'engine off should not drive the car')
  assert.ok(car.rpm < 50, 'engine off should show no rpm')

  car.setIgnition(true)
  assert.equal(car.snapshot().ignition, true)
  for (let i = 0; i < 120; i += 1) car.update(0.05, { throttle: 1 })
  assert.ok(car.speed > 5, 'engine on should drive the car')
  assert.ok(car.rpm > car.engine.idleRpm)
})


test('shifting between D and R at speed produces a violent shock instead of a hard block', () => {
  const car = create('inline-4', 'automatic')
  for (let i = 0; i < 160; i += 1) car.update(0.05, { throttle: 1 })
  const speedBefore = car.speed
  assert.ok(speedBefore > 8)
  const result = car.selectRange('R')
  assert.equal(result.ok, true)
  assert.ok(car.snapshot().mechanicalShock > 0.2)
  for (let i = 0; i < 40; i += 1) car.update(0.05, {})
  assert.ok(car.speed < speedBefore - 3, 'the car should be braked hard by the direction shock')
  assert.ok(car.speed <= 0.001 || car.gear === -1, 'reverse remains engaged after the shock')
})

test('handbrake is exposed in telemetry and slows the car harder', () => {
  const car = create('inline-4', 'automatic')
  for (let i = 0; i < 160; i += 1) car.update(0.05, { throttle: 1 })
  const before = car.speed
  const snapshot = car.update(0.05, { handbrake: true })
  assert.equal(snapshot.handbrake, true)
  assert.ok(snapshot.speed < before)
})

test('touch steering is analog and Space is the computer handbrake', () => {
  const input = new InputController()
  input.setTouch('steer', -0.65)
  let controls = input.update(0.2)
  assert.ok(controls.steer < -0.2)
  input.setTouch('steer', 0)
  input.setTouch('handbrake', true)
  controls = input.update(0.2)
  assert.equal(controls.handbrake, true)

  input.handleKeyDown({ code: 'Space', repeat: false, preventDefault() {} })
  controls = input.update(0.05)
  assert.equal(controls.handbrake, true)
})

test('manual clutch has a progressive bite point', () => {
  const make = () => {
    const car = create('eco-i4', 'manual')
    for (let i = 0; i < 20; i += 1) car.update(0.05, { clutch: 1 })
    assert.equal(car.selectRange('D').ok, true)
    return car
  }
  const slipping = make()
  for (let i = 0; i < 80; i += 1) slipping.update(0.05, { throttle: 1, clutch: 0.55 })
  const engaged = make()
  for (let i = 0; i < 80; i += 1) engaged.update(0.05, { throttle: 1, clutch: 0 })
  assert.ok(slipping.speed > 0, 'partial clutch should still transfer some torque')
  assert.ok(slipping.speed < engaged.speed, 'slipping clutch should accelerate less')
  assert.ok(slipping.snapshot().clutchBite > 0 && slipping.snapshot().clutchBite < 1)
})


test('tyre compounds change grip and wear with sliding', () => {
  const street = new VehiclePhysics({
    car: CARS[0], engine: ENGINES['inline-4'],
    transmission: TRANSMISSIONS.automatic, tyre: 'street',
  })
  const slick = new VehiclePhysics({
    car: CARS[0], engine: ENGINES['inline-4'],
    transmission: TRANSMISSIONS.automatic, tyre: 'slick',
  })
  assert.ok(slick.snapshot().tyreGrip > street.snapshot().tyreGrip)
  assert.equal(street.snapshot().tyreCompound, TYRES.street.id)
  assert.equal(slick.snapshot().tyreCompound, TYRES.slick.id)

  for (let i = 0; i < 160; i += 1) slick.update(0.05, { throttle: 1 })
  for (let i = 0; i < 160; i += 1) slick.update(0.05, { throttle: 1, handbrake: true })
  assert.ok(slick.snapshot().tyreWear > 0)
  assert.ok(slick.snapshot().tyreGrip < slick.baseGrip)
})


test('fuel tank starts full, drains when driving and can be refuelled', () => {
  const car = create('inline-4', 'automatic')
  const start = car.snapshot()
  assert.ok(start.fuelCapacity > 0)
  assert.equal(start.fuel, start.fuelCapacity)
  car.selectRange('D')
  for (let i = 0; i < 240; i += 1) car.update(0.05, { throttle: 0.6 })
  const driven = car.snapshot()
  assert.ok(driven.fuel < start.fuel)
  assert.ok(driven.fuelConsumption > 0)
  assert.ok(driven.fuelRangeKm >= 0)
  car.refuel()
  const refuelled = car.snapshot()
  assert.equal(refuelled.fuel, start.fuelCapacity)
  assert.equal(refuelled.fuelStarved, false)
})

test('an empty tank cuts drive until the car is refuelled', () => {
  const car = create('inline-4', 'automatic')
  car.selectRange('D')
  car.fuel = 0
  car.fuelStarved = true
  for (let i = 0; i < 100; i += 1) car.update(0.05, { throttle: 1 })
  assert.equal(car.snapshot().speed, 0)
  assert.equal(car.snapshot().fuelStarved, true)
  car.refuel()
  for (let i = 0; i < 120; i += 1) car.update(0.05, { throttle: 1 })
  assert.ok(car.snapshot().speed > 0)
})


test('engine efficiency changes fuel consumption', () => {
  const run = (engineId) => {
    const vehicle = create(engineId, 'automatic')
    vehicle.selectRange('D')
    for (let i = 0; i < 300; i += 1) vehicle.update(0.05, { throttle: 0.5 })
    return vehicle.snapshot()
  }
  const eco = run('eco-i4')
  const turbo = run('inline-4')
  const v8 = run('v8')
  assert.ok(eco.fuelUsed < turbo.fuelUsed)
  assert.ok(v8.fuelUsed > turbo.fuelUsed)
  assert.ok(estimatedFuelConsumption(ENGINES['eco-i4']) <
    estimatedFuelConsumption(ENGINES.v8))
})

test('lifting and tapping the accelerator does not ratchet D through the gears', () => {
  for (const gearbox of ['automatic', 'dsg', 'pdk']) {
    const car = create('inline-4', gearbox)
    const input = new InputController()
    const tick = () => car.update(1 / 60, input.update(1 / 60))
    input.keys.add('KeyW')
    for (let i = 0; i < 1800 && car.gear < 3; i++) tick()
    assert.equal(car.gear, 3, gearbox)
    input.keys.delete('KeyW')
    for (let i = 0; i < 60; i++) tick()
    assert.equal(car.gear, 3, gearbox)
    for (let tap = 0; tap < 5; tap++) {
      if (tap % 2) input.keys.add('KeyW')
      else input.setTouch('throttle', 0.35)
      for (let i = 0; i < 8; i++) tick()
      input.keys.delete('KeyW')
      input.setTouch('throttle', 0)
      for (let i = 0; i < 14; i++) tick()
      assert.equal(car.gear, 3, gearbox)
    }
    input.setTouch('throttle', 0.35)
    for (let i = 0; i < 60; i++) tick()
    assert.ok(car.gear > 3, gearbox)
  }
})

test('fifth gear coasts at 76 km/h despite residual accelerator input', () => {
  for (const id of ['automatic', 'pdk', 'dsg']) {
    const car = create('inline-4', id)
    car.speed = 76 / 3.6
    car.gear = 5
    car.rpm = car.rpmForSpeed(car.speed)
    const startingRpm = car.rpm
    car.throttle = 0.9
    const input = new InputController()
    input.throttle = 1
    for (let i = 0; i < 240; i++) {
      car.update(1 / 120, input.update(1 / 120))
      assert.equal(car.gear, 5, id)
    }
    assert.ok(car.rpm < startingRpm)
    assert.ok(car.engineBraking > 0)
    assert.equal(car.fuelRate, 0)
    car.update(0.05, { throttle: 0.2 })
    assert.ok(car.fuelRate > 0)
  }
})

test('coasting waits for low rpm, but sustained braking requests earlier downshifts', () => {
  for (const brake of [0, 0.9]) {
    const car = create('inline-4', 'dsg')
    car.gear = 5
    car.speed = 2000 / car.rpmForSpeed(1)
    car.rpm = 2000
    for (let i = 0; i < 120; i++) car.update(1 / 120, { brake })
    if (brake) assert.ok(car.gear < 5)
    else {
      assert.equal(car.gear, 5)
      car.speed = (car.engine.idleRpm + 200) / car.rpmForSpeed(1)
      car.update(0.02, {})
      assert.equal(car.gear, 4)
      assert.ok(car.fuelRate > 0)
    }
  }
})

test('two-step ignition powers instruments, cranks without torque, then settles to idle', () => {
  for (const id of ['inline-4', 'v8']) {
    const car = create(id, 'automatic')
    car.setIgnition(false)
    assert.equal(car.pressIgnition(), 'powered')
    for (let i = 0; i < 120; i++) car.update(1 / 120, { throttle: 1 })
    assert.equal(car.rpm, 0)
    assert.equal(car.speed, 0)
    assert.equal(car.pressIgnition(), 'cranking')
    for (let i = 0; i < 72; i++) car.update(1 / 120, { throttle: 1 })
    assert.equal(car.speed, 0)
    assert.equal(car.fuelRate, 0)
    assert.ok(car.rpm > 180 && car.rpm < 250)
    for (let i = 0; i < 36; i++) car.update(1 / 120, {})
    assert.equal(car.snapshot().ignitionStage, 'running')
    assert.ok(car.rpm > car.engine.idleRpm + 250 && car.rpm < 1600)
    for (let i = 0; i < 240; i++) car.update(1 / 120, {})
    assert.ok(Math.abs(car.rpm - car.engine.idleRpm) < 10)
    assert.equal(car.pressIgnition(), 'off')
    assert.equal(car.rpm, 0)
  }
})

test('cancelling the starter prevents a delayed engine start', () => {
  const car = create()
  car.setIgnition(false)
  car.pressIgnition()
  car.pressIgnition()
  car.update(0.05, {})
  assert.equal(car.pressIgnition(), 'off')
  for (let i = 0; i < 30; i++) car.update(0.05, {})
  assert.equal(car.ignition, false)
  assert.equal(car.rpm, 0)
})

test('hold to start: early release leaves power on and retries require a fresh hold', () => {
  const car = create('inline-4', 'automatic')
  car.setIgnition(false)
  const input = new InputController()
  input.onIgnition = () => car.pressIgnition()
  input.onIgnitionRelease = () => car.releaseIgnition()
  const key = { code: 'KeyI' }
  const advance = (frames) => {
    for (let i = 0; i < frames; i++) car.update(1 / 120, {})
  }
  input.handleKeyDown(key)
  input.handleKeyDown({ ...key, repeat: true })
  advance(120)
  input.handleKeyUp(key)
  assert.equal(car.ignitionStage, 'powered')
  input.handleKeyDown(key)
  advance(60)
  input.handleKeyUp(key)
  advance(120)
  assert.equal(car.ignitionStage, 'powered')
  assert.equal(car.rpm, 0)
  input.handleKeyDown(key)
  advance(35)
  assert.equal(car.ignitionStage, 'cranking')
  input.handleBlur()
  assert.equal(car.ignitionStage, 'powered')
  input.handleKeyDown(key)
  advance(90)
  input.handleKeyUp(key)
  assert.equal(car.ignitionStage, 'running')
})

test('ABS limits pressure on hard braking while disabled brakes slide', () => {
  const cars = [true, false].map(enabled => {
    const car = create('inline-4', 'automatic')
    car.setAbs(enabled)
    car.speed = 30
    car.gear = 5
    for (let i = 0; i < 50; i++) car.update(0.01, { brake: 1 })
    assert.equal(car.absActive, enabled)
    assert.equal(car.wheelsLocked, !enabled)
    for (let i = 0; i < 30; i++) car.update(0.01, { brake: 0.1 })
    assert.equal(car.absActive, false)
    assert.equal(car.wheelsLocked, false)
    return car
  })
  assert.ok(cars[0].speed < cars[1].speed)
})

test('sprint records both milestones only when armed and preserves them across launches', () => {
  const car = create('v8', 'automatic', CARS[2])
  car.sprint.arm()
  for (let i = 0; i < 2400; i++) car.update(1 / 120, { throttle: 1 })
  const { sprint } = car.snapshot()
  assert.ok(sprint.to100 > 0 && sprint.to100 < sprint.to400)
  assert.ok(sprint.trapKmh > 100)
  assert.equal(sprint.running, false)
  for (let i = 0; i < 1800; i++) car.update(1 / 120, { brake: 1 })
  assert.equal(car.sprint.armed, false)
  assert.equal(car.sprint.to400, sprint.to400)
  for (let i = 0; i < 60; i++) car.update(1 / 120, { throttle: 1 })
  assert.equal(car.sprint.running, false)
  assert.equal(car.sprint.to400, sprint.to400)
  car.sprint.reset()
  assert.equal(car.sprint.to100, null)
  assert.equal(car.sprint.to400, null)
})

test('sprint ignores unarmed driving and reset cancels timing without stopping the car', () => {
  const car = create('inline-4', 'automatic')
  const tick = throttle => car.update(0.05, { throttle })
  tick(1)
  assert.equal(car.sprint.seconds, 0)
  car.sprint.arm()
  tick(1)
  assert.equal(car.sprint.seconds, 0)
  for (let i = 0; i < 50; i++) car.update(0.05, { brake: 1 })
  assert.equal(car.sprint.seconds, 0)
  for (let i = 0; i < 20; i++) tick(1)
  assert.ok(car.sprint.seconds > 0)
  const speed = car.speed
  car.sprint.reset()
  assert.equal(car.speed, speed)
  tick(1)
  assert.equal(car.sprint.seconds, 0)
  assert.equal(car.sprint.metres, 0)
  assert.equal(car.sprint.armed, false)
})

test('declutching lets RPM decay gradually while throttle can still rev the free engine', () => {
  const car = create('inline-4', 'manual')
  car.gear = 3
  car.speed = 4000 / car.rpmForSpeed(1)
  car.rpm = 4000
  for (let i = 0; i < 30; i++) car.update(1 / 120, { clutch: 1 })
  assert.ok(car.rpm > 3200 && car.rpm < 4000)
  const beforeShift = car.rpm
  assert.equal(car.shiftUp().ok, true)
  car.update(1 / 120, { clutch: 1 })
  assert.ok(beforeShift - car.rpm < 30)
  for (let i = 0; i < 300; i++) car.update(1 / 120, { clutch: 1 })
  assert.ok(car.rpm < car.engine.idleRpm + 30)
  for (let i = 0; i < 60; i++) car.update(1 / 120, { clutch: 1, throttle: 1 })
  assert.ok(car.rpm > 4000)
})

test('a continuous first press starts the engine; tapping still supports two steps', () => {
  const car = create('inline-4', 'automatic')
  car.setIgnition(false)
  const hold = frames => {
    for (let i = 0; i < frames; i++) car.update(1 / 120, { ignitionHeld: true })
  }
  car.pressIgnition()
  hold(15)
  assert.equal(car.ignitionStage, 'powered')
  hold(25)
  assert.equal(car.ignitionStage, 'cranking')
  hold(80)
  car.releaseIgnition()
  assert.equal(car.ignitionStage, 'running')
  car.pressIgnition()
  hold(140)
  assert.equal(car.ignitionStage, 'off')
  car.releaseIgnition()
  car.pressIgnition()
  hold(12)
  car.releaseIgnition()
  for (let i = 0; i < 150; i++) car.update(1 / 120, {})
  assert.equal(car.ignitionStage, 'powered')
  assert.equal(car.pressIgnition(), 'cranking')
  hold(90)
  assert.equal(car.ignitionStage, 'running')
})
