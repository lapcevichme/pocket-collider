// device.motion controller with zero-g calibration, 0.15g base drift, and overheat shake detection.

import { PHYSICS_CONSTANTS } from '../domain/constants'
import type { MotionCalibration } from './types'

const EARTH_GRAVITY_PX = 980
const OVERHEAT_JERK_THRESHOLD = 0.65
const MPS2_PER_G = 9.80665

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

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
  private loggedCalibration = false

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
    this.hasPrev = false
    this.calibration.calibrated = false
    if (device.motion.enabled) {
      device.motion.stop()
    }
  }

  private readSafeGravity(): { x: number; y: number } | null {
    const g = device.motion.gravity
    if (!g || !Number.isFinite(g.x) || !Number.isFinite(g.y)) {
      return null
    }
    const z = Number.isFinite(g.z) ? g.z : 0
    const mag = Math.hypot(g.x, g.y, z)
    if (mag > 2.5) {
      return { x: g.x / MPS2_PER_G, y: g.y / MPS2_PER_G }
    }
    return { x: g.x, y: g.y }
  }

  private tryCalibrate(): boolean {
    if (!device.motion.available || !device.motion.enabled) {
      return false
    }
    const raw = device.motion.gravity
    if (!raw || !Number.isFinite(raw.x) || !Number.isFinite(raw.y)) {
      return false
    }
    const rawZ = Number.isFinite(raw.z) ? raw.z : 0
    // Defer calibration while sensor still outputs (0,0,0) before the first hardware sample arrives.
    if (Math.hypot(raw.x, raw.y, rawZ) <= 0.05) {
      return false
    }
    const safe = this.readSafeGravity()
    if (!safe) {
      return false
    }
    this.calibration = {
      zeroX: safe.x,
      zeroY: safe.y,
      calibrated: true,
    }
    this.prevRawX = safe.x
    this.prevRawY = safe.y
    this.hasPrev = true
    this.ignoreShakeUntilMs = this.elapsedMs + 1000
    if (!this.loggedCalibration) {
      this.loggedCalibration = true
      console.log(
        `[DBG_MOTION] calibrated zero=(${safe.x.toFixed(3)},${safe.y.toFixed(3)}) raw=(${raw.x.toFixed(3)},${raw.y.toFixed(3)},${rawZ.toFixed(3)})`,
      )
    }
    return true
  }

  recenter(): void {
    this.prevRawX = 0
    this.prevRawY = 0
    this.hasPrev = false
    this.ignoreShakeUntilMs = this.elapsedMs + 1000
    if (!device.motion.available) {
      this.calibration = { zeroX: 0, zeroY: 0, calibrated: true }
      return
    }
    this.calibration = { zeroX: 0, zeroY: 0, calibrated: false }
    if (device.motion.enabled) {
      this.tryCalibrate()
    }
  }

  isAvailable(): boolean {
    return device.motion.available
  }

  getGravityWorld(): [number, number] {
    const baseDrift = PHYSICS_CONSTANTS.BASE_DRIFT_G * EARTH_GRAVITY_PX
    if (!device.motion.available || !device.motion.enabled) {
      return [0, -baseDrift]
    }

    const g = this.readSafeGravity()
    if (!g) {
      return [0, -baseDrift]
    }
    if (!this.calibration.calibrated && !this.tryCalibrate()) {
      return [0, -baseDrift]
    }

    const dx = clamp(g.x - this.calibration.zeroX, -1, 1)
    // device.motion.gravity.y points down in screen space; Scene2D world Y points up.
    const dy = clamp(-(g.y - this.calibration.zeroY), -1, 1)

    const gx = clamp(dx * baseDrift * 2.5, -360, 360)
    const gy = clamp(-baseDrift + dy * baseDrift * 2.5, -420, 320)
    return [gx, gy]
  }

  detectOverheatShake(dt: number): boolean {
    this.elapsedMs += dt * 1000
    if (!device.motion.available || !device.motion.enabled || !this.calibration.calibrated) {
      return false
    }

    const g = this.readSafeGravity()
    if (!g) {
      return false
    }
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
