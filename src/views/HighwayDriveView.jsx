import { loadCorridor } from '../maps/eastCoast.js'
import { Camera } from 'lucide-react'
import { forecastMode, weatherUrl } from '../maps/routeWeather.js'
import { useEffect, useRef, useState } from 'react'
import { Scan, PanelsTopLeft, Navigation, ChevronLeft, Sun, Moon, Map, Pause, Play, RotateCcw, Volume2, VolumeX, X } from 'lucide-react'
import { HighwayScene } from '../engine/highwayScene.js'
import { useDrivingSession } from '../hooks/useDrivingSession.js'
import { HIGHWAY_WORLDS } from '../maps/highwayWorld.js'
import { HighwayMap } from '../maps/HighwayMap.jsx'
import { highwayGuide } from '../maps/highwayGuide.js'
import { TRAFFIC_LEVELS } from '../engine/highwayPilot.js'
import { Dashboard } from '../components/Dashboard.jsx'
import { TouchControls } from '../components/TouchControls.jsx'
import '../styles/drive.css'
import '../styles/highway.css'

export function HighwayDriveView(props) {
  const id = props.session.routeDirection
  const [world, setWorld] = useState(HIGHWAY_WORLDS[id])
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (HIGHWAY_WORLDS[id]) return
    let active = true
    loadCorridor(id).then(result => { if (active) setWorld(result) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [id])
  if (!world) return <div className="pause-overlay"><div className="pause-card">
    <p>{failed ? 'Route unavailable. Check your connection or choose an offline PLUS route.' : 'Loading road geometry and elevation…'}</p>
    <button className="ghost-button" onClick={props.onExit}>Back to fleet</button>
  </div></div>
  return <HighwaySession {...props} world={world} />
}

function HighwaySession({ session, audio, muted, onToggleMute, onExit, world }) {
  const { car, engine, transmission, aspiration, tyre, suspension, routeDirection } = session
  const title = world.data.title ?? (routeDirection === 'south' ? 'PLUS Southbound' : 'PLUS Northbound')
  const canvasRef = useRef(null)
  const sceneRef = useRef(null)
  const [view, setView] = useState('Chase')
  const [sceneError, setSceneError] = useState(false)
  const [mapOpen, setMapOpen] = useState(false)
  const [focusView, setFocusView] = useState(false)
  const [buildingStatus, setBuildingStatus] = useState('')
  const [weather, setWeather] = useState('clear')
  const [report, setReport] = useState('')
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
    if (sceneRef.current) sceneRef.current.view = view
  }, [view, car, world])

  useEffect(() => {
    const timer = window.setInterval(() => {
      const frameTime = sceneRef.current?.frameTime
      setFps(frameTime ? Math.round(1000 / frameTime) : 0)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [])

  const road = world.nearestRoad(telemetry.x, telemetry.z)
  const along = road?.along ?? 0
  const guide = highwayGuide(world, along)
  const regionKm = Math.round(along / 25000) * 25
  useEffect(() => {
    if (weather !== 'live') {
      sceneRef.current?.setWeather(weather)
      return
    }
    const controller = new AbortController()
    async function refresh() {
      try {
        const response = await fetch(weatherUrl(world, regionKm), { signal: controller.signal })
        if (!response.ok) throw new Error('Forecast unavailable')
        const { current } = await response.json()
        if (controller.signal.aborted) return
        const mode = forecastMode(current.weather_code)
        sceneRef.current?.setWeather(mode)
        setReport(mode + ' · ' + current.temperature_2m + ' °C')
      } catch {
        if (!controller.signal.aborted) {
          sceneRef.current?.setWeather('clear')
          setReport('Offline · clear')
        }
      }
    }
    refresh()
    const timer = setInterval(refresh, 900000)
    return () => { clearInterval(timer); controller.abort() }
  }, [weather, world, regionKm, car])
  const remainingKm = Math.max(0, (world.data.length - along) / 1000)
  const progress = Math.min(100, along / world.data.length * 100)
  const to = world.data.to ?? (routeDirection === 'south' ? 'Johor Bahru' : 'Bukit Kayu Hitam')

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
        <span className="drive-config">{title} · {guide.current}</span>
      </div>
      <div className="drive-actions">
        <button type="button" className="icon-button" aria-pressed={focusView}
          title={focusView ? 'Show driving controls' : 'Focus view'}
          aria-label="Focus view" onClick={() => setFocusView(value => !value)}>
          {focusView ? <PanelsTopLeft size={18} /> : <Scan size={18} />}
        </button>
        <button type="button" className="icon-button" title={`${view} view · Change camera`}
          aria-label={`${view} view · Change camera`}
          onClick={() => setView(v => ({ Chase: 'Wide', Wide: 'Bumper', Bumper: 'Chase' })[v])}>
          <Camera size={18} />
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
      <section className="highway-route-card" aria-label="Highway directions">
        <span className="route-heading"><i className="route-shield">{guide.code}</i> {title.replace(/^E8 · /, '')}
          <b>{Math.floor(progress)}%</b></span>
        <div className="route-place"><em>Now</em>{guide.current}</div>
        <div className="route-place"><em>{guide.meters ? 'Next' : 'End'}</em>
          <strong>{guide.next}</strong>
          <b>{guide.meters < 1000 ? `${Math.ceil(guide.meters)} m` : `${(guide.meters / 1000).toFixed(1)} km`}</b>
        </div>
        <div className="route-facts"><Navigation size={12} />
          {guide.exit && <b>EXIT {guide.exit}</b>}
          {Math.round(world.pointAtDistance(along).y)} m elevation
        </div>
        {world.data.flat && <small>Elevation offline · flat road</small>}
        {weather === 'live' && <small>{report || 'Checking forecast…'} · Open-Meteo</small>}
        <small>To {to} · {remainingKm.toFixed(1)} km left</small>
        <div className="highway-progress"><i style={{ width: `${progress}%` }} /></div>
      </section>
      <button type="button" className="highway-minimap" aria-label="Expand navigation map" onClick={() => setMapOpen(true)}>
        <HighwayMap world={world} telemetry={telemetry} guide={guide} />
      </button>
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
        <input type="range" aria-label="Cruise target speed in km/h" min="30" max={car.electric ? 600 : 500} step="5"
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
        <label className="pilot-gap">
          <span>Traffic</span><strong>{TRAFFIC_LEVELS[telemetry.trafficDensity]}</strong>
          <input type="range" min="0" max={TRAFFIC_LEVELS.length - 1} step="1"
            aria-label="Traffic density" aria-valuetext={TRAFFIC_LEVELS[telemetry.trafficDensity]}
            value={telemetry.trafficDensity} onChange={event => configurePilot({ density: Number(event.target.value) })} />
          <small>Empty</small><small>Heavy</small>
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
      {!car.electric && transmission.type !== 'manual' && <button type="button" className="setting-toggle"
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
    {mapOpen && <div className="highway-map-modal" role="dialog" aria-label="Highway map">
      <div className="highway-map-panel">
        <div className="highway-map-head"><div><span>ROUTE OVERVIEW</span><strong>{title}</strong></div>
          <button type="button" className="icon-button" onClick={() => setMapOpen(false)} aria-label="Close highway map"><X size={20} /></button></div>
        <HighwayMap world={world} telemetry={telemetry} overview onPick={(point) => { teleport(point); setMapOpen(false) }} />
        <div className="highway-map-stops">
          {world.TELEPORT_POINTS.map((point) => <button key={point.id} type="button" onClick={() => {
            teleport(point); setMapOpen(false)
          }}>{point.name}</button>)}
        </div>
        <small>Click the route to teleport. <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors · ODbL</a> · AWS Terrain Tiles (SRTM)
          {HIGHWAY_WORLDS[routeDirection] && <> · PLUS routes: <a href="https://kelana.ridhuandaud.my/">Berkelana · Muhammad Ridhuan Daud</a></>}
          {' · '}Camera inspiration: <a href="https://github.com/Leonxlnx/Strada">Strada · Leonxlnx and contributors</a></small>
      </div>
    </div>}
    {paused && <div className="pause-overlay"><div className="pause-card">
      <span className="eyebrow">SIMULATION PAUSED</span><h2>Take a breath.</h2>
      <p>W / ↑ accelerate · S / ↓ brake · A / D steer · I power / hold to start / off · G gearbox · P pause · map button above</p>
      <div className="route-weather">
        <button type="button" className="ghost-button" disabled={buildingStatus === 'Loading…'}
          onClick={async () => {
            setBuildingStatus('Loading…')
            try {
              const count = await sceneRef.current.loadBuildings(along)
              setBuildingStatus(count + ' nearby footprints')
            } catch { setBuildingStatus('OSM unavailable') }
          }}>Load local buildings · 650 m</button>
        <small>{buildingStatus || '© OpenStreetMap contributors'}</small>
      </div>
      <label className="route-weather">Highway weather
        <select value={weather} onChange={event => { setReport(''); setWeather(event.target.value) }}>
          <option value="clear">Clear</option><option value="cloudy">Overcast</option>
          <option value="rain">Rain</option><option value="live">Live · route area</option>
        </select>
      </label>
      <small>Live uses the simulated route, not GPS. Forecast adapted from <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>.</small>
      <div className="pause-actions"><button type="button" className="start-button compact" onClick={togglePause}><Play size={18} /> Resume</button>
        <button type="button" className="ghost-button" onClick={repair}>Repair &amp; Respawn Here</button>
        <button type="button" className="ghost-button" onClick={reset}><RotateCcw size={16} /> Restart</button>
        <button type="button" className="ghost-button" onClick={refuel}>{car.electric ? 'Charge' : 'Refuel'}</button>
      </div>
    </div></div>}
  </div>
}
