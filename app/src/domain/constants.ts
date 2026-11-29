// Shared domain constants for Pocket Collider.
// Pure TypeScript: zero external npm imports, zero LeCodes SDK globals, no top-level await.
// Keep synchronized with AGENTS.md, docs/SPEC.md, and docs/CONTRACTS.md.

export const STORAGE_KEYS = {
  PROGRESS: 'pocket_collider_v5:progress',
  CLIENT_ID: 'pocket_collider_v1:client_id',
  SETTINGS: 'pocket_collider_v1:settings',
} as const

export const API_DEFAULTS = {
  TIMEOUT_MS: 3800,
  JUDGE_TIMEOUT_MS: 3800,
  SCAN_TIMEOUT_MS: 9500,
  DEFAULT_LANG: 'ru',
} as const

export const PHYSICS_CONSTANTS = {
  // Flask limits and plasma synthesis guards
  MAX_ACTIVE_OBJECTS: 12,
  MAX_PARALLEL_PLASMAS: 2,
  NEWBORN_IMMUNITY_MS: 800,
  PLASMA_MIN_DURATION_MS: 450,

  // Touch drag ergonomics and finger singularity
  DRAG_OFFSET_Y_PX: 40,
  GRAB_HITBOX_SCALE: 1.45,
  SINGULARITY_DELAY_MIN_MS: 180,
  SINGULARITY_DELAY_MAX_MS: 200,
  SINGULARITY_DELAY_MS: 190,

  // Gentle synthesis mode
  GENTLE_HOLD_MS: 450,
  GENTLE_ARC_START_MS: 80,
  GENTLE_ZONE_MULTIPLIER: 1.25,
  GENTLE_HYSTERESIS_MS: 50,
  V_GENTLE: 220,

  // Impact synthesis mode and solver guards
  V_IMPACT: 600,
  V_MAX: 1500,
  AIM_ASSIST_DEG: 12,
  HIT_STOP_MS: 40,
  PHYSICS_SUB_STEPS: 4,

  // Centrifuge ("Vortex") burst mode
  CENTRIFUGE_BURST_MS: 3500,
  CENTRIFUGE_COOLDOWN_MS: 2000,
  CENTRIFUGE_MAX_MERGES_PER_CYCLE: 1,

  // Motion sensors, haptics, and audio pool limits
  BASE_DRIFT_G: 0.15,
  SHAKE_COOLDOWN_MS: 600,
  VIBRATE_COOLDOWN_MS: 80,
  SFX_POOL_SIZE: 5,
  SFX_COOLDOWN_MS: 130,

  // Element behavior parameters
  GRAVITY_WELL_RADIUS_PX: 220,
  REPEL_RADIUS_PX: 135,
  ORBIT_ANCHOR_SEARCH_RADIUS_PX: 320,
  TIME_SLOW_RADIUS_PX: 180,
  TIME_SLOW_SPEED_SCALE: 0.35,
  UNSTABLE_FUSE_MIN_MS: 4000,
  UNSTABLE_FUSE_MAX_MS: 6000,
  UNSTABLE_STAGGER_MS: 120,
  CHAIN_SPARK_TTL: 2,
  CHAIN_SPARK_BODY_COOLDOWN_MS: 1500,
} as const

export const RESONANCE_RULES = {
  MAX_RESONANCE: 100,

  // Quest triggers (physics state events)
  ORBIT_SUSTAINED_MIN_SEC: 2.0,
  ORBIT_SUSTAINED_DELTA: 12,

  UNSTABLE_SLOWED_MIN_SEC: 1.0,
  UNSTABLE_SLOWED_MAX_RADIUS_PX: 180,
  UNSTABLE_SLOWED_DELTA: 12,

  CHAIN_IMPACT_WINDOW_SEC: 2.0,
  CHAIN_IMPACT_DELTA: 15,

  CENTRIFUGE_MERGED_DELTA: 12,

  // Repeatable physics resonance events (with anti-spam cooldowns)
  CHAIN_REACTION_MIN_AFFECTED: 2,
  CHAIN_REACTION_DELTA: 5,
  CHAIN_REACTION_COOLDOWN_MS: 3000,

  OVERHEAT_SHAKE_DELTA: 3,
  OVERHEAT_SHAKE_COOLDOWN_MS: 4000,

  // Discovery resonance rewards
  DISCOVERY_NEW_DELTA: 10,
  DISCOVERY_FIRST_BONUS_DELTA: 5,
  DISCOVERY_REPEAT_DELTA: 2,
  DISCOVERY_FALLBACK_DELTA: 2,
  DISCOVERY_FALLBACK_REPEAT_DELTA: 1,

  // Mode diversity combo rewards
  MODE_COMBO_DELTA: 3,
  MODE_COMBO_STREAK3_DELTA: 5,
  MODE_COMBO_COOLDOWN_MS: 1500,
} as const

export const REACTOR_FEED = {
  MAX_CHARGES: 4,
  RECHARGE_MS: 1600,
  SYNTHESIS_REFUND: 1,
  VENT_REFUND: 1,
  MODE_COMBO_WINDOW_MS: 12000,
} as const

export const JUDGE_PATIENCE = {
  MAX_LAMPS: 3,
  STRIKE_PENALTY_DELTA: 5,
  THIRD_STRIKE_PENALTY_DELTA: 10,
  MAX_RECENT_VERDICTS: 5,
  MAX_RECENT_ORDERS: 10,
} as const

// Reference asset paths relative to app/ root (Section 6 of docs/CONTRACTS.md).
// Note: LeCodes asset() macro resolves static string literals at bundle time,
// so runtime code must pass literal strings directly to asset('./assets/...').
export const ASSET_PATHS = {
  shapes: {
    orb: 'assets/sprites/shape_orb.png',
    hex: 'assets/sprites/shape_hex.png',
    crystal: 'assets/sprites/shape_crystal.png',
    ring: 'assets/sprites/shape_ring.png',
    star: 'assets/sprites/shape_star.png',
    core: 'assets/sprites/shape_core.png',
    wave: 'assets/sprites/shape_wave.png',
  },
  glow: 'assets/sprites/glow.png',
  bgChamber: 'assets/sprites/bg_chamber.png',
  audio: {
    clink: 'assets/audio/clink.mp3',
    charge: 'assets/audio/charge.mp3',
    discover: 'assets/audio/discover.mp3',
    boom: 'assets/audio/boom.mp3',
    vortex: 'assets/audio/vortex.mp3',
    ambient: 'assets/audio/ambient.mp3',
  },
} as const
