import test from 'node:test'
import assert from 'node:assert/strict'
import { HIGHWAY_WORLDS } from '../src/maps/highwayWorld.js'
import { forecastMode, weatherUrl } from '../src/maps/routeWeather.js'

test('forecast locations follow both PLUS routes to their opposite endpoints', () => {
  for (const [key, other] of [['north', 'south'], ['south', 'north']]) {
    const world = HIGHWAY_WORLDS[key]
    const params = new URL(weatherUrl(world, world.data.length / 1000)).searchParams
    const { lat, lon } = HIGHWAY_WORLDS[other].data.origin
    assert.ok(Math.abs(Number(params.get('latitude')) - lat) < 0.04)
    assert.ok(Math.abs(Number(params.get('longitude')) - lon) < 0.04)
  }
})

test('weather codes select clear, cloudy and wet highway materials', () => {
  assert.equal(forecastMode(0), 'clear')
  assert.equal(forecastMode(3), 'cloudy')
  assert.equal(forecastMode(61), 'rain')
  assert.equal(forecastMode(95), 'rain')
  assert.throws(() => forecastMode(null))
})
