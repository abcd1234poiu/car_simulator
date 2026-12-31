import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronRight,
  Gauge,
  Music2,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react'
import {
  ASPIRATIONS,
  TRANSMISSIONS,
  CARS,
  ENGINES,
  TYRES,
  TYRE_ORDER,
  DEFAULT_TYRE,
  DEFAULT_SUSPENSION,
  SUSPENSION_PRESETS,
  DEFAULT_SELECTION,
  defaultAspirationForEngine,
  getAspiration,
  getCar,
  getEngine,
  getTransmission,
  normalizeSuspension,
} from '../constants/config.js'
import { estimatedFuelConsumption, peakPowerHp, peakTorqueNm, performanceSummary } from '../engine/specs.js'
import { CarSilhouette } from '../components/CarSilhouette.jsx'
import { CarPreview3D } from '../components/CarPreview3D.jsx'
import '../styles/select.css'

export function SelectView({ audio, muted, onToggleMute, onStart, initialSelection }) {
  const initial = initialSelection ?? DEFAULT_SELECTION
  const initialCar = getCar(initial.carId ?? DEFAULT_SELECTION.carId)
  const initialEngineId = initialCar.engines.includes(initial.engineId)
    ? initial.engineId
    : initialCar.defaultEngine
  const [carId, setCarId] = useState(initialCar.id)
  const [engineId, setEngineId] = useState(initialEngineId)
  const [aspirationId, setAspirationId] = useState(
    () => (ASPIRATIONS[initial.aspirationId]
      ? initial.aspirationId
      : defaultAspirationForEngine(getEngine(initialEngineId)).id),
  )
  const [transmissionId, setTransmissionId] = useState(
    initialCar.transmissions.includes(initial.transmissionId)
      ? initial.transmissionId
      : initialCar.defaultTransmission,
  )
  const [tyreId, setTyreId] = useState(
    TYRES[initial.tyreId] ? initial.tyreId : DEFAULT_TYRE,
  )
  const [suspension, setSuspension] = useState(
    () => normalizeSuspension(initial.suspension ?? DEFAULT_SUSPENSION),
  )
  const [routeDirection, setRouteDirection] = useState(initial.routeDirection ?? 'north')
  const [soundBank, setSoundBank] = useState(initial.soundBank ?? 'recorded')
  const [preview, setPreview] = useState({ engineId: null, aspirationId: null, active: false })
  const summaryRef = useRef(null)

  // Returning from a drive should show the car/model that was actually used,
  // not reset the view to the hero and the default car.
  useEffect(() => {
    if (!initialSelection) return
    summaryRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    // Only on mount; later selection changes should not move the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const car = getCar(carId)
  const engine = getEngine(engineId)
  const aspiration = getAspiration(aspirationId)
  const transmission = getTransmission(transmissionId)
  const tyre = TYRES[tyreId] ?? TYRES[DEFAULT_TYRE]
  const factoryAspiration = defaultAspirationForEngine(engine)
  const previewing = preview.active && preview.engineId === engine.id &&
    preview.aspirationId === aspiration.id
  const specs = useMemo(
    () => performanceSummary(car, engine, transmission, aspiration),
    [car, engine, transmission, aspiration],
  )

  const stopPreview = () => {
    audio.stopPreview()
    audio.stop()
    setPreview({ engineId: null, aspirationId: null, active: false })
  }

  const selectCar = (nextCar) => {
    stopPreview()
    setCarId(nextCar.id)
    const nextEngineId = nextCar.engines.includes(engineId) ? engineId : nextCar.defaultEngine
    setEngineId(nextEngineId)
    setAspirationId(defaultAspirationForEngine(getEngine(nextEngineId)).id)
    if (nextCar.id !== car.id) {
      setTransmissionId(nextCar.defaultTransmission)
    }
  }

  const selectEngine = (nextEngineId) => {
    stopPreview()
    setEngineId(nextEngineId)
    setAspirationId(defaultAspirationForEngine(getEngine(nextEngineId)).id)
  }

  const selectAspiration = (nextAspirationId) => {
    stopPreview()
    setAspirationId(nextAspirationId)
  }

  useEffect(() => () => audio.stopPreview(), [audio])

  const togglePreview = () => {
    if (previewing) {
      stopPreview()
    } else {
      const ok = audio.preview(engine, aspiration)
      setPreview({ engineId: engine.id, aspirationId: aspiration.id, active: ok })
    }
  }

  const start = () => {
    audio.stopPreview()
    onStart(car, engine, transmission, aspiration, tyre, suspension, routeDirection, soundBank)
  }

  return (
    <div className="select-screen">
      <div className="glow glow-a" aria-hidden="true" />
      <div className="glow glow-b" aria-hidden="true" />

      <header className="site-nav">
        <div className="brand">
          <span className="brand-mark">
            <Gauge size={18} />
          </span>
          <span className="brand-text">
            METRO<span>CAB</span>
          </span>
          <span className="brand-tag">DRIVER SIM</span>
        </div>
        <div className="nav-actions">
          <span className="nav-note">Malaysia PLUS highway · Johor Bahru to Bukit Kayu Hitam</span>
          <button
            type="button"
            className="icon-button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            title={muted ? 'Unmute sound' : 'Mute sound'}
          >
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
        </div>
      </header>

      <main className="select-main">
        <div className="select-column">
          <section className="hero">
            <span className="eyebrow">
              <span className="pulse-dot" />
              TAXI DRIVER SIMULATOR
            </span>
            <h1>
              Take the wheel.
              <br />
              <span className="accent-text">Pick up the city.</span>
            </h1>
            <p className="hero-copy">
              Drive the North–South Expressway from Johor Bahru to Bukit Kayu Hitam,
              or take the southbound route. The whole 800 km route is bundled locally;
              roadside scenery streams around your car. The original two-city taxi
              world remains available as a separate mode.
            </p>
            <div className="hero-stats">
              <div>
                <strong>{CARS.length}</strong>
                <span>Cars</span>
              </div>
              <div>
                <strong>{Object.keys(ENGINES).length}</strong>
                <span>Engines</span>
              </div>
              <div>
                <strong>{Object.keys(ASPIRATIONS).length}</strong>
                <span>Aspiration</span>
              </div>
              <div>
                <strong>{Object.keys(TRANSMISSIONS).length}</strong>
                <span>Gearboxes</span>
              </div>
            </div>
          </section>

          <section className="section">
            <div className="section-head">
              <span className="step">01</span>
              <h2>Choose your fleet car</h2>
              <span className="section-hint">Tap a card to select</span>
            </div>

            <div className="car-grid">
              {CARS.map((candidate) => {
                const active = candidate.id === car.id
                return (
                  <button
                    key={candidate.id}
                    type="button"
                    className={`car-card ${active ? 'is-active' : ''}`}
                    style={{
                      '--car-color': candidate.color,
                      '--car-accent': candidate.accent,
                    }}
                    onClick={() => selectCar(candidate)}
                    aria-pressed={active}
                  >
                    <div className="car-card-top">
                      <span className="car-class">{candidate.className}</span>
                      <span className="car-selected">
                        {active ? 'SELECTED' : 'SELECT'}
                        <ChevronRight size={13} />
                      </span>
                    </div>

                    <div className="car-card-visual">
                      <CarSilhouette car={candidate} />
                      <img
                        className="car-card-photo"
                        src={`/images/cars/${candidate.id}.png`}
                        alt=""
                        loading="lazy"
                        draggable={false}
                        onError={(event) => {
                          event.currentTarget.style.display = 'none'
                          event.currentTarget.parentElement?.classList.add('is-fallback')
                        }}
                      />
                    </div>

                    <div className="car-card-name">{candidate.name}</div>
                    <p className="car-tagline">{candidate.tagline}</p>

                    <div className="car-card-specs">
                      <span>{candidate.mass.toLocaleString('en-US')} kg</span>
                      <span>{candidate.drivetrain}</span>
                      <span>{candidate.seats} seats</span>
                      <span>{candidate.fuelCapacity} {candidate.electric ? 'kWh' : 'L tank'}</span>
                    </div>
                  </button>
                )
              })}
            </div>
          </section>

          <p className="footnote">
            Engine sound combines Web Audio synthesis with CC0 sample loops.
          </p>
        </div>

        <aside className="configurator">
          <div className="config-summary" ref={summaryRef} style={{ '--car-color': car.color }}>
            <div className="summary-top">
              <span className="summary-label">YOUR CAR</span>
              <span className="summary-class">{car.className}</span>
            </div>
            <CarPreview3D key={car.id} car={car} />
            <div className="summary-name">{car.name}</div>
            <div className="summary-line">
              {!car.electric && aspiration.shortName} {engine.name} · {transmission.shortName} · {tyre.shortName} · {car.drivetrain}
            </div>
            {car.modelCredit && <div className="summary-credit">{car.modelCredit}</div>}
          </div>

          <section className="config-section">
            <div className="config-head">
              <span className="step">02</span>
              <h3>Engine</h3>
              <span className="config-hint">{car.engines.length} available</span>
            </div>

            <div className="engine-list">
              {car.engines.map((id) => {
                const option = ENGINES[id]
                const active = option.id === engine.id
                return (
                  <button
                    key={option.id}
                    type="button"
                    className={`engine-option ${active ? 'is-active' : ''}`}
                    onClick={() => selectEngine(option.id)}
                    aria-pressed={active}
                  >
                    <span className="engine-badge">{option.badge}</span>
                    <span className="engine-copy">
                      <strong>{option.name}</strong>
                      <small>
                        {peakPowerHp(option, aspiration)} hp ·{' '}
                        {peakTorqueNm(option, aspiration)} Nm ·{' '}
                        {option.redline.toLocaleString('en-US')} rpm
                      </small>
                      <small className="engine-fuel">
                        {option.electric ? 'Regenerative braking' : `est. ${estimatedFuelConsumption(option).toFixed(1)} L/100 km`}
                      </small>
                    </span>
                    <span className="radio" />
                  </button>
                )
              })}
            </div>

            <p className="engine-note">{engine.character}</p>

            <button
              type="button"
              className={`preview-button ${previewing ? 'is-live' : ''}`}
              onClick={togglePreview}
            >
              <Music2 size={16} />
              {previewing ? 'Stop preview' : car.electric ? 'Preview electric motor' : 'Rev engine preview'}
              {previewing && <span className="preview-bars" aria-hidden="true"><i /><i /><i /></span>}
            </button>
          </section>

          {!car.electric && <section className="config-section">
            <div className="config-head">
              <span className="step">03</span>
              <h3>Aspiration</h3>
              <span className="config-hint">{aspiration.badge}</span>
            </div>

            <div className="aspiration-grid">
              {Object.values(ASPIRATIONS).map((option) => {
                const active = option.id === aspiration.id
                return (
                  <button
                    key={option.id}
                    type="button"
                    className={`aspiration-option ${active ? 'is-active' : ''}`}
                    onClick={() => selectAspiration(option.id)}
                    aria-pressed={active}
                    title={option.description}
                  >
                    <span className="aspiration-badge">{option.badge}</span>
                    <strong>{option.shortName}</strong>
                  </button>
                )
              })}
            </div>
            <p className="transmission-note">
              {aspiration.description}
              {aspiration.id !== factoryAspiration.id
                ? ` Factory tune for this engine is ${factoryAspiration.shortName}.`
                : ' Factory tune for this engine.'}
            </p>
          </section>}

          <section className="config-section">
            <div className="config-head">
              <span className="step">04</span>
              <h3>Transmission</h3>
              <span className="config-hint">{car.transmissions.length} available</span>
            </div>

            <div className="transmission-toggle">
              {car.transmissions.map((id) => {
                const option = getTransmission(id)
                const active = option.id === transmission.id
                return (
                  <button
                    key={option.id}
                    type="button"
                    className={`transmission-option ${active ? 'is-active' : ''}`}
                    onClick={() => setTransmissionId(option.id)}
                    aria-pressed={active}
                  >
                    <strong>{option.shortName}</strong>
                    <small>{car.electric ? '1 fixed ratio' : `${option.gearRatios.length} gears`}</small>
                  </button>
                )
              })}
            </div>
            <p className="transmission-note">{transmission.description}</p>
          </section>

          <section className="config-section">
            <div className="config-head">
              <span className="step">05</span>
              <h3>Tyres</h3>
              <span className="config-hint">{tyre.badge}</span>
            </div>

            <div className="aspiration-grid">
              {TYRE_ORDER.map((id) => {
                const option = TYRES[id]
                const active = option.id === tyre.id
                return (
                  <button
                    key={option.id}
                    type="button"
                    className={`aspiration-option ${active ? 'is-active' : ''}`}
                    onClick={() => setTyreId(option.id)}
                    aria-pressed={active}
                    title={option.description}
                  >
                    <span className="aspiration-badge">{option.badge}</span>
                    <strong>{option.shortName}</strong>
                  </button>
                )
              })}
            </div>
            <p className="transmission-note">
              {tyre.description} Grip {Math.round(tyre.grip * 100)}% · wear rate {tyre.wearRate.toFixed(1)}×.
            </p>
          </section>

          <section className="config-section">
            <div className="config-head">
              <span className="step">06</span>
              <h3>Suspension &amp; absorbers</h3>
              <span className="config-hint">CUSTOM TUNE</span>
            </div>
            <div className="suspension-presets">
              {Object.entries(SUSPENSION_PRESETS).map(([id, preset]) => (
                <button key={id} type="button"
                  className={Math.abs(suspension.spring - preset.spring) < 0.01 &&
                    Math.abs(suspension.damper - preset.damper) < 0.01 ? 'is-active' : ''}
                  onClick={() => setSuspension(preset)}>
                  {preset.name}
                </button>
              ))}
            </div>
            <label className="suspension-slider">
              <span>Spring stiffness <strong>{Math.round(suspension.spring * 100)}%</strong></span>
              <input type="range" min="0" max="100" value={Math.round(suspension.spring * 100)}
                onChange={(event) => setSuspension((value) => ({ ...value, spring: Number(event.target.value) / 100 }))} />
            </label>
            <label className="suspension-slider">
              <span>Absorber damping <strong>{Math.round(suspension.damper * 100)}%</strong></span>
              <input type="range" min="0" max="100" value={Math.round(suspension.damper * 100)}
                onChange={(event) => setSuspension((value) => ({ ...value, damper: Number(event.target.value) / 100 }))} />
            </label>
            <p className="transmission-note">
              Softer springs absorb rough roads; stiffer springs sharpen turn-in.
              More damping settles pitch and roll faster.
            </p>
          </section>

          <div className="start-panel">
            {!car.electric && <div className="sound-choice" role="group" aria-label="Engine sound pack">
              <span>ENGINE SOUND</span>
              {[
                ['recorded', 'Recorded CC0', 'New multi-layer car recordings'],
                ['classic', 'Classic', 'Original engine loops and synthesis'],
              ].map(([id, title, subtitle]) => <button key={id} type="button"
                className={soundBank === id ? 'is-active' : ''}
                onClick={() => { setSoundBank(id); audio.setSoundBank(id) }}
                aria-pressed={soundBank === id}>
                <strong>{title}</strong><small>{subtitle}</small>
              </button>)}
            </div>}
            <div className="route-choice" role="group" aria-label="Choose map">
              {[
                ['north', 'PLUS Northbound', 'Johor Bahru → Bukit Kayu Hitam'],
                ['south', 'PLUS Southbound', 'Bukit Kayu Hitam → Johor Bahru'],
                ['karak', 'E8 · KL–Karak · Online', 'Gombak → Karak'],
                ['lpt', 'E8 · LPT1 · Online', 'Karak → Kuantan'],
                ['city', 'Original City Shift', 'Free roam + taxi dispatch'],
              ].map(([id, title, subtitle]) => <button key={id} type="button"
                className={routeDirection === id ? 'is-active' : ''}
                onClick={() => setRouteDirection(id)} aria-pressed={routeDirection === id}>
                <strong>{title}</strong><small>{subtitle}</small>
              </button>)}
            </div>
            <div className="session-brief">
              <span className="session-brief-badge">{routeDirection === 'city' ? 'CITY SHIFT' : 'LONG DRIVE'}</span>
              <strong>{routeDirection === 'city' ? 'Free roam + taxi dispatch' : routeDirection === 'karak' ? 'KL–Karak' : routeDirection === 'lpt' ? 'East Coast Expressway' : 'North–South Expressway'}</strong>
              <small>
                {routeDirection === 'city' ? 'Drive the original two-city world and accept fares anywhere.'
                  : ['karak', 'lpt'].includes(routeDirection) ? 'Approximate driving corridor via OSRM · © OpenStreetMap contributors · AWS terrain'
                  : 'Real route geometry, towns and elevation. Jump to a town on the map, then enjoy the drive.'}
              </small>
            </div>

            <dl className="final-specs">
              <div>
                <dt>Power</dt>
                <dd>
                  {specs.powerHp}
                  <small>hp</small>
                </dd>
              </div>
              <div>
                <dt>0–100</dt>
                <dd>
                  {specs.zeroTo100 ? specs.zeroTo100.toFixed(1) : '—'}
                  <small>s</small>
                </dd>
              </div>
              <div>
                <dt>Top speed</dt>
                <dd>
                  {specs.topSpeedKmh}
                  <small>km/h</small>
                </dd>
              </div>
            </dl>

            <button type="button" className="start-button" onClick={start}>
              <Play size={20} fill="currentColor" />
              {routeDirection === 'city' ? 'Enter the city' : 'Start the journey'}
              <ChevronRight size={20} />
            </button>
            <p className="start-hint">
              {routeDirection === 'city' ? 'Accept jobs on the dispatch phone · ' : ''}WASD or arrow keys · Click or drag pedals on any device
            </p>
          </div>
        </aside>
      </main>
    </div>
  )
}
