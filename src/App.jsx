import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { SelectView } from './views/SelectView.jsx'
import { EngineAudio } from './engine/audio.js'
import './App.css'

const DriveView = lazy(() => import('./views/DriveView.jsx').then((module) => ({ default: module.DriveView })))
const HighwayDriveView = lazy(() => import('./views/HighwayDriveView.jsx').then((module) => ({ default: module.HighwayDriveView })))

function App() {
  const [audio] = useState(() => new EngineAudio())
  const [muted, setMuted] = useState(false)
  const [session, setSession] = useState(null)
  const [selection, setSelection] = useState(null)

  const toggleMute = useCallback(() => {
    setMuted((previous) => {
      const next = !previous
      audio.setMuted(next)
      return next
    })
  }, [audio])

  const startDrive = useCallback(
    (car, engine, transmission, aspiration, tyre, suspension, routeDirection, soundBank) => {
      audio.setMuted(muted)
      audio.setSoundBank(soundBank)
      setSelection({
        carId: car.id,
        engineId: engine.id,
        transmissionId: transmission.id,
        aspirationId: aspiration?.id,
        tyreId: tyre?.id,
        suspension: suspension ? { ...suspension } : undefined,
        routeDirection,
        soundBank,
      })
      setSession({ car, engine, transmission, aspiration, tyre, suspension, routeDirection })
    },
    [audio, muted],
  )

  const exitDrive = useCallback(() => {
    audio.stop()
    setSession(null)
  }, [audio])

  useEffect(() => () => audio.dispose(), [audio])

  return (
    <div className="app">
      {session ? (
        session.routeDirection === 'city' ? <Suspense fallback={<div className="app-loading" role="status">Opening the city…</div>}><DriveView
          session={session}
          audio={audio}
          muted={muted}
          onToggleMute={toggleMute}
          onExit={exitDrive}
        /></Suspense> : <Suspense fallback={<div className="app-loading" role="status">Opening the PLUS route…</div>}><HighwayDriveView
          session={session}
          audio={audio}
          muted={muted}
          onToggleMute={toggleMute}
          onExit={exitDrive}
        /></Suspense>
      ) : (
        <SelectView
          audio={audio}
          muted={muted}
          onToggleMute={toggleMute}
          onStart={startDrive}
          initialSelection={selection}
        />
      )}
    </div>
  )
}

export default App
