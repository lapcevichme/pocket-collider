// Controlled Collapse climax sequence (100% Resonance):
// - Procedural Path2D glass cracks spreading from the chamber rim toward the center
// - Implosion pulling all active bodies into the singularity core
// - Camera2D zoom-punch + flash + Super-Artifact birth + native share() postcard

import type { CollapseResult } from '../domain/types'
import { TE_THEME } from './theme'
import type { ChamberBounds, ColliderBody, SpriteAtlas } from './types'

const IMPLOSION_DURATION_SEC = 1.45
const FLASH_DURATION_SEC = 0.55

function buildCrackPoints(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  seed: number,
): [number, number][] {
  const pts: [number, number][] = [[startX, startY]]
  const steps = 6
  const dx = endX - startX
  const dy = endY - startY
  const len = Math.sqrt(dx * dx + dy * dy) || 1
  const nx = -dy / len
  const ny = dx / len

  for (let i = 1; i < steps; i++) {
    const t = i / steps
    const wave = Math.sin(seed * 3.7 + i * 2.1) * 18 * (1 - t * 0.4)
    pts.push([startX + dx * t + nx * wave, startY + dy * t + ny * wave])
  }
  pts.push([endX, endY])
  return pts
}

export class CollapseDirector {
  private active = false
  private phase: 'idle' | 'implosion' | 'flash' = 'idle'
  private elapsedSec = 0
  private cracks: Path2D[] = []
  private flashSprite: Sprite | null = null
  private pendingResult: CollapseResult | null = null

  private readonly scene: Scene2D
  private readonly bounds: ChamberBounds
  private readonly atlas: SpriteAtlas

  constructor(scene: Scene2D, bounds: ChamberBounds, atlas: SpriteAtlas) {
    this.scene = scene
    this.bounds = bounds
    this.atlas = atlas
  }

  isActive(): boolean {
    return this.active
  }

  start(
    result: CollapseResult,
    callbacks: {
      onShake: (intensity: number, durationSec: number) => void
      onVibrate: (style: 'heavy' | 'medium') => void
      onBoomSfx: () => void
    },
  ): void {
    if (this.active) return
    this.active = true
    this.phase = 'implosion'
    this.elapsedSec = 0
    this.pendingResult = result

    const cx = (this.bounds.left + this.bounds.right) * 0.5
    const cy = (this.bounds.top + this.bounds.bottom) * 0.5

    // Spawn 8 procedural glass cracks radiating from the chamber edges to the center.
    const rimPoints: Array<[number, number]> = [
      [this.bounds.left, this.bounds.top],
      [cx, this.bounds.top],
      [this.bounds.right, this.bounds.top],
      [this.bounds.right, cy],
      [this.bounds.right, this.bounds.bottom],
      [cx, this.bounds.bottom],
      [this.bounds.left, this.bounds.bottom],
      [this.bounds.left, cy],
    ]

    rimPoints.forEach(([rx, ry], idx) => {
      const crack = Path2D.line(buildCrackPoints(rx, ry, cx, cy, idx + 1), {
        width: idx % 2 === 0 ? 2.5 : 1.8,
        units: 'px',
        color: idx % 2 === 0 ? result.artifact.color_secondary : '#38BDF8DD',
        cap: 'round',
        join: 'round',
      })
      crack.z = 8
      this.scene.add(crack)
      this.cracks.push(crack)
    })

    callbacks.onShake(16, IMPLOSION_DURATION_SEC)
    callbacks.onVibrate('medium')
    callbacks.onBoomSfx()
  }

