import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FreeRoamVehiclePhysics } from '../engine/freeRoamPhysics.js'
import { InputController } from '../engine/input.js'
import { interpolateTelemetry } from '../engine/renderTelemetry.js'

const UI_REFRESH = 0.1

export function useDrivingSession({
  car, engine, transmission, aspiration, tyre, suspension, sceneRef, audio, onToggleMute, world,
}) {
  const physics = useMemo(
    () => {
      const vehicle = new FreeRoamVehiclePhysics({ car, engine, transmission, aspiration, tyre, suspension, world })
      vehicle.setIgnition(false)
      return vehicle
    },
    [car, engine, transmission, aspiration, tyre, suspension, world],
  )
  const input = useMemo(() => new InputController(), [])

  const [telemetry, setTelemetry] = useState(() => physics.snapshot())
  const [paused, setPaused] = useState(false)
  const ignitionLabel = { off: 'Power on', powered: 'Hold to start',
    cranking: 'Keep holding…', running: 'Switch off' }[telemetry.ignitionStage]
  const [ignitionSweep, setIgnitionSweep] = useState(0)
  const [notice, setNotice] = useState(null)
  const [shiftPulse, setShiftPulse] = useState(0)
  const [resetCount, setResetCount] = useState(0)
  const pausedRef = useRef(false)
  const noticeTimer = useRef(null)
  const fuelStarvedRef = useRef(false)
  const renderSnapshotsRef = useRef(null)
  if (renderSnapshotsRef.current == null) {
    const initial = physics.snapshot()
    renderSnapshotsRef.current = { previous: initial, current: initial }
  }

  const notify = useCallback((message, tone = 'info') => {
    window.clearTimeout(noticeTimer.current)
    setNotice({ message, tone, id: Date.now() })
    noticeTimer.current = window.setTimeout(() => setNotice(null), 2400)
  }, [])

  const requestShift = useCallback(
    (direction) => {
      const result = direction === 'up' ? physics.shiftUp() : physics.shiftDown()
      if (result.ok) {
        setShiftPulse((value) => value + 1)
        setTelemetry(physics.snapshot())
      } else {
        notify(result.message, 'warn')
      }
    },
    [physics, notify],
  )

  const requestRange = useCallback((range) => {
    const result = physics.selectRange(range)
    if (result.ok) {
      setShiftPulse((value) => value + 1)
      setTelemetry(physics.snapshot())
      notify(result.message, 'info')
    } else {
      notify(result.message, 'warn')
    }
  }, [physics, notify])

  const setDriveMode = useCallback((mode) => {
    if (physics.setDriveMode(mode)) {
      setTelemetry(physics.snapshot())
      notify(`${mode.toUpperCase()} mode`, 'info')
    }
  }, [physics, notify])

  const startSprint = useCallback(() => {
    physics.sprint.arm()
    setTelemetry(physics.snapshot())
  }, [physics])

  const resetSprint = useCallback(() => {
    physics.sprint.reset()
    setTelemetry(physics.snapshot())
  }, [physics])

  const configurePilot = useCallback((action) => {
    const message = physics.pilot?.configure(action, physics)
    if (message) notify(message, 'warn')
    setTelemetry(physics.snapshot())
  }, [physics, notify])

  const toggleAbs = useCallback(() => {
    physics.setAbs(!physics.absEnabled)
    setTelemetry(physics.snapshot())
    notify(physics.absEnabled ? 'ABS on' : 'ABS off — wheels can lock', physics.absEnabled ? 'info' : 'warn')
  }, [physics, notify])

  const toggleTractionControl = useCallback(() => {
    physics.setTractionControl(!physics.tractionControl)
    setTelemetry(physics.snapshot())
    notify(physics.tractionControl ? 'Traction control on' : 'TSC OFF — wheelspin possible',
      physics.tractionControl ? 'info' : 'warn')
  }, [physics, notify])

  const tuneSuspension = useCallback((suspension) => {
    physics.setSuspension(suspension)
    setTelemetry(physics.snapshot())
  }, [physics])

  const toggleGearboxMode = useCallback(() => {
    if (physics.setGearboxMode(physics.gearboxMode === 'D' ? 'M' : 'D')) {
      setTelemetry(physics.snapshot())
      notify(physics.gearboxMode === 'D' ? 'Drive mode — automatic shifting' : 'Manual shift mode', 'info')
    }
  }, [physics, notify])

  const heldBy = useRef(null)
  const releaseIgnition = useCallback((source) => {
    if (source != null && heldBy.current !== source) return
    heldBy.current = null
    if (physics.releaseIgnition()) {
      audio?.stop()
      setTelemetry(physics.snapshot())
    }
  }, [physics, audio])

  const togglePause = useCallback(() => {
    releaseIgnition()
    setPaused((value) => !value)
  }, [releaseIgnition])

  const toggleIgnition = useCallback((source) => {
    if (pausedRef.current || heldBy.current !== null) return
    heldBy.current = source
    const previous = physics.ignitionStage
    const stage = physics.pressIgnition()
    if (stage === 'running' && engine.electric) {
      audio?.start(engine, aspiration)
      setIgnitionSweep(value => value + 1)
      notify('Electric drive ready', 'info')
    } else if (stage === 'powered') {
      if (previous === 'powered') notify(engine.electric ? 'Charge before starting' : 'Refuel before starting', 'warn')
      else {
        audio?.powerOn()
        setIgnitionSweep((value) => value + 1)
      }
    } else if (stage === 'cranking') {
      audio?.startIgnition(engine, aspiration)
    } else {
      audio?.stop()
      notify('Ignition off', 'warn')
    }
    setTelemetry(physics.snapshot())
  }, [physics, audio, engine, aspiration, notify])

  const ignitionControls = {
    onPointerDown(event) {
      if (event.button !== 0) return
      event.currentTarget.setPointerCapture(event.pointerId)
      toggleIgnition(event.pointerId)
    },
    onPointerUp: event => releaseIgnition(event.pointerId),
    onPointerCancel: event => releaseIgnition(event.pointerId),
    onLostPointerCapture: event => releaseIgnition(event.pointerId),
    onContextMenu: event => event.preventDefault(),
    onKeyDown(event) {
      if (!['Enter', 'Space'].includes(event.code)) return
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) toggleIgnition(event.code)
    },
    onKeyUp: event => releaseIgnition(event.code),
    onBlur: () => {
      if (['Enter', 'Space'].includes(heldBy.current)) releaseIgnition()
    },
  }

  const refuel = useCallback(() => {
    const before = physics.fuel ?? 0
    const fuel = physics.refuel()
    setTelemetry(physics.snapshot())
    notify(
      physics.car.electric ? `Battery charged to ${fuel.toFixed(0)} kWh` :
        fuel > before + 0.01 ? `Refuelled to ${fuel.toFixed(1)} L` : 'Fuel tank is already full',
      fuel > before + 0.01 ? 'info' : 'warn',
    )
  }, [physics, notify])

  const teleport = useCallback((point) => {
    if (!point) return
    const snapshot = physics.teleport(point.x, point.z, point.heading)
    renderSnapshotsRef.current = { previous: snapshot, current: snapshot }
    input.clear()
    setTelemetry(snapshot)
    setPaused(false)
    notify(`Teleported to ${point.name ?? 'location'}`, 'info')
  }, [physics, input, notify])

  const repair = useCallback(() => {
    releaseIgnition()
    input.clear()
    const snapshot = physics.repairHere()
    renderSnapshotsRef.current = { previous: snapshot, current: snapshot }
    setTelemetry(snapshot)
    setPaused(false)
    notify('Repaired and back on the road', 'info')
  }, [physics, input, releaseIgnition, notify])

  const reset = useCallback(() => {
    heldBy.current = null
    const stage = physics.ignitionStage
    if (stage === 'cranking') audio?.stop()
    physics.reset()
    if (stage !== 'running') physics.setIgnition(false)
    if (stage === 'powered') physics.pressIgnition()
    input.clear()
    const snapshot = physics.snapshot()
    renderSnapshotsRef.current = { previous: snapshot, current: snapshot }
    setTelemetry(snapshot)
    setResetCount((count) => count + 1)
    setPaused(false)
    notify('Run reset', 'info')
  }, [physics, input, notify, audio])

  const setTouch = useCallback(
    (control, active) => {
      input.setTouch(control, active)
    },
    [input],
  )

  // Keep pause state available to the animation loop without re-subscribing.
  useEffect(() => {
    pausedRef.current = paused
    audio?.setPaused(paused)
    if (paused) input.clear()
  }, [paused, audio, input])

  // Route exhaust pops to the scene so a visible flame leaves the tailpipes.
  useEffect(() => {
    if (!audio?.setPopListener) return undefined
    audio.setPopListener((intensity) => sceneRef.current?.spawnExhaustFire?.(intensity))
    return () => audio.setPopListener(null)
  }, [audio, sceneRef])

  // Wire one-shot keyboard actions.
  useEffect(() => {
    input.attach(window, {
      onPause: togglePause,
      onReset: reset,
      onMute: () => onToggleMute?.(),
      onShift: requestShift,
      onGearboxMode: toggleGearboxMode,
      onRange: requestRange,
      onDriveMode: setDriveMode,
      onTractionControl: toggleTractionControl,
      onIgnition: () => toggleIgnition('KeyI'),
      onIgnitionRelease: () => releaseIgnition('KeyI'),
      onRefuel: refuel,
    })
    return () => input.detach()
  }, [input, togglePause, reset, onToggleMute, requestShift, toggleGearboxMode, requestRange, setDriveMode, toggleTractionControl, toggleIgnition, releaseIgnition, refuel])

  // A browser visibility change should release controls and mute audio, not
  // open the in-game pause menu over the steering wheel.
  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden) {
        releaseIgnition()
        input.clear()
      }
      audio?.setPaused(document.hidden || pausedRef.current)
    }
    document.addEventListener('visibilitychange', handleVisibility)
    const blur = () => releaseIgnition()
    window.addEventListener('blur', blur)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('blur', blur)
    }
  }, [audio, input, releaseIgnition])

  useEffect(() => {
    audio?.stop()
    return () => audio?.stop()
  }, [physics, audio])

  useEffect(() => () => window.clearTimeout(noticeTimer.current), [])

  // Main simulation loop.
  useEffect(() => {
    let frame = 0
    let last = performance.now()
    let uiClock = 0
    let audioClock = 0
    let accumulator = 0
    const FIXED_STEP = 1 / 120

    const tick = (now) => {
      frame = requestAnimationFrame(tick)
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
      last = now
      if (pausedRef.current || document.hidden) { accumulator = 0; audioClock = 0; return }

      // Fixed 120 Hz vehicle steps keep steering and collision behavior stable
      // on both 60 Hz and 120 Hz displays. Bound catch-up work after stalls.
      accumulator = Math.min(accumulator + dt, FIXED_STEP * 6)
      let shiftEvent = null
      while (accumulator >= FIXED_STEP) {
        const previous = renderSnapshotsRef.current.current
        const stage = physics.ignitionStage
        const controls = input.update(FIXED_STEP)
        controls.ignitionHeld = heldBy.current !== null
        const current = physics.update(FIXED_STEP, controls)
        if (stage === 'powered' && current.ignitionStage === 'cranking') {
          audio?.startIgnition(engine, aspiration)
          setTelemetry(current)
        }
        if (current.crashes > previous.crashes) {
          audio?.playCrash(current.impact)
          notify(current.crashKind + ' · ' + Math.round(current.damage * 100) + '% damage', 'warn')
        } else if (previous.assist !== 'off' && current.assist === 'off') {
          notify('Driver assist disengaged', 'info')
        }
        if (stage === 'cranking' && current.ignition) {
          audio?.start(engine, aspiration)
          setTelemetry(current)
          notify('Engine running', 'info')
        }
        renderSnapshotsRef.current = { previous, current }
        if (current.shiftEvent) shiftEvent = current.shiftEvent
        accumulator -= FIXED_STEP
      }
      const { previous, current: snapshot } = renderSnapshotsRef.current
      if (shiftEvent) setShiftPulse((value) => value + 1)
      if (snapshot.fuelStarved && !fuelStarvedRef.current) {
        fuelStarvedRef.current = true
        notify(engine.electric ? 'Battery empty · U to charge' : 'Out of fuel — press U to refuel', 'warn')
      } else if (!snapshot.fuelStarved) {
        fuelStarvedRef.current = false
      }

      // WebAudio smooths its own parameters. Updating at 30 Hz avoids dozens
      // of AudioParam calls on every 120 Hz render frame.
      audioClock += dt
      if (audioClock >= 1 / 30 || shiftEvent) {
        audio?.update({
          rpm: snapshot.rpm,
          throttle: snapshot.throttle,
          boost: snapshot.boost,
          limiter: snapshot.limiter,
          shiftEvent,
          speedKmh: snapshot.speedKmh,
          offRoad: snapshot.offRoad,
          gear: snapshot.gear,
          dt: audioClock,
        })
        audioClock = 0
      }
      sceneRef.current?.update(dt, interpolateTelemetry(previous, snapshot,
        accumulator / FIXED_STEP))

      uiClock += dt
      if (uiClock >= UI_REFRESH) {
        setTelemetry(snapshot)
        uiClock = 0
      }
    }

    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [physics, input, audio, sceneRef, notify, engine, aspiration])

  return {
    telemetry,
    paused,
    ignitionLabel,
    ignitionSweep,
    notice,
    shiftPulse,
    resetCount,
    togglePause,
    ignitionControls,
    refuel,
    teleport,
    reset, repair,
    setTouch,
    requestShift,
    requestRange,
    setDriveMode,
    configurePilot, toggleTractionControl, toggleAbs, startSprint, resetSprint,
    tuneSuspension,
    toggleGearboxMode,
  }
}
