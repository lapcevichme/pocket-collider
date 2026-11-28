// Pocket Collider — Entry Point (Participant A: LeCodes Runtime).
// Note: All LeCodes SDK APIs are import-free globals. No top-level await.

import { PHYSICS_CONSTANTS } from './src/domain/constants'
import type { SeedGraphData } from './src/domain/types'
import { AudioManager } from './src/runtime/audio'
import { computeChamberBounds, createChamberWalls } from './src/runtime/chamber'
import { ColliderGameSystem } from './src/runtime/colliderGame'
import { MotionController } from './src/runtime/motion'
import type { FontSet, SpriteAtlas } from './src/runtime/types'

const interFamily = font('inter')

async function preloadAtlas(): Promise<SpriteAtlas> {
  const [orb, hex, crystal, ring, star, core, wave, glow, bgChamber] = await Promise.all([
    Texture2D.load(asset('./assets/sprites/shape_orb.png')),
    Texture2D.load(asset('./assets/sprites/shape_hex.png')),
    Texture2D.load(asset('./assets/sprites/shape_crystal.png')),
    Texture2D.load(asset('./assets/sprites/shape_ring.png')),
    Texture2D.load(asset('./assets/sprites/shape_star.png')),
    Texture2D.load(asset('./assets/sprites/shape_core.png')),
    Texture2D.load(asset('./assets/sprites/shape_wave.png')),
    Texture2D.load(asset('./assets/sprites/glow.png')),
    Texture2D.load(asset('./assets/sprites/bg_chamber.png')),
  ])

  return {
    shapes: { orb, hex, crystal, ring, star, core, wave },
    glow,
    bgChamber,
  }
}

async function preloadFonts(): Promise<FontSet> {
  const [regular, bold] = await Promise.all([
    Font2D.load(interFamily, { weight: 400 }),
    Font2D.load(interFamily, { weight: 700 }),
  ])
  return { regular, bold }
}

async function main(): Promise<void> {
  Physics2D.configure({
    gravity: [0, -PHYSICS_CONSTANTS.BASE_DRIFT_G * 980],
    subSteps: PHYSICS_CONSTANTS.PHYSICS_SUB_STEPS,
  })

  const scene = new Scene2D({
    background: '#070B14',
    filter: 'linear',
  })

  // Preload all 9 sprites + fonts + seed_graph.json before opening the scene.
  // First Texture2D.load also warms up the 2D engine on Android.
  const [atlas, fonts] = await Promise.all([preloadAtlas(), preloadFonts()])
  const seed = asset('./data/seed_graph.json') as unknown as SeedGraphData

  const bounds = computeChamberBounds(device.width, device.height)

  const bgSprite = new Sprite({
    texture: atlas.bgChamber,
    size: [device.width || 420, device.height || 920],
    position: [0, 0],
    renderPriority: 0,
  })
  bgSprite.z = -10
  scene.add(bgSprite)

  device.addEventListener('resize', (w, h) => {
    if (w > 0 && h > 0) {
      bgSprite.size = [w, h]
    }
  })

  createChamberWalls(scene, bounds)

  const motion = new MotionController()
  await motion.start()

  const audio = new AudioManager()
  audio.startAmbient()

  app.addEventListener('pause', () => {
    motion.stop()
    audio.onAppPause()
  })
  app.addEventListener('resume', () => {
    void motion.start()
    audio.onAppResume()
  })

  scene.system(ColliderGameSystem, {
    seed,
    atlas,
    fonts,
    bounds,
    motion,
    audio,
  })

  scene.open()
}

void main()
