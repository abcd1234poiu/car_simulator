import test from 'node:test'
import assert from 'node:assert/strict'
import { drivingNoiseLevels, engineSampleLevel, recordedEngineMix } from '../src/engine/audio.js'

globalThis.sampleRate = 48000
globalThis.AudioWorkletProcessor = class {
  constructor() { this.port = { onmessage: null } }
}
let Processor
globalThis.registerProcessor = (name, implementation) => {
  assert.equal(name, 'combustion-engine')
  Processor = implementation
}
await import('../src/engine/combustion-worklet.js')

function render(profile, cylinders, rpm = 3000, throttle = 0.6) {
  const processor = new Processor()
  processor.port.onmessage({ data: { type: 'engine', profile, cylinders, maxRpm: 7500, volume: 1 } })
  let sumSquares = 0
  let peak = 0
  let count = 0
  for (let block = 0; block < 600; block += 1) {
    const output = new Float32Array(128)
    processor.process([], [[output]], {
      rpm: [rpm], throttle: [throttle], boost: [0.8],
    })
    if (block < 50) continue
    for (const sample of output) {
      assert.ok(Number.isFinite(sample), 'worklet produced a non-finite sample')
      peak = Math.max(peak, Math.abs(sample))
      sumSquares += sample ** 2
      count += 1
    }
  }
  return { rms: Math.sqrt(sumSquares / count), peak }
}

test('combustion voices stay bounded and quiet engine is quieter than performance engines', () => {
  const voices = [
    ['quiet', 4], ['smooth', 6], ['muscle', 8], ['turbo', 4],
    ['twin-turbo', 6], ['supercharged', 8], ['vtec', 4],
  ]
  const levels = Object.fromEntries(voices.map(([profile, cylinders]) =>
    [profile, render(profile, cylinders)]))
  for (const [profile, level] of Object.entries(levels)) {
    assert.ok(level.rms > 0.005, `${profile} is silent`)
    assert.ok(level.peak < 0.8, `${profile} clips`)
  }
  assert.ok(levels.quiet.rms < levels.muscle.rms)
  assert.ok(levels.quiet.rms < levels['twin-turbo'].rms)
  assert.notEqual(levels.turbo.rms.toFixed(3), levels['twin-turbo'].rms.toFixed(3))
})

test('turbo release and gear change create short transient effects', () => {
  const processor = new Processor()
  processor.port.onmessage({ data: { type: 'engine', profile: 'turbo', cylinders: 4, maxRpm: 7200, volume: 1 } })
  const output = new Float32Array(128)
  processor.process([], [[output]], { rpm: [4000], throttle: [0.8], boost: [0.8] })
  processor.process([], [[output]], { rpm: [4000], throttle: [0.1], boost: [0.8] })
  assert.ok(processor.wastegate > 0)
  processor.port.onmessage({ data: { type: 'shift', direction: 'up' } })
  processor.process([], [[output]], { rpm: [4000], throttle: [0.8], boost: [0.8] })
  assert.ok(processor.shiftPop > 0 && processor.shiftPop < 1)
})

test('sample blend follows RPM and load rather than droning at idle', () => {
  const idle = engineSampleLevel(850, 0, 7500)
  const cruise = engineSampleLevel(3200, 0.3, 7500)
  const acceleration = engineSampleLevel(6500, 1, 7500)
  assert.ok(idle < cruise && cruise < acceleration)
  assert.ok(engineSampleLevel(6500, 1, 7500, 1, true) < acceleration)
})

test('tyre and wind layers grow with speed and rough ground', () => {
  const stopped = drivingNoiseLevels(0)
  const town = drivingNoiseLevels(55)
  const highway = drivingNoiseLevels(180)
  assert.equal(stopped.tyre, 0)
  assert.equal(stopped.wind, 0)
  assert.ok(town.tyre > stopped.tyre)
  assert.ok(highway.wind > town.wind)
  assert.ok(drivingNoiseLevels(55, true).tyre > town.tyre)
})

test('recorded engine bank blends idle, mid and high loops with RPM and load', () => {
  const idle = recordedEngineMix(850, 0, 850, 7500)
  const cruise = recordedEngineMix(3300, 0.3, 850, 7500)
  const fast = recordedEngineMix(6900, 1, 850, 7500)
  assert.ok(idle.gains[0] > idle.gains[2])
  assert.ok(cruise.gains[1] > idle.gains[1])
  assert.ok(fast.gains[2] > cruise.gains[2])
  for (const mix of [idle, cruise, fast]) {
    assert.ok(mix.gains.every((gain) => Number.isFinite(gain) && gain >= 0 && gain <= 1))
    assert.ok(mix.rates.every((rate) => Number.isFinite(rate) && rate > 0))
  }
})