  update(
    dt: number,
    bodies: ColliderBody[],
    callbacks: {
      onVibrate: (style: 'heavy' | 'success') => void
      onDiscoverSfx: () => void
      onBoomSfx: () => void
      onComplete: (result: CollapseResult) => void
    },
  ): void {
    if (!this.active) return

    const cx = (this.bounds.left + this.bounds.right) * 0.5
    const cy = (this.bounds.top + this.bounds.bottom) * 0.5
    this.elapsedSec += dt

    if (this.phase === 'implosion') {
      const t = Math.min(1, this.elapsedSec / IMPLOSION_DURATION_SEC)
      this.scene.camera.zoom = 1 + t * 0.14

      // Pull every body rapidly into the chamber core.
      for (const body of bodies) {
        const phys = body.root.get(Physics2D)
        if (!phys) continue
        const pos = body.root.position
        const dx = cx - pos.x
        const dy = cy - pos.y
        const pull = 8 + t * 18
        phys.velocity = [dx * pull - dy * 3.5, dy * pull + dx * 3.5]
        phys.awake = true
        const shrink = Math.max(0.25, 1 - t * 0.72)
        body.shapeSprite.scale = [shrink, shrink]
        body.glowSprite.scale = [shrink, shrink]
        body.auraPath.scale = [shrink, shrink]
        body.codeLabel.scale = [shrink, shrink]
        body.nameLabel.scale = [shrink, shrink]
        body.nameLabel.position = [0, -(body.radius + 12) * shrink]
      }

      if (this.elapsedSec >= IMPLOSION_DURATION_SEC) {
        this.phase = 'flash'
        this.elapsedSec = 0

        const color = this.pendingResult?.artifact.color_primary ?? '#A855F7'
        this.flashSprite = new Sprite({
          texture: this.atlas.glow,
          size: [260, 260],
          color,
          opacity: 0.95,
          position: [cx, cy],
        })
        this.flashSprite.z = 9
        this.scene.add(this.flashSprite)

        this.scene.camera.zoom = 1.2
        callbacks.onVibrate('heavy')
        callbacks.onBoomSfx()
        callbacks.onDiscoverSfx()
      }
      return
    }

    if (this.phase === 'flash') {
      const t = Math.min(1, this.elapsedSec / FLASH_DURATION_SEC)
      this.scene.camera.zoom = 1.2 - t * 0.2
      if (this.flashSprite) {
        const sc = 1 + t * 2.8
        this.flashSprite.scale = [sc, sc]
        this.flashSprite.opacity = Math.max(0, 0.95 * (1 - t))
      }

      if (this.elapsedSec >= FLASH_DURATION_SEC) {
        const finished = this.pendingResult
        this.cleanup()
        if (finished) {
          callbacks.onVibrate('success')
          callbacks.onComplete(finished)
        }
      }
    }
  }

  cleanup(): void {
    for (const crack of this.cracks) {
      this.scene.remove(crack)
      crack.destroy()
    }
    this.cracks = []

    if (this.flashSprite) {
      this.scene.remove(this.flashSprite)
      this.flashSprite.destroy()
      this.flashSprite = null
    }

    this.scene.camera.zoom = 1
    this.active = false
    this.phase = 'idle'
    this.elapsedSec = 0
    this.pendingResult = null
  }
}

export async function shareCollapseCard(result: CollapseResult): Promise<boolean> {
  try {
    const card = new Canvas(720, 420)
    card.fillStyle = TE_THEME.bg.scene
    card.fillRect(0, 0, 720, 420)

    // Thin double technical instrument border
    card.strokeStyle = TE_THEME.border.strong
    card.lineWidth = 2
    card.strokeRect(14, 14, 692, 392)
    card.strokeStyle = result.artifact.color_primary
    card.lineWidth = 1.5
    card.strokeRect(22, 22, 676, 376)

    // Artifact enamel token badge
    card.fillStyle = result.artifact.color_primary
    card.beginPath()
    card.arc(135, 210, 68, 0, Math.PI * 2)
    card.fill()

    card.strokeStyle = TE_THEME.border.strong
    card.lineWidth = 2
    card.beginPath()
    card.arc(135, 210, 78, 0, Math.PI * 2)
    card.stroke()

    card.fillStyle = TE_THEME.text.onAccent
    card.font = 'bold 42px sans-serif'
    card.textAlign = 'center'
    card.textBaseline = 'middle'
    card.fillText(result.artifact.code, 135, 210)

    // Text column
    card.textAlign = 'left'
    card.fillStyle = TE_THEME.accent.phosphor
    card.font = 'bold 18px sans-serif'
    card.fillText('PC-04 // POCKET COLLIDER', 240, 96)

    card.fillStyle = TE_THEME.text.primary
    card.font = 'bold 34px sans-serif'
    card.fillText(result.artifact.name, 240, 152)

    card.fillStyle = TE_THEME.accent.amber
    card.font = 'bold 20px sans-serif'
    card.fillText(`ТИТУЛ · ${result.artifact.title.toUpperCase()}`, 240, 200)

    card.fillStyle = TE_THEME.text.secondary
    card.font = '18px sans-serif'
    card.fillText(result.artifact.flavor.slice(0, 46), 240, 248)

    card.fillStyle = TE_THEME.text.muted
    card.font = 'bold 18px sans-serif'
    card.fillText(
      `Открытий: ${result.totalDiscovered}   ·   Протокол: ${result.completedQuestsCount}/4`,
      240,
      328,
    )

    const file = await card.toFile('pocket-collider-artifact.png')
    share(file, result.shareText)
    console.log('[SHARE] ok')
    return true
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.log(`[SHARE] err=${message}`)
    return false
  }
}
