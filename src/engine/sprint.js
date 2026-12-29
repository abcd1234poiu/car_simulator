// Fixed-step timing, independent of the dashboard refresh rate.
export class Sprint {
  constructor() {
    this.reset()
  }

  reset() {
    this.armed = false
    this.running = false
    this.seconds = 0
    this.metres = 0
    this.to100 = null
    this.to400 = null
    this.trapKmh = null
  }

  arm() {
    this.reset()
    this.armed = true
  }

  update(dt, before, after, driven) {
    // One explicit Start per run. Waiting at the line doesn't count.
    if (this.armed && before === 0 && after > 0 && driven) {
      this.armed = false
      this.running = true
    }
    if (after <= 0) this.running = false
    if (!this.running) return
    const target = 100 / 3.6
    if (this.to100 === null && before < target && after >= target) {
      this.to100 = this.seconds + dt * (target - before) / (after - before)
    }
    const travel = (before + after) * dt / 2
    if (this.to400 === null && this.metres + travel >= 400) {
      const fraction = (400 - this.metres) / travel
      this.to400 = this.seconds + dt * fraction
      this.trapKmh = (before + (after - before) * fraction) * 3.6
    }
    this.metres += travel
    this.seconds += dt
    if (this.to100 !== null && this.to400 !== null) this.running = false
  }
}
