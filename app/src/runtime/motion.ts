// device.motion controller with zero-g calibration, 0.15g base drift, and fused attitude+gravity shake detection.

import { PHYSICS_CONSTANTS } from '../domain/constants'
import type { MotionCalibration } from './types'

const EARTH_GRAVITY_PX = 980
const MPS2_PER_G = 9.80665
const POST_CALIBRATION_IGNORE_MS = 600
const SHAKE_ENERGY_THRESHOLD = 0.52
const SHAKE_DECAY_RATE = 3.8
const ANGULAR_DEADZONE_RAD_S = 2.4
const GRAV_DEADZONE_G_S = 1.25
const REVERSAL_MIN_ANGULAR_RAD_S = 2.0
const REVERSAL_MIN_GRAV_G_S = 1.0
const REVERSAL_ENERGY_BONUS = 0.38

interface Vec3Sample {
  x: number
  y: number
  z: number
}

interface QuatSample {
  x: number
  y: number
  z: number
  w: number
}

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
  private prevRawZ = 0
  private prevDgX = 0
  private prevDgY = 0
  private prevDgZ = 0
  private prevGStep = 0
  private hasPrevGrav = false

  private prevQx = 0
  private prevQy = 0
  private prevQz = 0
  private prevQw = 1
  private prevDqX = 0
  private prevDqY = 0
  private prevDqZ = 0
  private prevQAngle = 0
  private hasPrevAttitude = false

  private shakeEnergy = 0
  private lastShakeMs = 0
  private elapsedMs = 0
  private ignoreShakeUntilMs = POST_CALIBRATION_IGNORE_MS
  private loggedCalibration = false

  private resetShakeTracking(): void {
    this.prevRawX = 0
    this.prevRawY = 0
    this.prevRawZ = 0
    this.prevDgX = 0
    this.prevDgY = 0
    this.prevDgZ = 0
    this.prevGStep = 0
    this.hasPrevGrav = false

    this.prevQx = 0
    this.prevQy = 0
    this.prevQz = 0
    this.prevQw = 1
    this.prevDqX = 0
    this.prevDqY = 0
    this.prevDqZ = 0
    this.prevQAngle = 0
    this.hasPrevAttitude = false

    this.shakeEnergy = 0
  }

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
    this.resetShakeTracking()
    this.calibration.calibrated = false
    if (device.motion.enabled) {
      device.motion.stop()
    }
  }

  private readSafeGravity(): Vec3Sample | null {
    const g = device.motion.gravity
    if (!g || !Number.isFinite(g.x) || !Number.isFinite(g.y)) {
      return null
    }
    const z = Number.isFinite(g.z) ? g.z : 0
    const mag = Math.hypot(g.x, g.y, z)
    if (mag > 2.5) {
      return { x: g.x / MPS2_PER_G, y: g.y / MPS2_PER_G, z: z / MPS2_PER_G }
    }
    return { x: g.x, y: g.y, z }
  }

  private readSafeAttitude(): QuatSample | null {
    const q = device.motion.attitude
    if (
      !q ||
      !Number.isFinite(q.x) ||
      !Number.isFinite(q.y) ||
      !Number.isFinite(q.z) ||
      !Number.isFinite(q.w)
    ) {
      return null
    }
    const len = Math.hypot(q.x, q.y, q.z, q.w)
    if (len < 0.5) {
      return null
    }
    return {
      x: q.x / len,
      y: q.y / len,
      z: q.z / len,
      w: q.w / len,
    }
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
    this.resetShakeTracking()
    this.prevRawX = safe.x
    this.prevRawY = safe.y
    this.prevRawZ = safe.z
    this.hasPrevGrav = true

    const att = this.readSafeAttitude()
    if (att) {
      this.prevQx = att.x
      this.prevQy = att.y
      this.prevQz = att.z
      this.prevQw = att.w
      this.hasPrevAttitude = true
    }

    this.ignoreShakeUntilMs = this.elapsedMs + POST_CALIBRATION_IGNORE_MS
    if (!this.loggedCalibration) {
      this.loggedCalibration = true
      console.log(
        `[DBG_MOTION] calibrated zero=(${safe.x.toFixed(3)},${safe.y.toFixed(3)}) raw=(${raw.x.toFixed(3)},${raw.y.toFixed(3)},${rawZ.toFixed(3)})`,
      )
    }
    return true
  }

  recenter(): void {
    this.resetShakeTracking()
    this.ignoreShakeUntilMs = this.elapsedMs + POST_CALIBRATION_IGNORE_MS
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
    const safeDt = Math.max(0.004, Math.min(0.1, dt))
    this.elapsedMs += safeDt * 1000
    this.shakeEnergy *= Math.exp(-safeDt * SHAKE_DECAY_RATE)

    if (!device.motion.available || !device.motion.enabled || !this.calibration.calibrated) {
      return false
    }

    let gravSpeed = 0
    let gravReversed = false
    const g = this.readSafeGravity()
    if (g) {
      if (!this.hasPrevGrav) {
        this.prevRawX = g.x
        this.prevRawY = g.y
        this.prevRawZ = g.z
        this.hasPrevGrav = true
      } else {
        const dgx = g.x - this.prevRawX
        const dgy = g.y - this.prevRawY
        const dgz = g.z - this.prevRawZ
        const gStep = Math.hypot(dgx, dgy, dgz)
        gravSpeed = gStep / safeDt

        if (this.prevGStep > 0.015 && gStep > 0.015) {
          const dotG = this.prevDgX * dgx + this.prevDgY * dgy + this.prevDgZ * dgz
          if (dotG < 0) {
            gravReversed = true
          }
        }

        this.prevRawX = g.x
        this.prevRawY = g.y
        this.prevRawZ = g.z
        if (gStep > 0.003) {
          this.prevDgX = dgx
          this.prevDgY = dgy
          this.prevDgZ = dgz
          this.prevGStep = gStep
        }
      }
    }

    let angularSpeed = 0
    let angularReversed = false
    const q = this.readSafeAttitude()
    if (q) {
      if (!this.hasPrevAttitude) {
        this.prevQx = q.x
        this.prevQy = q.y
        this.prevQz = q.z
        this.prevQw = q.w
        this.hasPrevAttitude = true
      } else {
        const rawDot = this.prevQx * q.x + this.prevQy * q.y + this.prevQz * q.z + this.prevQw * q.w
        const sign = rawDot < 0 ? -1 : 1
        const qx = q.x * sign
        const qy = q.y * sign
        const qz = q.z * sign
        const qw = q.w * sign

        const stepAngle = 2 * Math.acos(clamp(Math.abs(rawDot), 0, 1))
        angularSpeed = stepAngle / safeDt

        const dqx = qx - this.prevQx
        const dqy = qy - this.prevQy
        const dqz = qz - this.prevQz

        if (this.prevQAngle > 0.03 && stepAngle > 0.03) {
          const dotAng = this.prevDqX * dqx + this.prevDqY * dqy + this.prevDqZ * dqz
          if (dotAng < 0) {
            angularReversed = true
          }
        }

        this.prevQx = qx
        this.prevQy = qy
        this.prevQz = qz
        this.prevQw = qw
        if (stepAngle > 0.005) {
          this.prevDqX = dqx
          this.prevDqY = dqy
          this.prevDqZ = dqz
          this.prevQAngle = stepAngle
        }
      }
    }

    const excessAngular = Math.max(0, angularSpeed - ANGULAR_DEADZONE_RAD_S)
    const excessGrav = Math.max(0, gravSpeed - GRAV_DEADZONE_G_S)
    this.shakeEnergy += (excessAngular * 0.48 + excessGrav * 1.0) * safeDt

    if (
      (angularReversed || gravReversed) &&
      (angularSpeed >= REVERSAL_MIN_ANGULAR_RAD_S || gravSpeed >= REVERSAL_MIN_GRAV_G_S)
    ) {
      this.shakeEnergy += REVERSAL_ENERGY_BONUS
    }

    if (
      this.elapsedMs >= this.ignoreShakeUntilMs &&
      this.shakeEnergy >= SHAKE_ENERGY_THRESHOLD &&
      this.elapsedMs - this.lastShakeMs >= PHYSICS_CONSTANTS.SHAKE_COOLDOWN_MS
    ) {
      this.shakeEnergy = 0
      this.lastShakeMs = this.elapsedMs
      console.log(
        `[DBG_SHAKE] fired ang=${angularSpeed.toFixed(2)} grav=${gravSpeed.toFixed(2)}`,
      )
      return true
    }
    return false
  }
}
