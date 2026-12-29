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
  return visual
}
