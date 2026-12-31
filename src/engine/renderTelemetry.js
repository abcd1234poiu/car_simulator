const clamp = (value, low, high) => Math.max(low, Math.min(high, value))
const linear = (a, b, t) => a + (b - a) * t

/**
 * Blend fixed-step physics snapshots for a variable-refresh display. Without
 * this, frames that run zero or two 120 Hz steps alternately freeze and jump.
 */
export function interpolateTelemetry(previous, current, alpha) {
  if (!previous || !current) return current ?? previous
  const t = clamp(alpha, 0, 1)
  const visual = { ...current }
  for (const key of [
    'x', 'y', 'z', 'signedSpeed', 'speed', 'steer', 'wheelSteer', 'brake',
    'suspensionTravel', 'bodyPitch', 'bodyRoll', 'slope', 'slipAngle',
  ]) {
    if (Number.isFinite(previous[key]) && Number.isFinite(current[key])) {
      visual[key] = linear(previous[key], current[key], t)
    }
  }
  if (Number.isFinite(previous.heading) && Number.isFinite(current.heading)) {
    const turn = Math.atan2(Math.sin(current.heading - previous.heading),
      Math.cos(current.heading - previous.heading))
    visual.heading = previous.heading + turn * t
  }
  if (previous.traffic && current.traffic) {
    const byId = new Map(previous.traffic.map(car => [car.seed, car]))
    visual.traffic = current.traffic.map(car => {
      const before = byId.get(car.seed)
      // Recycled cars jump from one end of the traffic window to the other.
      if (!before || Math.abs(car.along - before.along) > 5) return car
      return {
        ...car,
        along: linear(before.along, car.along, t),
        offset: linear(before.offset, car.offset, t),
        yaw: linear(before.yaw ?? 0, car.yaw ?? 0, t),
      }
    })
  }
  return visual
}
