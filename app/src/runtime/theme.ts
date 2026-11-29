// Pocket Collider Design System — Braun / Teenage Engineering Physical Hardware v2.
// Tactile matte anodized aluminum, enamel ceramic tokens, zero neon / zero AI-slop.
// Single source of truth for UI, chamber visuals, behavior auras, and collapse share card.

import type { ElementBehavior } from '../domain/types'

export const TE_THEME = {
  // Warm matte graphite aluminum & dark recessed obsidian glass (ZERO cold blue/slate)
  bg: {
    scene: '#121210',
    panel: '#141412',
    panelSubtle: '#161614',
    surface: '#1F1E1C',
    surfaceElevated: '#2A2926',
    modal: '#161614FA',
    track: '#2A2925',
    dockChip: '#1C1B19F2',
  },

  // Machined hairline hardware borders
  border: {
    hairline: '#3A3834',
    strong: '#4E4C46',
    chamberFrame: '#3E3C3799',
    signal: '#E84E24',
  },

  // Warm silkscreen ivory & titanium ink
  text: {
    primary: '#EDE8DC',
    secondary: '#A6A29A',
    muted: '#737069',
    onAccent: '#141412',
    onSignal: '#FFFAF4',
    outline: '#121210',
  },

  // Physical Dieter Rams / OP-1 enamel pigment accents (zero acid neon)
  accent: {
    signal: '#E84E24',     // Braun/TE vermilion: Vortex, active tab, Share card
    phosphor: '#4D9E7A',   // Matte sage-emerald: Resonance fill, completed protocol, gentle arc
    amber: '#D9A036',      // Warm ochre enamel: Collapse trigger, banners, artifact title
    danger: '#C85A54',     // Matte terracotta: unstable & overheat warning
  },

  // Restrained Path2D behavior field markers (matching physical pigment palette)
  behavior: {
    neutral: '#A6A29A48',
    gravity_well: '#7E6BB899',
    repel: '#E8734A99',
    orbit: '#4D9E7AAA',
    unstable: '#C85A54CC',
    chain_spark: '#D9A036DD',
    time_slow: '#4F95B8BB',
  } as Record<ElementBehavior, string>,

  // Crisp machined hardware radii (tactile keycaps, not bubbly AI cards)
  radius: {
    sm: 5,
    md: 8,
    lg: 10,
    modal: 14,
    pill: 999,
  },

  // Ultra-subtle optical reflection on matte glass (NO blurry neon glow)
  glowOpacity: 0.14,
} as const

/** Safe-area comfort knobs and mobile Android ergonomic geometry tokens. */
export const TE_LAYOUT = {
  comfortTop: 10,
  comfortBottom: 14,
  comfortSide: 12,
  minTouchHeight: 44,
  hudSideInset: 14,
} as const

type ModalTransitionSpec = Parameters<UIModal['transition']>[0]

type TactilePressedStyle = {
  opacity: number
  transform: string
  duration: number
  easing: string
}

const modalTransition: ModalTransitionSpec = {
  opacity: 0,
  transform: 'scale(0.94) translateY(16px)',
  duration: 260,
}

const sheetTransition: ModalTransitionSpec = {
  transform: 'translateY(460px)',
  duration: 260,
}

const pressed: TactilePressedStyle = {
  opacity: 0.82,
  transform: 'scale(0.97)',
  duration: 90,
  easing: 'outCubic',
}

/** Unified motion timings and native transition/press presets for V7 HUD, modals, and sheets. */
export const TE_MOTION = {
  modalTransition,
  sheetTransition,
  toastEnterMs: 240,
  toastNewDurationMs: 4800,
  toastRepeatDurationMs: 3800,
  bannerEnterMs: 220,
  bannerDurationMs: 3600,
  bannerImportantDurationMs: 4400,
  pressed,
} as const

/** Applies comfort-top / comfort-bottom clearance to centered UIModal styles. */
export function withModalSafeArea(
  style: UIModalStyle & {
    marginTop?: 'comfort-top' | 'safe-top' | number
    marginBottom?: 'comfort-bottom' | 'safe-bottom' | number
  },
): UIModalStyle {
  return {
    marginTop: 'comfort-top',
    marginBottom: 'comfort-bottom',
    ...style,
  } as UIModalStyle
}
