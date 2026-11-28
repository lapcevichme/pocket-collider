// Runtime-only types for Pocket Collider (Scene2D, Physics2D, Path2D, Text2D).

import type { ElementDef, ElementShape } from '../domain/types'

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
}

export interface ColliderBody {
  element: ElementDef
  root: Node2D
  glowSprite: Sprite
  shapeSprite: Sprite
  codeLabel: Text2D
  nameLabel: Text2D
  arcPath: Path2D
  arcPhase: number
  arcDirection: number
}

export interface MotionCalibration {
  zeroX: number
  zeroY: number
  calibrated: boolean
}

export interface SpikeMetrics {
  fps: number
  bodyCount: number
  pathHz: 60 | 30
  shakeActive: boolean
  motionAvailable: boolean
}
