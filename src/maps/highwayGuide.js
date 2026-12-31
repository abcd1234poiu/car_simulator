// Approximate expressway changes at the nearest available interchange.
export function highwayGuide(world, along) {
  const { towns, length, from, to } = world.data
  const previous = towns.findLast(t => t.s <= along)
  const next = towns.find(t => t.s > along)
  const south = world.data.name.includes('southbound')
  const start = from ?? (south ? 'Bukit Kayu Hitam' : 'Johor Bahru')
  const end = to ?? (south ? 'Johor Bahru' : 'Bukit Kayu Hitam')
  const place = name => name.replace(/^\d+[A-Z]?\s+/, '')
  const nilai = towns.find(t => t.name.endsWith('Nilai Utara'))?.s
  const shah = towns.find(t => t.name.endsWith('Shah Alam'))?.s
  let code = 'E8'
  if (nilai != null && shah != null) {
    const direction = south ? -1 : 1
    code = (along - nilai) * direction < 0 ? 'E2' : (along - shah) * direction < 0 ? 'E6' : 'E1'
  }
  return {
    code, current: along >= length ? end : place(previous?.name ?? start),
    next: place(next?.name ?? end), exit: next?.name.match(/^(\d+[A-Z]?)\s/)?.[1],
    meters: Math.max(0, (next?.s ?? length) - along),
  }
}
