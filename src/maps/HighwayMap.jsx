import { useLayoutEffect, useRef } from 'react'
import { trafficPose } from '../engine/highwayTraffic.js'
import { OPPOSITE } from './highwayDimensions.js'

export function HighwayMap({ world, telemetry, overview = false, onPick, guide }) {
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
    ctx.fillStyle = overview ? '#152b28' : '#172630'
    ctx.fillRect(0, 0, width, height)
    const nearest = world.nearestRoad(telemetry.x, telemetry.z)
    const bounds = world.bounds
    const scale = overview
      ? Math.min((width - 38) / (bounds.maxX - bounds.minX), (height - 38) / (bounds.maxZ - bounds.minZ))
      : Math.min(width, height) / 650
    const cx = overview ? (bounds.minX + bounds.maxX) / 2 : telemetry.x
    const cz = overview ? (bounds.minZ + bounds.maxZ) / 2 : telemetry.z
    const bearing = overview ? 0 : telemetry.heading ?? 0
    const sin = Math.sin(bearing)
    const cos = Math.cos(bearing)
    const project = (x, z) => ({
      x: width / 2 + ((x - cx) * cos + (z - cz) * sin) * scale,
      y: height / 2 + ((z - cz) * cos - (x - cx) * sin) * scale,
    })
    ctx.beginPath()
    const first = overview ? 0 : Math.max(0, nearest.segment.index - 18)
    const last = overview ? world.points.length - 1 : Math.min(world.points.length - 1, nearest.segment.index + 19)
    if (!overview) {
      ctx.save()
      ctx.translate(width / 2, height / 2)
      ctx.rotate(-bearing)
      ctx.strokeStyle = '#324550'
      ctx.lineWidth = 0.6
      const grid = 100 * scale
      for (let d = -10; d <= 10; d++) {
        const dx = grid * d - (cx * scale) % grid
        const dz = grid * d - (cz * scale) % grid
        ctx.moveTo(dx, -height); ctx.lineTo(dx, height)
        ctx.moveTo(-width, dz); ctx.lineTo(width, dz)
      }
      ctx.stroke()
      ctx.restore()
      ctx.beginPath()
      for (let i = first; i <= last; i++) {
        const point = trafficPose(world, i * world.data.step, OPPOSITE)
        const p = project(point.x, point.z)
        ctx.lineTo(p.x, p.y)
      }
      ctx.strokeStyle = '#82939b'
      ctx.lineWidth = 3
      ctx.stroke()
      ctx.beginPath()
    }
    for (let i = first; i <= last; i += overview ? 3 : 1) {
      const p = project(world.points[i].x, world.points[i].z)
      if (i === first) ctx.moveTo(p.x, p.y)
      else ctx.lineTo(p.x, p.y)
    }
    ctx.strokeStyle = '#071a21'
    ctx.lineWidth = overview ? 6 : 8
    ctx.stroke()
    ctx.strokeStyle = overview ? '#72c7ab' : '#53c8ff'
    ctx.lineWidth = overview ? 2.5 : 4
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke()
    const car = project(telemetry.x, telemetry.z)
    ctx.beginPath()
    for (let i = first; i <= nearest.segment.index; i += overview ? 3 : 1) {
      const p = project(world.points[i].x, world.points[i].z)
      ctx.lineTo(p.x, p.y)
    }
    const onRoad = project(nearest.x, nearest.z)
    ctx.lineTo(onRoad.x, onRoad.y)
    ctx.strokeStyle = '#698591'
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
    if (!overview) {
      ctx.fillStyle = '#edf6ff'
      for (const { along, offset } of telemetry.traffic ?? []) {
        if (along < 0 || along > world.data.length) continue
        const vehicle = trafficPose(world, along, offset)
        const p = project(vehicle.x, vehicle.z)
        ctx.beginPath()
        ctx.arc(p.x, p.y, 2.2, 0, 2 * Math.PI)
        ctx.fill()
      }
      const exit = world.data.towns.find(t => t.s >= nearest.along)
      if (exit && exit.s - nearest.along < 295) {
        const point = world.pointAtDistance(exit.s)
        const pin = project(point.x, point.z)
        ctx.fillRect(pin.x - 4, pin.y - 4, 8, 8)
      }
      const radius = Math.min(width, height) / 2 - 10
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = 'bold 10px system-ui'
      const badge = (text, x, y, gold = false) => {
        const w = Math.min(width * 0.66, ctx.measureText(text).width + 10)
        ctx.beginPath()
        ctx.roundRect(x - w / 2, y - 8, w, 16, 5)
        ctx.fillStyle = gold ? '#ffcb54' : '#08141df2'
        ctx.fill()
        ctx.fillStyle = gold ? '#15212a' : '#edf6ff'
        ctx.fillText(text, x, y, w - 7)
      }
      if (guide) {
        if (width > 140) badge(guide.current, width / 2, height * 0.23)
        badge(guide.code, width * 0.72, height * 0.55, true)
      }
      badge('N', width / 2 - radius * sin, height / 2 - radius * cos)
    }
    ctx.save()
    ctx.translate(car.x, car.y)
    ctx.rotate((telemetry.heading ?? 0) - bearing)
    ctx.beginPath()
    ctx.moveTo(0, -12)
    ctx.lineTo(8, 9)
    ctx.lineTo(0, 6)
    ctx.lineTo(-8, 9)
    ctx.closePath()
    ctx.fillStyle = '#ffcd68'
    ctx.fill()
    ctx.strokeStyle = overview ? '#152b28' : '#fff7df'
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.restore()
  }, [world, telemetry, overview, guide])

  const click = (event) => {
    if (!overview || !onPick) return
    const rect = event.currentTarget.getBoundingClientRect()
    const bounds = world.bounds
    const scale = Math.min((rect.width - 38) / (bounds.maxX - bounds.minX),
      (rect.height - 38) / (bounds.maxZ - bounds.minZ))
    const x = (bounds.minX + bounds.maxX) / 2 + (event.clientX - rect.left - rect.width / 2) / scale
    const z = (bounds.minZ + bounds.maxZ) / 2 + (event.clientY - rect.top - rect.height / 2) / scale
    const nearest = world.nearestRoad(x, z, true)
    if (nearest) onPick({ x: nearest.x, z: nearest.z, heading: nearest.heading, name: 'Highway' })
  }
  return <canvas ref={canvasRef} className={overview ? 'highway-overview-canvas' : 'highway-minimap-canvas'}
    onClick={click} aria-label={overview ? 'Highway route map; click to teleport' : 'Nearby highway map'} />
}
