// Pocket Collider — Entry Point (Participant A: LeCodes Runtime).
// Note: All LeCodes SDK APIs are import-free globals. No top-level await.

import {
  API_DEFAULTS,
  createLeCodesTransport,
  generateClientId,
  PHYSICS_CONSTANTS,
  STORAGE_KEYS,
} from './src/domain/index'
import type { SeedGraphData } from './src/domain/types'
import { AudioManager } from './src/runtime/audio'
import { computeChamberBounds } from './src/runtime/chamber'
import { ColliderGameSystem } from './src/runtime/colliderGame'
import { MotionController } from './src/runtime/motion'
import { TE_LAYOUT, TE_THEME } from './src/runtime/theme'
import type { FontSet, SpriteAtlas } from './src/runtime/types'

const BACKEND_API_URL: string | null = 'https://collider-api-production.up.railway.app/api/v1'
const interFamily = font('inter')

function loadOrCreateClientId(): string {
  try {
    const existing = localStorage.getItem(STORAGE_KEYS.CLIENT_ID)
    if (existing && existing.trim().length > 0) {
      return existing
    }
  } catch {
    // Ignore storage read errors
  }
  const created = generateClientId()
  try {
    localStorage.setItem(STORAGE_KEYS.CLIENT_ID, created)
  } catch {
    // Ignore storage write errors
  }
  return created
}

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
  try {
    app.setOrientation('portrait')
  } catch {
    // Ignore on hosts without orientation lock support
  }
  try {
    app.setKeepAwake(true)
  } catch {
    // Ignore on hosts without keep-awake support
  }

  Physics2D.configure({
    gravity: [0, -PHYSICS_CONSTANTS.BASE_DRIFT_G * 980],
    subSteps: PHYSICS_CONSTANTS.PHYSICS_SUB_STEPS,
  })

  theme({
    'comfort-top': TE_LAYOUT.comfortTop,
    'comfort-bottom': TE_LAYOUT.comfortBottom,
    'comfort-left': TE_LAYOUT.comfortSide,
    'comfort-right': TE_LAYOUT.comfortSide,
    bg: TE_THEME.bg.scene,
    surface: TE_THEME.bg.surface,
    border: TE_THEME.border.hairline,
    text: TE_THEME.text.primary,
    textMuted: TE_THEME.text.secondary,
    accent: TE_THEME.accent.signal,
  })

  const scene = new Scene2D({
    background: TE_THEME.bg.scene,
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

  const clientId = loadOrCreateClientId()
  const transport = BACKEND_API_URL
    ? createLeCodesTransport({
        baseUrl: BACKEND_API_URL,
        clientId,
        timeoutMs: API_DEFAULTS.TIMEOUT_MS,
      })
    : null

  const motion = new MotionController()
  await motion.start().catch(() => false)

  const audio = new AudioManager()
  let sceneOpened = false

  // Start ambient audio and mark sceneOpened strictly inside scene.onOpen to avoid early onPause SIGSEGV race.
  scene.onOpen(() => {
    sceneOpened = true
    if (device.width > 0 && device.height > 0) {
      bgSprite.size = [device.width, device.height]
    }
    try {
      audio.startAmbient()
    } catch {
      // Ignore audio startup failures on headless/paused hosts
    }
  })

  app.addEventListener('pause', () => {
    if (!sceneOpened) return
    try {
      motion.stop()
    } catch {
      // Guard native motion pause race on Android
    }
    try {
      audio.onAppPause()
    } catch {
      // Guard native audio pause race on Android
    }
  })
  app.addEventListener('resume', () => {
    if (!sceneOpened) return
    try {
      void motion.start().catch(() => false)
    } catch {
      // Ignore motion restart failures
    }
    try {
      audio.onAppResume()
    } catch {
      // Ignore audio resume failures
    }
  })

  scene.system(ColliderGameSystem, {
    seed,
    atlas,
    fonts,
    bounds,
    motion,
    audio,
    transport,
  })

  scene.open()
}

void main()
