import { useState } from 'react'
import { Dyno } from './Dyno.jsx'
import { Power } from 'lucide-react'
import { Gauge } from './Gauge.jsx'
import '../styles/dashboard.css'

const SHIFT_LIGHTS = 6

function formatTime(seconds) {
  const total = Math.floor(seconds)
  const minutes = Math.floor(total / 60)
  const secs = total % 60
  return `${minutes}:${String(secs).padStart(2, '0')}`
}

export function Dashboard({
  ignitionControls, ignitionLabel, onSprintStart, onSprintReset,
  car, engine, aspiration, transmission, telemetry, shiftPulse, ignitionSweep = 0, tyre, onRefuel,
}) {
  const [panel, setPanel] = useState(() => window.innerWidth > 860 ? 'Dyno' : 'Trip')
  const rpmFraction = telemetry.rpmFraction ?? 0
  const litLights = Math.round(
    Math.max(0, (rpmFraction - 0.55) / 0.45) * SHIFT_LIGHTS,
  )
  const automatic = telemetry.gearboxMode === 'D'
  const inNeutral = telemetry.gear === 0
  const inReverse = telemetry.gear === -1
  const ignitionOff = telemetry.ignition === false
  const engineBraking = !ignitionOff && (telemetry.engineBraking ?? 0) > 0.05
  const shiftShock = !ignitionOff && (telemetry.mechanicalShock ?? 0) > 0.08
  const handbrakeOn = !ignitionOff && telemetry.handbrake
  const drifting = !ignitionOff && (telemetry.speedKmh ?? 0) > 25 &&
    Math.abs(telemetry.slipAngle ?? 0) > 0.14
  const fuel = telemetry.fuel ?? 0
  const unit = car.electric ? 'kWh' : 'L'
  const fuelCapacity = telemetry.fuelCapacity ?? 0
  const fuelFraction = fuelCapacity > 0 ? fuel / fuelCapacity : 0
  const fuelPercent = Math.round(fuelFraction * 100)
  const fuelLow = fuelFraction < 0.15
  const fuelEmpty = telemetry.fuelStarved || fuelFraction <= 0.001
  const consumption = telemetry.fuelConsumption ?? 0

  return (
    <section className="dashboard" aria-label="Driving dashboard">
      <div className="dash-identity">
        <div className="dash-car" style={{ '--car-color': car.color }}>
          {car.name}
        </div>
        <div className="dash-car-meta">{car.className}</div>
        <div className="dash-chips">
          <span className="chip chip-engine">{engine.badge}</span>
          {aspiration && !car.electric && <span className="chip chip-aspiration">{aspiration.badge}</span>}
          <span className="chip">{car.drivetrain}</span>
          {tyre && <span className="chip chip-tyre">{tyre.shortName} · {Math.round((1 - (telemetry.tyreWear ?? 0)) * 100)}%</span>}
          {telemetry.suspension && <span className="chip">SPR {Math.round(telemetry.suspension.spring * 100)} · DMP {Math.round(telemetry.suspension.damper * 100)}</span>}
        </div>
        <div className="dash-mode">
          {transmission.shortName} · {telemetry.driveMode?.toUpperCase()} · {inNeutral ? 'NEUTRAL' : inReverse ? 'REVERSE' : automatic ? 'DRIVE' : 'MANUAL'}
          {transmission.type === 'manual' && (telemetry.clutch ?? 0) > 0.1 ? ' · CLUTCH' : ''}
        </div>
      </div>

      <div className="dash-gauges">
        <Gauge
          value={telemetry.speedKmh ?? 0}
          max={Math.max(400, Math.ceil(((telemetry.speedKmh ?? 0) + 1) / 100) * 100)}
          majorStep={100}
          label="SPEED"
          unit="km/h"
          displayValue={String(Math.round(telemetry.speedKmh ?? 0))}
          color="#34e1c8"
          colorEnd="#7c8cff"
          valueSize={50}
          sweepKey={ignitionSweep}
        />

        <div className="dash-center">
          <div className={`shift-lights ${telemetry.limiter ? 'is-limiter' : ''}`}>
            {Array.from({ length: SHIFT_LIGHTS }, (_, index) => (
              <span
                key={index}
                className={`shift-light ${index < litLights ? 'is-lit' : ''} ${
                  index >= SHIFT_LIGHTS - 2 ? 'is-red' : ''
                }`}
              />
            ))}
          </div>

          <div className="gear-block">
            <span className={`gear-prefix ${inNeutral || inReverse ? 'is-ghost' : ''}`}>
              {automatic ? 'D' : 'M'}
            </span>
            <span key={shiftPulse} className="gear-value">
              {inNeutral ? 'N' : inReverse ? 'R' : telemetry.gear ?? 1}
            </span>
            <span className={`gear-total ${inNeutral || inReverse ? 'is-ghost' : ''}`}>
              / {telemetry.gearCount ?? transmission.gearRatios.length}
            </span>
          </div>
          <div className="gear-caption">
            {inNeutral ? 'NEUTRAL · ENGINE DISCONNECTED' : inReverse ? 'REVERSE · DRIVE BACKWARD' :
              telemetry.shiftActive ? `${transmission.shortName.toUpperCase()} · SHIFTING` :
              transmission.type === 'manual' && rpmFraction > 0.88 ? 'SHIFT UP · HOLD C + PRESS E' :
              transmission.type === 'cvt' && automatic ? 'CVT · VIRTUAL RATIO' :
                automatic ? `${transmission.shortName.toUpperCase()} · AUTO` :
                  'GEAR · E / Q TO SHIFT'}
          </div>

          <div
            className={`fuel-meter ${fuelLow ? 'is-low' : ''} ${fuelEmpty ? 'is-empty' : ''}`}
            title={`${fuel.toFixed(1)} ${unit} / ${fuelCapacity} ${unit}${
              telemetry.fuelRangeKm ? ` · about ${Math.round(telemetry.fuelRangeKm)} km range` : ''
            }`}
          >
            <div className="fuel-line">
              <span className="fuel-label">{car.electric ? 'BATT' : 'FUEL'}</span>
              <span className="fuel-track"><span style={{ width: `${fuelPercent}%` }} /></span>
              <span className="fuel-value">{car.electric ? Math.round(fuel) : fuel.toFixed(1)} {unit}</span>
              <button
                type="button"
                className="fuel-refuel"
                onClick={onRefuel}
                title={car.electric ? 'Charge (U)' : 'Refuel (U)'}
              >
                {car.electric ? 'CHARGE' : 'REFUEL'}
              </button>
            </div>
            <div className="fuel-sub">
              <span>{fuelEmpty ? 'EMPTY' : `${fuelPercent}%`}</span>
              <span>{consumption > 0.1 ? `AVG ${consumption.toFixed(1)} ${unit}/100km` : 'AVG —'}</span>
            </div>
          </div>

          <button
            type="button"
            className="dash-ignition"
            data-stage={telemetry.ignitionStage}
            {...ignitionControls}
            aria-keyshortcuts="I"
            title={telemetry.ignitionStage === 'off' ? 'Tap for power or hold to start (I)' : ignitionLabel + ' (I)'}
          >
            <Power size={15} aria-hidden="true" />
            <span>{ignitionLabel}</span>
            <kbd aria-hidden="true">I</kbd>
          </button>
        </div>

        <Gauge
          value={telemetry.rpm ?? engine.idleRpm}
          max={engine.maxRpm}
          redline={engine.redline}
          majorStep={car.electric ? 4000 : 1000}
          label="RPM"
          unit="rpm"
          displayValue={String(Math.round((telemetry.rpm ?? engine.idleRpm) / 10) * 10)}
          color="#7c8cff"
          colorEnd="#ff4d5e"
          valueSize={38}
          sweepKey={ignitionSweep}
        />
      </div>

      <div className="dash-panel">
        <div className="dash-tabs" role="group" aria-label="Meter display">
          {['Dyno', 'Sprint', 'Trip'].map(name => (
            <button key={name} type="button" aria-pressed={panel === name} onClick={() => setPanel(name)}>
              {name}
            </button>
          ))}
        </div>
        {panel === 'Dyno' ? <Dyno engine={engine} aspiration={aspiration} telemetry={telemetry} />
          : panel === 'Sprint' ? <SprintPanel run={telemetry.sprint} moving={telemetry.speedKmh > 0}
              onStart={onSprintStart} onReset={onSprintReset} /> : (
          <div className="dash-stats">
            <div className="stat">
              <span className="stat-label">Distance</span>
              <span className="stat-value">
                {(telemetry.distanceKm ?? 0).toFixed(2)}
                <small>km</small>
              </span>
            </div>
            <div className="stat">
              <span className="stat-label">Drive time</span>
              <span className="stat-value">{formatTime(telemetry.elapsed ?? 0)}</span>
            </div>
            <div className="stat">
              <span className="stat-label">Top speed</span>
              <span className="stat-value">
                {Math.round(telemetry.maxSpeedKmh ?? 0)}
                <small>km/h</small>
              </span>
            </div>
            <div className="stat stat-status">
              <span className="stat-label">System</span>
              <span className={`stat-value status-value ${
                ignitionOff ? 'is-ignition-off'
                  : shiftShock ? 'is-shock'
                    : drifting ? 'is-handbrake'
                    : handbrakeOn ? 'is-handbrake'
                      : engineBraking ? 'is-engine-brake'
                        : telemetry.tractionLimited ? 'is-active' : ''
              }`}>
                {ignitionOff
                  ? ({ powered: 'IGNITION ON', cranking: 'CRANKING' }[telemetry.ignitionStage] ?? 'IGNITION OFF')
                  : shiftShock
                    ? 'SHIFT SHOCK'
                    : drifting
                      ? `DRIFT ${Math.round(Math.abs(telemetry.slipAngle) * 180 / Math.PI)}°`
                    : handbrakeOn
                      ? 'HANDBRAKE'
                      : engineBraking
                        ? 'ENGINE BRAKE'
                        : telemetry.tractionControl
                          ? (telemetry.tractionLimited ? 'TSC ACTIVE' : 'TSC ON')
                          : 'TSC OFF'}
              </span>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

function SprintPanel({ run, moving, onStart, onReset }) {
  const status = run.armed ? (moving ? 'Stop to launch' : 'Ready · Launch')
    : run.running ? 'Timing' : run.to400 != null && run.to100 != null ? 'Complete'
      : run.seconds > 0 ? 'Stopped' : 'Idle'
  const time = result => result != null ? result.toFixed(3) + ' s'
    : run.running ? run.seconds.toFixed(2) + ' s' : '—'
  return (
    <div className="sprint-panel">
      <div className="sprint-actions">
        <span role="status">{status}</span>
        <button type="button" onClick={onStart} disabled={run.armed || run.running}>Start</button>
        <button type="button" onClick={onReset}>Reset</button>
      </div>
      <div>0–100 km/h <strong>{time(run.to100)}</strong></div>
      <div>0–400 m <strong>{time(run.to400)}</strong></div>
      <progress aria-label="400 metre progress" max="400" value={Math.min(400, run.metres)} />
      <div>{run.trapKmh != null ? 'Trap speed' : 'Distance'}
        <strong>{run.trapKmh != null ? run.trapKmh.toFixed(1) + ' km/h' : Math.floor(run.metres) + ' m'}</strong>
      </div>
    </div>
  )
}
