import { useMemo } from 'react'
import { dynoCurve } from '../engine/specs.js'

export function Dyno({ engine, aspiration, telemetry }) {
  const curve = useMemo(() => dynoCurve(engine, aspiration), [engine, aspiration])
  const best = field => curve.reduce((a, b) => a[field] >= b[field] ? a : b)
  const torque = best('torqueNm')
  const power = best('powerHp')
  const peak = Math.max(...curve.flatMap(point => [point.torqueNm, point.powerHp]))
  const ceiling = Math.ceil(peak / 50) * 50
  const limit = Math.ceil(engine.maxRpm / 1000)
  const x = rpm => 28 + 214 * rpm / (limit * 1000)
  const y = value => 88 - 79 * Math.min(value / ceiling, 1)
  const { rpm = 0, torqueNm = 0, powerHp = 0 } = telemetry
  const points = field => curve.map(point => x(point.rpm) + ',' + y(point[field])).join(' ')
  return (
    <div className="dyno">
      <div className="dyno-live">
        <span className="dyno-torque">{Math.round(torqueNm)} Nm</span>
        <span className="dyno-power">{Math.round(powerHp)} hp</span>
        <span>{rpm} RPM</span>
      </div>
      <svg viewBox="0 0 252 108" role="img" aria-label="Full-load torque and horsepower curves with live RPM and output markers">
        <rect x={x(engine.redline)} y="9" width={242 - x(engine.redline)} height="79" fill="#ff59592b" />
        {[0, ceiling / 2, ceiling].map(value => (
          <g key={value}>
            <path d={'M28 ' + y(value) + 'h214'} stroke="#ffffff28" />
            <text x="23" y={y(value) + 3} textAnchor="end">{value}</text>
          </g>
        ))}
        {Array.from({ length: Math.floor(limit / 2) + 1 }, (_, i) => (
          <text key={i} x={x(i * 2000)} y="102" textAnchor="middle">{i ? i * 2 + 'k' : '0'}</text>
        ))}
        <polyline className="dyno-torque" points={points('torqueNm')} />
        <polyline className="dyno-power" points={points('powerHp')} />
        <path d={'M' + x(rpm) + ' 6v83'} stroke="white" strokeDasharray="3 2" />
        <circle className="dyno-torque" cx={x(rpm)} cy={y(torqueNm)} r="3.6" />
        <circle className="dyno-power" cx={x(rpm)} cy={y(powerHp)} r="3" />
      </svg>
      <div className="dyno-peaks">
        <span>Peak @ RPM</span><span>Full load</span><span>Drive best</span>
        {[
          ['Nm', 'dyno-torque', torque.torqueNm, torque.rpm, telemetry.peakTorque],
          ['hp', 'dyno-power', power.powerHp, power.rpm, telemetry.peakPower],
        ].map(([unit, color, value, at, measured]) => (
          <div key={unit} className={color}>
            <span>{unit}</span>
            <span>{Math.round(value)} @ {at}</span>
            <span>{measured?.value ? Math.round(measured.value) + ' @ ' + measured.rpm : '—'}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
