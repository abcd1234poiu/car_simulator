import { useLayoutEffect, useRef } from 'react'

export function HighwayMap({ world, telemetry, overview = false, onPick }) {
  const canvasRef = useRef(null)
  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const width = canvas.clientWidth || (overview ? 900 : 190)
    const height = canvas.clientHeight || (overview ? 620 : 190)
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = '#152b28'
    ctx.fillRect(0, 0, width, height)
    const nearest = world.nearestRoad(telemetry.x, telemetry.z)
    const bounds = world.bounds
    const scale = overview
      ? Math.min((width - 38) / (bounds.maxX - bounds.minX), (height - 38) / (bounds.maxZ - bounds.minZ))
      : Math.min(width, height) / 650
    const cx = overview ? (bounds.minX + bounds.maxX) / 2 : telemetry.x
    const cz = overview ? (bounds.minZ + bounds.maxZ) / 2 : telemetry.z
    const project = (x, z) => ({ x: width / 2 + (x - cx) * scale, y: height / 2 + (z - cz) * scale })
    ctx.beginPath()
    const first = overview ? 0 : Math.max(0, nearest.segment.index - 18)
    const last = overview ? world.points.length - 1 : Math.min(world.points.length - 1, nearest.segment.index + 19)
    for (let i = first; i <= last; i += overview ? 3 : 1) {
      const p = project(world.points[i].x, world.points[i].z)
      if (i === first) ctx.moveTo(p.x, p.y)
      else ctx.lineTo(p.x, p.y)
    }
    ctx.strokeStyle = '#72c7ab'
    ctx.lineWidth = overview ? 2.5 : 8
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke()
    if (overview) {
      ctx.fillStyle = '#e5f5ee'
      ctx.font = '700 11px ui-monospace, monospace'
      for (let i = 0; i < world.data.towns.length; i += 10) {
        const town = world.data.towns[i]
        const p = world.pointAtDistance(town.s)
        const screen = project(p.x, p.z)
        ctx.beginPath()
        ctx.arc(screen.x, screen.y, 3, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillText(town.name, screen.x + 7, screen.y - 4)
      }
    }
    const car = project(telemetry.x, telemetry.z)
    ctx.beginPath()
    ctx.arc(car.x, car.y, overview ? 5 : 7, 0, Math.PI * 2)
    ctx.fillStyle = '#ffcd68'
    ctx.fill()
    ctx.strokeStyle = '#152b28'
    ctx.lineWidth = 2
    ctx.stroke()
  }, [world, telemetry, overview])

  const click = (event) => {
    if (!overview || !onPick) return
    const rect = event.currentTarget.getBoundingClientRect()
    const bounds = world.bounds
    const scale = Math.min((rect.width - 38) / (bounds.maxX - bounds.minX),
      (rect.height - 38) / (bounds.maxZ - bounds.minZ))
    const x = (bounds.minX + bounds.maxX) / 2 + (event.clientX - rect.left - rect.width / 2) / scale
    const z = (bounds.minZ + bounds.maxZ) / 2 + (event.clientY - rect.top - rect.height / 2) / scale
    const nearest = world.nearestRoad(x, z, true)
    if (nearest) onPick({ x: nearest.x, z: nearest.z, heading: nearest.heading, name: 'PLUS highway' })
  }
  return <canvas ref={canvasRef} className={overview ? 'highway-overview-canvas' : 'highway-minimap-canvas'}
    onClick={click} aria-label={overview ? 'PLUS route map; click to teleport' : 'Nearby highway map'} />
}
