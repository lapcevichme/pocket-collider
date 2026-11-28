// 6-hour Android 60fps spike system:
// - 12 dynamic bodies from seed_graph.json covering all 7 shapes and diverse colors
// - Sprite tint via sprite.color + glow.png backdrop
// - 12 x Text2D code + name labels
// - Per-frame Path2D arc rebuild (toggleable 60Hz / 30Hz for cut-line benchmarking)
// - device.motion zero-g drift + overheat shake + Camera2D shake

import { PHYSICS_CONSTANTS } from '../domain/constants'
import type { ElementDef, ElementShape, SeedGraphData } from '../domain/types'
import { CameraShakeController, clampBodyToChamber } from './chamber'
import { MotionController } from './motion'
import type { ChamberBounds, ColliderBody, FontSet, SpriteAtlas } from './types'

const ALL_SHAPES: readonly ElementShape[] = [
  'orb',
  'hex',
  'crystal',
  'ring',
  'star',
  'core',
  'wave',
]

const ARC_SEGMENTS = 16

function buildArcPoints(radius: number, startAngle: number, endAngle: number): [number, number][] {
  const pts: [number, number][] = []
  const span = endAngle - startAngle
  for (let i = 0; i <= ARC_SEGMENTS; i++) {
    const a = startAngle + (span * i) / ARC_SEGMENTS
    pts.push([Math.cos(a) * radius, Math.sin(a) * radius])
  }
  return pts
}

export function selectSpikeElements(seed: SeedGraphData, count: number): ElementDef[] {
  const all = Object.values(seed.elements)
  if (all.length === 0) {
    return []
  }

  const picked: ElementDef[] = []
  const usedIds = new Set<string>()

  // First ensure every shape is represented.
  for (const shape of ALL_SHAPES) {
    const match = all.find((el) => el.shape === shape && !usedIds.has(el.id))
    if (match) {
      picked.push(match)
      usedIds.add(match.id)
    }
  }

  // Fill remaining slots with distinct elements (preferring starters and varied colors).
  for (const id of seed.starters) {
    if (picked.length >= count) break
    const el = seed.elements[id]
    if (el && !usedIds.has(el.id)) {
      picked.push(el)
      usedIds.add(el.id)
    }
  }

  for (const el of all) {
    if (picked.length >= count) break
    if (!usedIds.has(el.id)) {
      picked.push(el)
      usedIds.add(el.id)
    }
  }

  return picked.slice(0, count)
}

export interface ColliderSpikeOptions {
  seed: SeedGraphData
  atlas: SpriteAtlas
  fonts: FontSet
  bounds: ChamberBounds
  motion: MotionController
}

export class ColliderSpikeSystem extends System<'spike', Scene2D> {
  private seed!: SeedGraphData
  private atlas!: SpriteAtlas
  private fonts!: FontSet
  private bounds!: ChamberBounds
  private motion!: MotionController

  private bodies: ColliderBody[] = []
  private shake!: CameraShakeController
  private pathHz: 60 | 30 = 60
  private pathAccumSec = 0

  private fpsFrames = 0
  private fpsAccumSec = 0
  private currentFps = 60

  private readonly hudFps = signal('FPS: -- | 12 bodies | Path2D: 60Hz')
  private readonly hudPathLabel = signal('Path: 60Hz')

  onAttach(opts?: ColliderSpikeOptions): void {
    if (!opts) {
      throw new Error('ColliderSpikeSystem requires options')
    }
    this.seed = opts.seed
    this.atlas = opts.atlas
    this.fonts = opts.fonts
    this.bounds = opts.bounds
    this.motion = opts.motion
    this.shake = new CameraShakeController(0)

    this.spawnTestBodies()
    this.attachHud()
    this.attachTouchImpulse()
  }

  private spawnTestBodies(): void {
    const elements = selectSpikeElements(
      this.seed,
      PHYSICS_CONSTANTS.MAX_ACTIVE_OBJECTS,
    )

    const cols = 3
    const rows = Math.ceil(elements.length / cols)
    const spanX = this.bounds.width * 0.68
    const spanY = this.bounds.height * 0.62
    const centerY = (this.bounds.top + this.bounds.bottom) * 0.5

    elements.forEach((el, idx) => {
      const col = idx % cols
      const row = Math.floor(idx / cols)
      const x = cols > 1 ? -spanX * 0.5 + (spanX * col) / (cols - 1) : 0
      const y =
        rows > 1
          ? centerY + spanY * 0.5 - (spanY * row) / (rows - 1)
          : centerY

      const radius = Math.max(16, Math.min(34, el.radius))
      const glowSprite = new Sprite({
        texture: this.atlas.glow,
        size: [radius * 3.1, radius * 3.1],
        color: el.color_secondary,
        opacity: 0.48,
        z: 0,
      })

      const shapeSprite = new Sprite({
        texture: this.atlas.shapes[el.shape],
        size: [radius * 2.1, radius * 2.1],
        color: el.color_primary,
        z: 1,
      })

      const codeLabel = new Text2D({
        font: this.fonts.bold,
        text: el.code,
        fontSize: 13,
        color: '#FFFFFF',
        outline: { width: 0.14, color: '#0F172A' },
        z: 2,
      })

      const nameLabel = new Text2D({
        font: this.fonts.regular,
        text: el.name,
        fontSize: 11,
        color: '#E2E8F0',
        outline: { width: 0.12, color: '#020617' },
        position: [0, -(radius + 13)],
        z: 2,
      })

      const initialPhase = idx * 0.55
      const arcPath = Path2D.line(
        buildArcPoints(radius + 6, initialPhase, initialPhase + Math.PI * 1.15),
        {
          width: 2.5,
          units: 'px',
          color: el.color_secondary,
          cap: 'round',
          z: 3,
        },
      )

      // Shape2D must always be attached strictly before Physics2D.
      const root = new Node2D({
        name: `spike_${el.id}`,
        position: [x, y],
      })
        .aspect(Shape2D, { circle: radius })
        .aspect(Physics2D, {
          motion: 'dynamic',
          bullet: true,
          mass: el.mass,
          gravityScale: el.gravity_scale,
          bounce: 0.78,
          friction: 0.12,
          linearDamping: 0.08,
          angularDamping: 0.15,
        })

      root.add(glowSprite, shapeSprite, codeLabel, nameLabel, arcPath)
      this.scene.add(root)

      const angle = (idx * 2.39996) % (Math.PI * 2)
      const speed = 180 + (idx % 4) * 55
      root.physics.velocity = [Math.cos(angle) * speed, Math.sin(angle) * speed]

      this.bodies.push({
        element: el,
        root,
        glowSprite,
        shapeSprite,
        codeLabel,
        nameLabel,
        arcPath,
        arcPhase: initialPhase,
        arcDirection: idx % 2 === 0 ? 1 : -1,
      })
    })
  }

