// Approximate the simulated location from the local metre grid. No device GPS.
export function weatherUrl(world, km) {
  const { lat, lon } = world.data.origin
  const { x, z } = world.pointAtDistance(km * 1000)
  const latitude = lat - z / 111195
  const longitude = lon + x / (111195 * Math.cos(lat * Math.PI / 180))
  return 'https://api.open-meteo.com/v1/forecast?latitude=' + latitude.toFixed(2) +
    '&longitude=' + longitude.toFixed(2) + '&current=weather_code,temperature_2m'
}

export function forecastMode(code) {
  if (!Number.isInteger(code)) throw new Error('Missing forecast')
  if (code >= 51) return 'rain'
  return code >= 2 ? 'cloudy' : 'clear'
}
