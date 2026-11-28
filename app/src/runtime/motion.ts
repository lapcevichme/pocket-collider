// device.motion controller with zero-g calibration, 0.15g base drift, and overheat shake detection.

import { PHYSICS_CONSTANTS } from '../domain/constants'
import type { MotionCalibration } from './types'

const EARTH_GRAVITY_PX = 980
const OVERHEAT_JERK_THRESHOLD = 0.65

export class MotionController {
  private calibration: MotionCalibration = {
    zeroX: 0,
    zeroY: 0,
    calibrated: false,
  }
  private prevRawX = 0
  private prevRawY = 0
  private hasPrev = false
  private lastShakeMs = 0
  private elapsedMs = 0
  private ignoreShakeUntilMs = 1000

  async start(): Promise<boolean> {
    if (!device.motion.available) {
      return false
    }
    const ok = await device.motion.start({ interval: 1 / 60, frame: 'world' })
    if (ok) {
      this.recenter()
    }
    return ok
  }

  stop(): void {
    if (device.motion.enabled) {
      device.motion.stop()
    }
  }

  recenter(): void {
    if (!device.motion.available) {
      this.calibration = { zeroX: 0, zeroY: 0, calibrated: true }
      return
    }
    const g = device.motion.gravity
    this.calibration = {
      zeroX: g.x,
      zeroY: g.y,
      calibrated: true,
    }
    this.prevRawX = g.x
    this.prevRawY = g.y
    this.hasPrev = true
    this.ignoreShakeUntilMs = this.elapsedMs + 1000
  }

  isAvailable(): boolean {
    return device.motion.available
  }

  getGravityWorld(): [number, number] {
    const baseDrift = PHYSICS_CONSTANTS.BASE_DRIFT_G * EARTH_GRAVITY_PX
    if (!device.motion.available || !device.motion.enabled) {
      return [0, -baseDrift]
    }

    const g = device.motion.gravity
    if (!this.calibration.calibrated) {
      this.recenter()
    }

    const dx = g.x - this.calibration.zeroX
    // device.motion.gravity.y points down in screen space; Scene2D world Y points up.
    const dy = -(g.y - this.calibration.zeroY)

    return [dx * baseDrift * 3.5, (dy - 0.25) * baseDrift * 3.5]
  }

  detectOverheatShake(dt: number): boolean {
    this.elapsedMs += dt * 1000
    if (!device.motion.available || !device.motion.enabled) {
      return false
    }

    const g = device.motion.gravity
    if (!this.hasPrev) {
      this.prevRawX = g.x
      this.prevRawY = g.y
      this.hasPrev = true
      return false
    }

    const dx = g.x - this.prevRawX
    const dy = g.y - this.prevRawY
    this.prevRawX = g.x
    this.prevRawY = g.y

    const delta = Math.sqrt(dx * dx + dy * dy)
    if (
      this.elapsedMs >= this.ignoreShakeUntilMs &&
      delta >= OVERHEAT_JERK_THRESHOLD &&
      this.elapsedMs - this.lastShakeMs >= PHYSICS_CONSTANTS.SHAKE_COOLDOWN_MS
    ) {
      this.lastShakeMs = this.elapsedMs
      return true
    }
    return false
  }
}
