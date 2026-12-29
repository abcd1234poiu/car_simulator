// Resizing clears WebGL's drawing buffer, even for a same-size assignment.
// Always draw in the same task, including ResizeObserver callbacks while paused.
export function drawSceneFrame(view, resizeOnly = false) {
  const { canvas, camera, renderer, scene, pixelRatio } = view
  const parent = canvas.parentElement ?? canvas
  const width = parent.clientWidth
  const height = parent.clientHeight
  if (!width || !height) return
  if (width !== view.frameWidth || height !== view.frameHeight || pixelRatio !== view.frameRatio) {
    renderer.setDrawingBufferSize(width, height, pixelRatio)
    view.frameWidth = width
    view.frameHeight = height
    view.frameRatio = pixelRatio
    camera.aspect = width / height
    camera.updateProjectionMatrix()
  } else if (resizeOnly) return
  renderer.render(scene, camera)
}
