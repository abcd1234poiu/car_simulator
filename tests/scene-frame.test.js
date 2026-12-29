import test from 'node:test'
import assert from 'node:assert/strict'
import { drawSceneFrame } from '../src/engine/sceneFrame.js'

test('adaptive resolution and paused resize never leave a cleared frame', () => {
  const events = []
  const view = {
    canvas: { clientWidth: 900, clientHeight: 600 },
    pixelRatio: 1,
    camera: { updateProjectionMatrix() {} },
    renderer: {
      setDrawingBufferSize: (w, h, ratio) => events.push([w, h, ratio]),
      render: () => events.push('draw'),
    },
  }
  drawSceneFrame(view)
  drawSceneFrame(view, true)
  drawSceneFrame(view)
  view.pixelRatio = 0.8
  drawSceneFrame(view)
  view.canvas.clientWidth = 1200
  drawSceneFrame(view, true)
  view.canvas.clientWidth = 0
  drawSceneFrame(view, true)
  assert.equal(view.camera.aspect, 2)
  assert.deepEqual(events, [
    [900, 600, 1], 'draw', 'draw',
    [900, 600, 0.8], 'draw',
    [1200, 600, 0.8], 'draw',
  ])
})
