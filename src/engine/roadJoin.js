// Intersection of adjacent parallel offsets. Limit spikes at hairpins.
export function roadJoin(before, after) {
  const a = before ?? after
  const b = after ?? before
  const ax = a.dx / (Math.sqrt(a.lengthSq) || 1)
  const az = a.dz / (Math.sqrt(a.lengthSq) || 1)
  const bx = b.dx / (Math.sqrt(b.lengthSq) || 1)
  const bz = b.dz / (Math.sqrt(b.lengthSq) || 1)
  const divisor = Math.max(0.5, 1 + ax * bx + az * bz)
  return { x: -(az + bz) / divisor, z: (ax + bx) / divisor }
}
