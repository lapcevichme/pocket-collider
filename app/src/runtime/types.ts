// Runtime-only types for Pocket Collider (Scene2D, Physics2D, Path2D, Text2D).

import type {
  Condition,
  ElementDef,
  ElementShape,
  PhysicsEvent,
  SynthesisResult,
} from '../domain/types'

export type ShapeTextureMap = Record<ElementShape, Texture2D>

export interface SpriteAtlas {
  shapes: ShapeTextureMap
  glow: Texture2D
  bgChamber: Texture2D
}

export interface FontSet {
  regular: Font2D
  bold: Font2D
}

export interface ChamberBounds {
  left: number
  right: number
  bottom: number
  top: number
  width: number
  height: number
  wallThickness: number
  innerBottomPad: number
  innerSidePad: number
  innerTopPad: number
}

export interface ColliderBody {
  instanceId: number
  element: ElementDef
  radius: number
  root: Node2D
  glowSprite: Sprite
  shapeSprite: Sprite
  codeLabel: Text2D
  nameLabel: Text2D
  auraPath: Path2D
  bornAtMs: number
  lastTouchedAtMs: number
  inPlasma: boolean
  isDragging: boolean
  dragPointerId: number | null
  visualSpinDeg: number
  spinRateDegPerSec: number
  auraPhase: number
  // Behavior & quest tracking state
  orbitAnchorId: number | null
  orbitDurationSec: number
  orbitReported: boolean
  slowedDurationSec: number
  slowedReported: boolean
  unstableFuseSec: number
  unstableMaxFuseSec: number
  unstablePendingDetonateAtMs: number | null
  lastSparkMs: number
  sparkBoostedUntilMs: number
  sparkSourceElementId: string | null
  lastBounceBoostAtMs: number
}

export interface MotionCalibration {
  zeroX: number
  zeroY: number
  calibrated: boolean
}

export interface GentlePairState {
  key: string
  bodyAId: number
  bodyBId: number
  elapsedMs: number
  outOfZoneMs: number
  arcPath: Path2D | null
}

export interface PlasmaSynthesis {
  id: number
  bodyA: ColliderBody
  bodyB: ColliderBody
  condition: Condition
  x: number
  y: number
  elapsedMs: number
  resolved: SynthesisResult | null
  resolveDone: boolean
  ringPath: Path2D
  glowSprite: Sprite
  phase: number
  chainSparkSourceId: string | null
}

export interface SingularityState {
  pointerId: number
  worldX: number
  worldY: number
  heldMs: number
  active: boolean
  ringPath: Path2D | null
  phase: number
}

export interface VortexState {
  activeRemainingMs: number
  cooldownRemainingMs: number
  mergesInCycle: number
  bestPairKey: string | null
  bestPairAId: number | null
  bestPairBId: number | null
  bestPairContactMs: number
  ringPath: Path2D | null
  phase: number
}

export interface TransientEffect {
  node: Node2D
  remainingMs: number
  totalMs: number
  initialScale: number
  growToScale: number
}

export type PhysicsEventHandler = (event: PhysicsEvent) => void
