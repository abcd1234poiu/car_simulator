import { useEffect, useRef, useState } from 'react'
import { Scan, PanelsTopLeft, Navigation, ChevronLeft, Sun, Moon, Map, Pause, Play, RotateCcw, Volume2, VolumeX, X } from 'lucide-react'
import { HighwayScene } from '../engine/highwayScene.js'
import { useDrivingSession } from '../hooks/useDrivingSession.js'
import { HIGHWAY_WORLDS } from '../maps/highwayWorld.js'
import { HighwayMap } from '../maps/HighwayMap.jsx'
import { Dashboard } from '../components/Dashboard.jsx'
import { TouchControls } from '../components/TouchControls.jsx'
import '../styles/drive.css'
import '../styles/highway.css'

export function HighwayDriveView({ session, audio, muted, onToggleMute, onExit }) {
  const { car, engine, transmission, aspiration, tyre, suspension, routeDirection } = session
  const world = HIGHWAY_WORLDS[routeDirection] ?? HIGHWAY_WORLDS.north
  const canvasRef = useRef(null)
  const sceneRef = useRef(null)
  const [sceneError, setSceneError] = useState(false)
  const [mapOpen, setMapOpen] = useState(false)
  const [focusView, setFocusView] = useState(false)
  const [night, setNight] = useState(true)
  const [fps, setFps] = useState(0)
  const {
    telemetry, paused, ignitionLabel, ignitionSweep, notice, shiftPulse,
    togglePause, ignitionControls, refuel, teleport, reset, repair, setTouch,
    configurePilot, requestShift, requestRange, setDriveMode, toggleTractionControl, toggleAbs, startSprint, resetSprint,
    tuneSuspension, toggleGearboxMode,
  } = useDrivingSession({ car, engine, transmission, aspiration, tyre, suspension,
    sceneRef, audio, onToggleMute, world })

  useEffect(() => {
    try {
      const scene = new HighwayScene(canvasRef.current, car, world)
      sceneRef.current = scene
      return () => { scene.dispose(); sceneRef.current = null }
    } catch (error) {
      console.error('Unable to start PLUS highway scene', error)
      requestAnimationFrame(() => setSceneError(true))
      return undefined
    }
  }, [car, world])

  useEffect(() => {
    const timer = window.setInterval(() => {
      const frameTime = sceneRef.current?.frameTime
      setFps(frameTime ? Math.round(1000 / frameTime) : 0)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [])

  const road = world.nearestRoad(telemetry.x, telemetry.z)
  const along = road?.along ?? 0
  const remainingKm = Math.max(0, (world.data.length - along) / 1000)
  const progress = Math.min(100, along / world.data.length * 100)
  const label = world.labelAt(telemetry.x, telemetry.z)
  const to = routeDirection === 'south' ? 'Johor Bahru' : 'Bukit Kayu Hitam'

  const assistLabel = telemetry.assist === 'auto'
    ? telemetry.extreme ? 'Extreme' : telemetry.aggressive ? 'Aggressive' : 'Auto Drive'
    : telemetry.assist === 'acc' ? 'ACC' : 'Manual'

  return <div className={`drive-screen highway-screen${focusView ? ' is-focused' : ''}`}>
    <div className={`drive-stage ${sceneError ? 'is-fallback' : ''}`}>
      <canvas ref={canvasRef} className="drive-canvas" aria-hidden="true" />
      {sceneError && <div className="scene-fallback">3D scene unavailable on this device.</div>}
      <div className="impact-flash" style={{ opacity: Math.min(0.55, telemetry.impact * 0.7) }} />
      <div className="drive-vignette" aria-hidden="true" />
    </div>
    <header className="drive-top">
      <button type="button" className="ghost-button" onClick={onExit}><ChevronLeft size={18} /> Fleet</button>
      <div className="drive-title">
        <span className="drive-car" style={{ '--car-color': car.color }}>{car.name}</span>
        <span className="drive-config">PLUS {routeDirection === 'south' ? 'Southbound' : 'Northbound'} · {label}</span>
      </div>
      <div className="drive-actions">
        <button type="button" className="icon-button" aria-pressed={focusView}
          title={focusView ? 'Show driving controls' : 'Focus view'}
          aria-label="Focus view" onClick={() => setFocusView(value => !value)}>
          {focusView ? <PanelsTopLeft size={18} /> : <Scan size={18} />}
        </button>
        <button type="button" className="icon-button" aria-label={night ? 'Switch to daylight' : 'Switch to night'}
          onClick={() => { sceneRef.current?.setNight(!night); setNight(!night) }}>
          {night ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <span className="highway-fps" title="Measured display frames per second">{fps || '—'} FPS</span>
        <button type="button" className="icon-button" onClick={onToggleMute}
          aria-label={muted ? 'Unmute sound' : 'Mute sound'}>{muted ? <VolumeX size={18} /> : <Volume2 size={18} />}</button>
        <button type="button" className="icon-button" onClick={() => setMapOpen(true)} aria-label="Open highway map"><Map size={18} /></button>
        <button type="button" className="icon-button" onClick={togglePause} aria-label={paused ? 'Resume driving' : 'Pause driving'}>
          {paused ? <Play size={18} /> : <Pause size={18} />}
        </button>
      </div>
    </header>
    <div className="highway-navigation">
      <div className="highway-minimap"><HighwayMap world={world} telemetry={telemetry} /></div>
      <div className="highway-route-card">
        <span className="route-heading"><Navigation size={13} /> PLUS · {routeDirection === 'south' ? 'Southbound' : 'Northbound'}
          <b>{Math.floor(progress)}%</b></span>
        <strong>{label}</strong>
        <small>To {to} · {remainingKm.toFixed(1)} km left</small>
        <div className="highway-progress"><i style={{ width: `${progress}%` }} /></div>
      </div>
    </div>
    {focusView && <div className="focus-status">
      <strong>{assistLabel}</strong>
      {telemetry.assist !== 'off' && <span>{telemetry.pilotLimit || telemetry.pilotMove || 'Cruise'} · {telemetry.pilotTarget} km/h</span>}
      {telemetry.laneBlocked && <span>Lane blocked</span>}
    </div>}
    <div className="highway-right-rail">
      <div className="range-selector" role="group" aria-label="Transmission range">
        <span className="range-caption">GEAR SELECTOR</span>
        {['R', 'N', 'D'].map((range) => <button key={range} type="button" onClick={() => requestRange(range)}
          className={(range === 'R' && telemetry.gear === -1) || (range === 'N' && telemetry.gear === 0) ||
            (range === 'D' && telemetry.gear > 0) ? 'is-active' : ''}>{range}</button>)}
      </div>
      <section className="pilot-panel" aria-label="Highway assistance">
        <header className="pilot-heading">Drive assist
          <button type="button" aria-pressed={telemetry.assist === 'off'} onClick={() => configurePilot('off')}>Off</button>
        </header>
        <div className="pilot-modes">
          <button type="button" aria-pressed={telemetry.assist === 'acc'}
            onClick={() => configurePilot('acc')}>ACC</button>
          <button type="button" aria-pressed={telemetry.assist === 'auto' && !telemetry.aggressive}
            onClick={() => configurePilot('auto')}>Auto Drive</button>
          <button type="button" className="pilot-attack" aria-pressed={telemetry.aggressive && !telemetry.extreme}
            onClick={() => configurePilot('aggressive')}>Aggressive</button>
          <button type="button" className="pilot-attack" aria-pressed={telemetry.extreme}
            onClick={() => configurePilot('extreme')}>Extreme</button>
        </div>
        <div className="pilot-speed">
          <button type="button" aria-label="Reduce cruise speed" onClick={() => configurePilot(-5)}>−</button>
          <strong>{telemetry.cruiseKmh} <small>km/h</small></strong>
          <button type="button" aria-label="Increase cruise speed" onClick={() => configurePilot(5)}>+</button>
        </div>
        <input type="range" aria-label="Cruise target speed in km/h" min="30" max="500" step="5"
          value={telemetry.cruiseKmh} style={{ width: '100%', accentColor: 'var(--accent)' }}
          onChange={event => configurePilot({ setKmh: Number(event.target.value) })} />
        <label className="pilot-gap">
          <span>{telemetry.headway < 0.5 ? 'Close follow' : 'Following gap'}</span>
          <strong>{telemetry.headway.toFixed(telemetry.extreme ? 2 : 1)} s · {telemetry.followDistance.toFixed(1)} m</strong>
          <input type="range" min={telemetry.extreme ? 0.05 : 0.1}
            max={telemetry.extreme ? 0.25 : telemetry.aggressive ? 0.5 : 3} step={telemetry.extreme ? 0.05 : 0.1} aria-label="Following gap in seconds"
            value={telemetry.headway} onChange={event => configurePilot({ headway: Number(event.target.value) })} />
          <small>Close · {telemetry.extreme ? '0.05' : '0.1'} s</small><small>Far · {telemetry.extreme ? '0.25' : telemetry.aggressive ? '0.5' : '3.0'} s</small>
        </label>
        <small>{telemetry.assist === 'off' ? 'ACC: speed · Auto: speed + steering'
          : (telemetry.assist === 'auto' ? telemetry.pilotMove ?? 'Lane centering' : 'Steer manually') +
            (telemetry.leadGap == null ? ' · Clear' : ' · Lead ' + Math.round(telemetry.leadGap) + ' m')}</small>
        {telemetry.laneBlocked && <small className="pilot-blocked">{telemetry.assist === 'auto' ? telemetry.passStatus ?? 'Checking traffic' : 'ACC · Manual overtaking'}</small>}
        {telemetry.assist !== 'off' && <small>{telemetry.pilotLimit || 'Cruise'} · Target {telemetry.pilotTarget} km/h</small>}
        {telemetry.damage > 0 && <button type="button" onClick={repair}>Repair &amp; Respawn Here</button>}
        <small>Hits {telemetry.crashes} · Damage {Math.round(telemetry.damage * 100)}%</small>
      </section>
    </div>

    {telemetry.offRoad && !paused && <div className="offroad-alert">OFF ROAD — GRIP &amp; SPEED REDUCED</div>}
    {notice && <div className={`toast toast-${notice.tone}`}>{notice.message}</div>}
    <div className="drive-settings" aria-label="Drive settings">
      <div className="setting-group" role="group" aria-label="Driving mode">
        {['eco', 'normal', 'sport'].map((mode) => <button key={mode} type="button"
          className={telemetry.driveMode === mode ? 'is-active' : ''}
          onClick={() => setDriveMode(mode)} aria-pressed={telemetry.driveMode === mode}>{mode}</button>)}
      </div>
      <button type="button" className={`setting-toggle ${!telemetry.absEnabled ? 'is-danger' : telemetry.absActive ? 'is-active' : ''}`}
          aria-pressed={telemetry.absEnabled} onClick={toggleAbs}>
          ABS {telemetry.absEnabled ? (telemetry.absActive ? 'ACTIVE' : 'ON') : 'OFF'}
        </button>
      <button type="button" className={`setting-toggle ${!telemetry.tractionControl ? 'is-danger' : ''}`}
        onClick={toggleTractionControl}>TSC {telemetry.tractionControl ? 'ON' : 'OFF'}</button>
      {transmission.type !== 'manual' && <button type="button" className="setting-toggle"
        onClick={toggleGearboxMode}>{telemetry.gearboxMode === 'D' ? 'D · AUTO' : 'M · MANUAL'}</button>}
      <button type="button" className="setting-toggle" onClick={() => tuneSuspension({
        spring: telemetry.suspension.spring > 0.7 ? 0.35 : 0.85,
        damper: telemetry.suspension.damper > 0.7 ? 0.4 : 0.8,
      })}>Absorbers</button>
    </div>
    <TouchControls setTouch={setTouch} requestShift={requestShift}
      gearboxMode={telemetry.gearboxMode} manualClutch={transmission.type === 'manual'} telemetry={telemetry} />
    <div className="drive-bottom"><Dashboard car={car} engine={engine} aspiration={aspiration}
      transmission={transmission} telemetry={telemetry} shiftPulse={shiftPulse}
      onSprintStart={startSprint} onSprintReset={resetSprint} ignitionControls={ignitionControls} ignitionLabel={ignitionLabel} ignitionSweep={ignitionSweep} tyre={tyre} onRefuel={refuel} /></div>
    {mapOpen && <div className="highway-map-modal" role="dialog" aria-label="PLUS highway map">
      <div className="highway-map-panel">
        <div className="highway-map-head"><div><span>THE LONG WAY NORTH</span><strong>PLUS HIGHWAY · {routeDirection === 'south' ? 'SOUTHBOUND' : 'NORTHBOUND'}</strong></div>
          <button type="button" className="icon-button" onClick={() => setMapOpen(false)} aria-label="Close highway map"><X size={20} /></button></div>
        <HighwayMap world={world} telemetry={telemetry} overview onPick={(point) => { teleport(point); setMapOpen(false) }} />
        <div className="highway-map-stops">
          {world.TELEPORT_POINTS.map((point) => <button key={point.id} type="button" onClick={() => {
            teleport(point); setMapOpen(false)
          }}>{point.name}</button>)}
        </div>
        <small>Map data © OpenStreetMap contributors · Elevation: AWS Terrain Tiles (SRTM). Click the route to teleport.</small>
      </div>
    </div>}
    {paused && <div className="pause-overlay"><div className="pause-card">
      <span className="eyebrow">SIMULATION PAUSED</span><h2>Take a breath.</h2>
      <p>W / ↑ accelerate · S / ↓ brake · A / D steer · I power / hold to start / off · G gearbox · P pause · map button above</p>
      <div className="pause-actions"><button type="button" className="start-button compact" onClick={togglePause}><Play size={18} /> Resume</button>
        <button type="button" className="ghost-button" onClick={repair}>Repair &amp; Respawn Here</button>
        <button type="button" className="ghost-button" onClick={reset}><RotateCcw size={16} /> Restart</button>
        <button type="button" className="ghost-button" onClick={refuel}>Refuel</button>
      </div>
    </div></div>}
  </div>
}
