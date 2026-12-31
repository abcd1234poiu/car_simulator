import test from 'node:test'
import assert from 'node:assert/strict'
import { HIGHWAY_WORLDS } from '../src/maps/highwayWorld.js'
import { highwayGuide } from '../src/maps/highwayGuide.js'

test('directions separate the last interchange from the upcoming exit', () => {
  const { north, south } = HIGHWAY_WORLDS
  assert.deepEqual(highwayGuide(north, 25), {
    current: 'Johor Bahru', next: "Dato' Onn", code: 'E2', exit: '255C', meters: 3268,
  })
  assert.equal(highwayGuide(north, 3293).current, "Dato' Onn")
  assert.equal(highwayGuide(north, 310000).code, 'E6')
  assert.equal(highwayGuide(south, 0).code, 'E1')
  assert.equal(highwayGuide(south, 500000).code, 'E6')
  assert.equal(highwayGuide(south, south.data.length).code, 'E2')
})
