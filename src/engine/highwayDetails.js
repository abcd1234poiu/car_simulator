import * as THREE from 'three'

export function addExitSigns(group, world, origin, start, end) {
  for (const town of world.data.towns) {
    const distance = town.s - 500
    if (distance < start * world.data.step || distance >= end * world.data.step) continue
    const p = world.pointAtDistance(distance)
    const canvas = document.createElement('canvas')
    canvas.width = 768
    canvas.height = 288
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#006143'
    ctx.fillRect(0, 0, 768, 288)
    ctx.strokeStyle = 'white'
    ctx.lineWidth = 7
    ctx.strokeRect(10, 10, 748, 268)
    ctx.fillStyle = '#ffd65e'
    ctx.font = 'bold 48px sans-serif'
    ctx.fillText('KELUAR', 40, 82)
    ctx.fillStyle = 'white'
    ctx.fillText('500 m', 570, 82)
    ctx.font = 'bold 78px sans-serif'
    ctx.fillText(town.name, 40, 211, 685)
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    const board = new THREE.Mesh(new THREE.PlaneGeometry(8, 3), new THREE.MeshBasicMaterial({ map }))
    board.material.addEventListener('dispose', () => map.dispose())
    board.position.y = 4.8
    const sign = new THREE.Group()
    sign.add(board)
    for (const x of [-2.6, 2.6]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 4, 0.16),
        new THREE.MeshStandardMaterial({ color: 0x959ea2 }))
      post.position.set(x, 1.4, -0.1)
      sign.add(post)
    }
    sign.rotation.y = -p.heading
    sign.position.set(p.x - origin.x - 12 * Math.cos(p.heading), p.y,
      p.z - origin.z - 12 * Math.sin(p.heading))
    group.add(sign)
  }
}

export function rainField() {
  const vertices = new Float32Array(1400 * 6)
  for (let i = 0; i < vertices.length; i += 6) {
    vertices[i] = vertices[i + 3] = Math.random() * 36 - 18
    vertices[i + 1] = Math.random() * 16 - 6
    vertices[i + 4] = vertices[i + 1] - 0.33
    vertices[i + 2] = vertices[i + 5] = Math.random() * 36 - 18
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3))
  const rain = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
    color: 0xcbe3f1, transparent: true, opacity: 0.32, depthWrite: false,
  }))
  rain.visible = false
  rain.userData.advance = (dt, camera) => {
    rain.position.copy(camera.position)
    for (let i = 1; i < vertices.length; i += 6) {
      vertices[i] -= dt * 16
      if (vertices[i] < -6) vertices[i] += 16
      vertices[i + 3] = vertices[i] - 0.33
    }
    geometry.attributes.position.needsUpdate = true
  }
  return rain
}