  private attachHud(): void {
    const fpsBadge = UIText(() => this.hudFps.value)
      .named('spike_fps')
      .style({
        fontSize: 13,
        color: '#E2E8F0',
        backgroundColor: '#0F172ACC',
        padding: 8,
        borderRadius: 10,
      })

    const topBar = UIWidget(fpsBadge).style({
      left: 16,
      top: 40,
    })

    const shakeBtn = UIButton(UIText('Shake').style({ fontSize: 13, color: '#FFFFFF' }))
      .named('btn_shake')
      .style({
        backgroundColor: '#2563EB',
        padding: 10,
        borderRadius: 10,
      })
      .onClick(() => this.triggerTestShake())

    const zeroGBtn = UIButton(UIText('Zero-G').style({ fontSize: 13, color: '#FFFFFF' }))
      .named('btn_zerog')
      .style({
        backgroundColor: '#0F766E',
        padding: 10,
        borderRadius: 10,
      })
      .onClick(() => {
        this.motion.recenter()
        device.vibrate('light')
      })

    const pathBtn = UIButton(
      UIText(() => this.hudPathLabel.value).style({ fontSize: 13, color: '#FFFFFF' }),
    )
      .named('btn_path_hz')
      .style({
        backgroundColor: '#475569',
        padding: 10,
        borderRadius: 10,
      })
      .onClick(() => {
        this.pathHz = this.pathHz === 60 ? 30 : 60
        this.hudPathLabel.value = `Path: ${this.pathHz}Hz`
        this.refreshHudText()
      })

    const bottomBar = UIWidget(
      UIRow(shakeBtn, zeroGBtn, pathBtn).style({ gap: 10 }),
    ).style({
      left: 16,
      bottom: 24,
    })

    this.scene.widgets.append(topBar, bottomBar)
  }

  private attachTouchImpulse(): void {
    this.scene.addEventListener('touchstart', (ev) => {
      const wx = ev.worldX
      const wy = ev.worldY
      for (const body of this.bodies) {
        const pos = body.root.position
        const dx = pos.x - wx
        const dy = pos.y - wy
        const dist = Math.sqrt(dx * dx + dy * dy)
        if (dist < 140 && dist > 1) {
          const strength = (1 - dist / 140) * 420
          body.root.physics.applyImpulse([(dx / dist) * strength, (dy / dist) * strength])
        }
      }
    })
  }

  private triggerTestShake(): void {
    this.shake.trigger(12, 0.32)
    device.vibrate('medium')
    for (let i = 0; i < this.bodies.length; i++) {
      const body = this.bodies[i]
      const angle = i * 1.1 + 0.4
      body.root.physics.applyImpulse([Math.cos(angle) * 280, Math.sin(angle) * 280])
    }
  }

  private refreshHudText(): void {
    const motionTag = this.motion.isAvailable() ? 'motion:on' : 'motion:sim'
    this.hudFps.value = `FPS: ${this.currentFps} | ${this.bodies.length} bodies | Path2D: ${this.pathHz}Hz | ${motionTag}`
  }

  update(dt: number): void {
    // 1. Update gravity from device.motion (with zero-g calibration and 0.15g drift)
    Physics2D.gravity = this.motion.getGravityWorld()

    // 2. Overheat shake detection (600ms cooldown)
    if (this.motion.detectOverheatShake(dt)) {
      this.triggerTestShake()
    }

    // 3. Clamp every body inside chamber bounds
    for (const body of this.bodies) {
      clampBodyToChamber(body.root, body.element.radius, this.bounds)
    }

    // 4. Dynamic Path2D update at 60Hz (or 30Hz cut-line mode)
    this.pathAccumSec += dt
    const pathInterval = 1 / this.pathHz
    if (this.pathAccumSec >= pathInterval) {
      const stepDt = this.pathAccumSec
      this.pathAccumSec = 0
      for (const body of this.bodies) {
        body.arcPhase += stepDt * 2.4 * body.arcDirection
        const r = Math.max(16, Math.min(34, body.element.radius)) + 6
        body.arcPath.points = buildArcPoints(r, body.arcPhase, body.arcPhase + Math.PI * 1.15)
      }
    }

    // 5. Camera2D shake update
    this.shake.update(this.scene.camera, dt)

    // 6. FPS counter (0.5s window)
    this.fpsFrames += 1
    this.fpsAccumSec += dt
    if (this.fpsAccumSec >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccumSec)
      this.fpsFrames = 0
      this.fpsAccumSec = 0
      this.refreshHudText()
    }
  }
}
