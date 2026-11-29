// UIModal overlays for Pocket Collider V6 (Teenage Engineering / Braun hardware aesthetic):
// 1. Judge Verdict Modal (order prompt, submitted element, 0..100% score, patience lamps,
//    positive/negative resonance delta, stamp, verdict, penalty trigger, share())
// 2. Roguelike Mutator Picker Modal (Balatro-style 1-of-3 physical mutator cards after Collapse)

import {
  JUDGE_PATIENCE,
  truncateLabel,
  type ElementDef,
  type JudgeApiResponse,
  type JudgeReactionTag,
  type MutatorDef,
  type OrderDef,
  type OrderPenaltyResult,
  type PenaltyScenarioDef,
  type SeedGraphData,
} from '../domain/index'
import { TE_LAYOUT, TE_MOTION, TE_THEME, withModalSafeArea } from './theme'

export function formatMutatorTag(badge: string): string {
  const trimmed = badge.trim()
  const stripped = trimmed.replace(/^[^A-Za-zА-Яа-яЁё0-9]+/, '').trim()
  return stripped.length > 0 ? stripped : trimmed
}

export function formatPatienceLamps(
  patience: number,
  maxLamps: number = JUDGE_PATIENCE.MAX_LAMPS,
): string {
  const safeMax = Math.max(1, Math.round(maxLamps))
  const filled = Math.max(0, Math.min(safeMax, Math.round(patience)))
  return `${'●'.repeat(filled)}${'○'.repeat(safeMax - filled)}`
}

const REACTION_LABELS_RU: Record<JudgeReactionTag, string> = {
  genius: 'ГЕНИАЛЬНО',
  chaos: 'ХАОС-КЛАСС',
  meh: 'НУ ТАКОЕ',
  fail: 'ПРОВАЛ',
}

function getReactionColor(tag: JudgeReactionTag): string {
  if (tag === 'genius') return TE_THEME.accent.phosphor
  if (tag === 'chaos') return TE_THEME.accent.amber
  if (tag === 'fail') return TE_THEME.accent.danger
  return TE_THEME.text.secondary
}

function wrapTextLines(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/)
  const lines: string[] = []
  let current = ''

  for (const word of words) {
    if (!word) continue
    const candidate = current.length === 0 ? word : `${current} ${word}`
    if (candidate.length <= maxCharsPerLine) {
      current = candidate
    } else {
      if (current.length > 0) {
        lines.push(current)
        if (lines.length >= maxLines) {
          return lines
        }
      }
      current = word.slice(0, maxCharsPerLine)
    }
  }
  if (current.length > 0 && lines.length < maxLines) {
    lines.push(current)
  }
  return lines
}

export async function shareJudgeCard(
  order: OrderDef,
  element: ElementDef,
  result: JudgeApiResponse,
  attemptResult?: OrderPenaltyResult | null,
): Promise<boolean> {
  try {
    const tag = result.reaction_tag
    const stampLabel = REACTION_LABELS_RU[tag] ?? 'ВЕРДИКТ'
    const stampColor = getReactionColor(tag)
    const scorePct = Math.max(0, Math.min(100, Math.round(result.score)))

    const card = new Canvas(720, 420)
    card.fillStyle = TE_THEME.bg.scene
    card.fillRect(0, 0, 720, 420)

    // Machined double hardware bezel
    card.strokeStyle = TE_THEME.border.strong
    card.lineWidth = 2
    card.strokeRect(14, 14, 692, 392)
    card.strokeStyle = stampColor
    card.lineWidth = 1.5
    card.strokeRect(22, 22, 676, 376)

    // Left enamel element disc
    card.fillStyle = element.color_primary
    card.beginPath()
    card.arc(128, 196, 62, 0, Math.PI * 2)
    card.fill()

    card.strokeStyle = TE_THEME.border.strong
    card.lineWidth = 2
    card.beginPath()
    card.arc(128, 196, 72, 0, Math.PI * 2)
    card.stroke()

    card.fillStyle = TE_THEME.text.onAccent
    card.font = 'bold 38px sans-serif'
    card.textAlign = 'center'
    card.textBaseline = 'middle'
    card.fillText(element.code, 128, 196)

    card.fillStyle = TE_THEME.text.primary
    card.font = 'bold 20px sans-serif'
    card.fillText(truncateLabel(element.name, 18), 128, 296)

    // Right column: order + huge score + stamp + verdict
    card.textAlign = 'left'
    card.fillStyle = TE_THEME.accent.amber
    card.font = 'bold 17px sans-serif'
    card.fillText(`PC-04 // СУДЬЯ  ·  ${order.caller.slice(0, 26)}`, 230, 76)

    card.fillStyle = TE_THEME.text.secondary
    card.font = '18px sans-serif'
    card.fillText(order.shortPrompt.slice(0, 44), 230, 114)

    card.fillStyle = stampColor
    card.font = 'bold 58px sans-serif'
    card.fillText(`${scorePct}%`, 230, 178)

    card.fillStyle = stampColor
    card.font = 'bold 24px sans-serif'
    card.fillText(stampLabel, 405, 178)

    const verdictLines = wrapTextLines(result.verdict, 42, 4)
    card.fillStyle = TE_THEME.text.primary
    card.font = '18px sans-serif'
    verdictLines.forEach((line, idx) => {
      card.fillText(line, 230, 232 + idx * 24)
    })

    const isStrike = Boolean(attemptResult?.isStrike)
    const resonanceLine = isStrike && attemptResult
      ? `-${attemptResult.penaltyPercent}% РЕЗОНАНС   ·   POCKET COLLIDER V6`
      : `+${result.resonance_bonus}% РЕЗОНАНС   ·   POCKET COLLIDER V6`
    card.fillStyle = isStrike ? TE_THEME.accent.danger : TE_THEME.accent.phosphor
    card.font = 'bold 18px sans-serif'
    card.fillText(resonanceLine, 230, 358)

    const file = await card.toFile('pocket-collider-verdict.png')
    const shareText = `Pocket Collider — Заказ «${order.shortPrompt}»: сдал [${element.code}] ${element.name} → ${scorePct}% (${stampLabel})! «${result.verdict}»`
    share(file, shareText)
    console.log('[SHARE_JUDGE] ok')
    return true
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.log(`[SHARE_JUDGE] err=${message}`)
    return false
  }
}

export interface JudgeModalHandle {
  modal: UIModal
  openLoading: (order: OrderDef, element: ElementDef, patienceBefore?: number) => void
  setResult: (result: JudgeApiResponse, attemptResult?: OrderPenaltyResult | null) => void
  close: () => void
}

export function createJudgeModal(callbacks: {
  onNextOrder: () => void
  onRetryOrder?: () => void
  onAcceptPenalty?: (scenario: PenaltyScenarioDef) => void
  onShare: (
    order: OrderDef,
    element: ElementDef,
    result: JudgeApiResponse,
    attemptResult?: OrderPenaltyResult | null,
  ) => void
  onClose?: () => void
}): JudgeModalHandle {
  const orderSig = signal<OrderDef | null>(null)
  const elementSig = signal<ElementDef | null>(null)
  const resultSig = signal<JudgeApiResponse | null>(null)
  const attemptSig = signal<OrderPenaltyResult | null>(null)
  const patienceSig = signal<number>(JUDGE_PATIENCE.MAX_LAMPS)
  const loadingSig = signal(false)

  const headerText = () => {
    const o = orderSig.value
    return o ? `📻  ${o.caller.toUpperCase()}` : '📻  КВАНТОВЫЙ ЗАКАЗ'
  }

  const patienceText = () => {
    const p = patienceSig.value
    const lamps = formatPatienceLamps(p)
    return p <= 0 ? `${lamps} (0/3)` : `${lamps} (${p}/${JUDGE_PATIENCE.MAX_LAMPS})`
  }

  const patienceColor = () => {
    const p = patienceSig.value
    if (p <= 1) return TE_THEME.accent.danger
    if (p === 2) return TE_THEME.accent.amber
    return TE_THEME.accent.phosphor
  }

  const scoreText = () => {
    const r = resultSig.value
    return r ? `${Math.max(0, Math.min(100, Math.round(r.score)))}%` : '—'
  }

  const stampText = () => {
    const r = resultSig.value
    if (!r) return ''
    return REACTION_LABELS_RU[r.reaction_tag] ?? 'ВЕРДИКТ'
  }

  const stampColor = () => {
    const r = resultSig.value
    return r ? getReactionColor(r.reaction_tag) : TE_THEME.text.primary
  }

  const resonanceBadgeText = () => {
    const attempt = attemptSig.value
    if (attempt?.isStrike) {
      return `-${attempt.penaltyPercent}% РЕЗОНАНС`
    }
    const r = resultSig.value
    return r ? `+${r.resonance_bonus}% РЕЗОНАНС` : ''
  }

  const resonanceBadgeColor = () => {
    const attempt = attemptSig.value
    return attempt?.isStrike ? TE_THEME.accent.danger : TE_THEME.accent.phosphor
  }

  const strikeNoteText = () => {
    const attempt = attemptSig.value
    if (!attempt?.isStrike) return ''
    if (attempt.triggeredPenalty) {
      return `⚠ ТЕРПЕНИЕ 0/3 · ${attempt.triggeredPenalty.title.toUpperCase()}`
    }
    if (attempt.isRawStarter) {
      return '⚠ СЫРОЙ СТАРТЕР (-1 ЛАМПА ТЕРПЕНИЯ)'
    }
    if (attempt.isDuplicate) {
      return '⚠ ДУБЛЬ В ЗАКАЗЕ (-1 ЛАМПА ТЕРПЕНИЯ)'
    }
    return '⚠ ПРОВАЛ ЗАКАЗА (-1 ЛАМПА ТЕРПЕНИЯ)'
  }

  const primaryButtonText = () => {
    const attempt = attemptSig.value
    if (attempt?.triggeredPenalty) return 'ПРИНЯТЬ НАКАЗАНИЕ'
    if (attempt?.isStrike) return 'ПОПРОБОВАТЬ СНОВА'
    return 'СЛЕДУЮЩИЙ ЗАКАЗ'
  }

  const primaryButtonBg = () => {
    const attempt = attemptSig.value
    if (attempt?.triggeredPenalty) return TE_THEME.accent.danger
    if (attempt?.isStrike) return TE_THEME.accent.amber
    return TE_THEME.accent.phosphor
  }

  const primaryButtonTextColor = () => {
    const attempt = attemptSig.value
    return attempt?.triggeredPenalty ? TE_THEME.text.onSignal : TE_THEME.text.onAccent
  }

  const submittedPill = UIRow(
    UIBox(
      UIText(() => elementSig.value?.code ?? '?').style({
        fontSize: 13,
        fontWeight: 'bold',
        color: TE_THEME.text.onAccent,
      }),
    ).style({
      minWidth: 38,
      height: 38,
      paddingHorizontal: 6,
      backgroundColor: () => elementSig.value?.color_primary ?? TE_THEME.accent.amber,
      borderRadius: TE_THEME.radius.sm,
      flexShrink: 0,
    }),
    UIColumn(
      UIText(() => elementSig.value?.name ?? 'Элемент').style({
        fontSize: 13,
        fontWeight: 'bold',
        color: TE_THEME.text.primary,
        flexShrink: 1,
        minWidth: 0,
        textWrap: 'wrap',
      }),
      UIText(() => elementSig.value?.flavor ?? '').style({
        fontSize: 11,
        color: TE_THEME.text.secondary,
        flexShrink: 1,
        minWidth: 0,
        textWrap: 'wrap',
      }),
    ).style({
      gap: 2,
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
    }),
  ).style({
    gap: 10,
    alignItems: 'center',
    overflow: 'hidden',
    backgroundColor: TE_THEME.bg.surface,
    borderWidth: 1,
    borderColor: TE_THEME.border.hairline,
    borderRadius: TE_THEME.radius.md,
    padding: 10,
  })

  const loadingBox = UIColumn(
    UIText('СУДЬЯ ОЦЕНИВАЕТ...').style({
      fontSize: 15,
      fontWeight: 'bold',
      color: TE_THEME.accent.amber,
      textAlign: 'center',
      flexShrink: 1,
      minWidth: 0,
      textWrap: 'wrap',
    }),
    UIText('Сверяет реакцию с квантовым ГОСТом и здравым смыслом').style({
      fontSize: 11.5,
      color: TE_THEME.text.secondary,
      textAlign: 'center',
      flexShrink: 1,
      minWidth: 0,
      textWrap: 'wrap',
    }),
  ).style({
    display: () => (loadingSig.value ? 'flex' : 'none'),
    gap: 6,
    padding: 18,
    backgroundColor: TE_THEME.bg.surface,
    borderWidth: 1,
    borderColor: TE_THEME.border.strong,
    borderRadius: TE_THEME.radius.lg,
    alignItems: 'center',
    overflow: 'hidden',
  })

  const verdictCard = UIColumn(
    UIRow(
      UIText(scoreText).style({
        fontSize: 38,
        fontWeight: 'bold',
        color: stampColor,
        flexShrink: 0,
      }),
      UIColumn(
        UIText(stampText).style({
          fontSize: 13,
          fontWeight: 'bold',
          color: TE_THEME.text.onAccent,
          backgroundColor: stampColor,
          paddingHorizontal: 8,
          paddingVertical: 3,
          borderRadius: TE_THEME.radius.sm,
          flexShrink: 1,
          minWidth: 0,
          textWrap: 'wrap',
        }),
        UIText(resonanceBadgeText).style({
          fontSize: 11.5,
          fontWeight: 'bold',
          color: resonanceBadgeColor,
          flexShrink: 1,
          minWidth: 0,
          textWrap: 'wrap',
        }),
      ).style({
        gap: 4,
        alignItems: 'flex-start',
        flexShrink: 1,
        minWidth: 0,
      }),
    ).style({
      gap: 14,
      alignItems: 'center',
      justifyContent: 'space-between',
      minWidth: 0,
    }),
    UIText(strikeNoteText).style({
      display: () => (attemptSig.value?.isStrike ? 'flex' : 'none'),
      fontSize: 10.5,
      fontWeight: 'bold',
      color: () =>
        attemptSig.value?.triggeredPenalty ? TE_THEME.accent.danger : TE_THEME.accent.amber,
      flexShrink: 1,
      minWidth: 0,
      textWrap: 'wrap',
    }),
    UIText(() => {
      const r = resultSig.value
      return r ? `«${r.verdict}»` : ''
    }).style({
      fontSize: 13,
      color: TE_THEME.text.primary,
      flexShrink: 1,
      minWidth: 0,
      textWrap: 'wrap',
    }),
  ).style({
    display: () => (!loadingSig.value && resultSig.value !== null ? 'flex' : 'none'),
    gap: 8,
    overflow: 'hidden',
    backgroundColor: TE_THEME.bg.surface,
    borderWidth: 1.5,
    borderColor: () => (attemptSig.value?.isStrike ? TE_THEME.accent.danger : stampColor()),
    borderRadius: TE_THEME.radius.lg,
    padding: 14,
  })

  const shareBtn = UIButton(
    UIText('ПОДЕЛИТЬСЯ').style({
      fontSize: 11.5,
      fontWeight: 'bold',
      color: TE_THEME.text.onSignal,
      textWrap: 'nowrap',
    }),
  )
    .named('btn_judge_share')
    .style({
      backgroundColor: TE_THEME.accent.signal,
      minHeight: TE_LAYOUT.minTouchHeight,
      paddingHorizontal: 12,
      paddingVertical: 11,
      borderRadius: TE_THEME.radius.md,
      justifyContent: 'center',
      alignItems: 'center',
      flexShrink: 0,
      $pressed: TE_MOTION.pressed,
    })
    .onClick(() => {
      const order = orderSig.value
      const el = elementSig.value
      const res = resultSig.value
      if (order && el && res) {
        callbacks.onShare(order, el, res, attemptSig.value)
      }
    })

  const nextOrderBtn = UIButton(
    UIText(primaryButtonText).style({
      fontSize: 11.5,
      fontWeight: 'bold',
      color: primaryButtonTextColor,
      textWrap: 'nowrap',
    }),
  )
    .named('btn_judge_next')
    .style({
      backgroundColor: primaryButtonBg,
      minHeight: TE_LAYOUT.minTouchHeight,
      paddingHorizontal: 12,
      paddingVertical: 11,
      borderRadius: TE_THEME.radius.md,
      justifyContent: 'center',
      alignItems: 'center',
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      $pressed: TE_MOTION.pressed,
    })
    .onClick(() => {
      const attempt = attemptSig.value
      modal.hide()
      if (attempt?.triggeredPenalty) {
        callbacks.onAcceptPenalty?.(attempt.triggeredPenalty)
      } else if (attempt?.isStrike) {
        callbacks.onRetryOrder?.()
      } else {
        callbacks.onNextOrder()
      }
    })

  const actionRow = UIRow(shareBtn, nextOrderBtn).style({
    display: () => (!loadingSig.value && resultSig.value !== null ? 'flex' : 'none'),
    gap: 8,
  })

  const modal = UIModal(
    UIRow(
      UIText(headerText).style({
        fontSize: 11,
        fontWeight: 'bold',
        color: TE_THEME.accent.amber,
        flexGrow: 1,
        flexShrink: 1,
        minWidth: 0,
        textWrap: 'wrap',
      }),
      UIText(patienceText).style({
        fontSize: 10.5,
        fontWeight: 'bold',
        color: patienceColor,
        flexShrink: 0,
        textWrap: 'nowrap',
      }),
    ).style({
      gap: 8,
      alignItems: 'center',
      justifyContent: 'space-between',
    }),
    UIText(() => orderSig.value?.prompt ?? '').style({
      fontSize: 13,
      fontWeight: 'bold',
      color: TE_THEME.text.primary,
      flexShrink: 1,
      minWidth: 0,
      textWrap: 'wrap',
    }),
    submittedPill,
    loadingBox,
    verdictCard,
    actionRow,
  )
    .style(
      withModalSafeArea({
        left: 18,
        right: 18,
        maxHeight: '86%',
        padding: 16,
        gap: 10,
        borderRadius: TE_THEME.radius.modal,
        backgroundColor: TE_THEME.bg.modal,
        borderWidth: 1,
        borderColor: TE_THEME.border.strong,
      }),
    )
    .transition(TE_MOTION.modalTransition)
    .onDismiss(() => {
      if (loadingSig.value) return
      const attempt = attemptSig.value
      modal.hide()
      if (attempt?.triggeredPenalty) {
        callbacks.onAcceptPenalty?.(attempt.triggeredPenalty)
      } else {
        callbacks.onClose?.()
      }
    })

  return {
    modal,
    openLoading(order: OrderDef, element: ElementDef, patienceBefore = JUDGE_PATIENCE.MAX_LAMPS) {
      orderSig.value = order
      elementSig.value = element
      resultSig.value = null
      attemptSig.value = null
      patienceSig.value = patienceBefore
      loadingSig.value = true
      modal.dismissible(false)
      modal.show()
    },
    setResult(result: JudgeApiResponse, attemptResult?: OrderPenaltyResult | null) {
      resultSig.value = result
      attemptSig.value = attemptResult ?? null
      if (attemptResult) {
        patienceSig.value = attemptResult.patienceRemaining
      }
      loadingSig.value = false
      modal.dismissible(!attemptResult?.triggeredPenalty)
    },
    close() {
      loadingSig.value = false
      modal.dismissible(true)
      modal.hide()
    },
  }
}

export interface MutatorModalHandle {
  modal: UIModal
  open: (
    choices: ReadonlyArray<MutatorDef>,
    cycleNumber: number,
    discoveredIds?: ReadonlyArray<string>,
  ) => void
  close: () => void
}

export function createMutatorModal(callbacks: {
  seed: SeedGraphData
  onSelect: (mutator: MutatorDef) => void
  onSkip?: () => void
}): MutatorModalHandle {
  const choicesSig = signal<ReadonlyArray<MutatorDef>>([])
  const cycleSig = signal(1)
  const discoveredIdsSig = signal<ReadonlyArray<string>>([])

  const cardsColumn = UIColumn(() => {
    const unlockedSet = new Set(discoveredIdsSig.value)
    return choicesSig.value.map((mut) => {
      const unlockEl = callbacks.seed.elements[mut.unlockElementId]
      const alreadyUnlocked = unlockEl ? unlockedSet.has(unlockEl.id) : false
      const unlockRow = unlockEl
        ? UIRow(
            UIBox().style({
              width: 7,
              height: 7,
              borderRadius: TE_THEME.radius.pill,
              backgroundColor: unlockEl.color_primary,
              flexShrink: 0,
            }),
            UIText(
              alreadyUnlocked
                ? `✓ ${unlockEl.name} · уже открыт`
                : `+ [${unlockEl.code}] ${unlockEl.name}`,
            ).style({
              fontSize: 10.5,
              fontWeight: alreadyUnlocked ? 'normal' : 'bold',
              color: alreadyUnlocked ? TE_THEME.text.muted : TE_THEME.text.primary,
              flexGrow: 1,
              flexShrink: 1,
              minWidth: 0,
              lineClamp: 1,
              textOverflow: 'ellipsis',
              textWrap: 'nowrap',
            }),
          ).style({
            backgroundColor: TE_THEME.bg.panelSubtle,
            paddingHorizontal: 8,
            paddingVertical: 4,
            borderRadius: TE_THEME.radius.sm,
            gap: 6,
            alignItems: 'center',
            overflow: 'hidden',
          })
        : null

      return UIButton(
        UIBox().style({
          width: 4,
          backgroundColor: mut.accentColor,
          flexShrink: 0,
        }),
        UIColumn(
          UIRow(
            UIText(mut.name.toUpperCase()).style({
              fontSize: 12.5,
              fontWeight: 'bold',
              color: TE_THEME.text.primary,
              flexShrink: 1,
              minWidth: 0,
              textWrap: 'wrap',
            }),
            UIRow(
              UIBox().style({
                width: 6,
                height: 6,
                borderRadius: TE_THEME.radius.pill,
                backgroundColor: mut.accentColor,
                flexShrink: 0,
              }),
              UIText(formatMutatorTag(mut.badge)).style({
                fontSize: 10,
                fontWeight: 'bold',
                color: TE_THEME.text.primary,
                textWrap: 'nowrap',
              }),
            ).style({
              gap: 5,
              alignItems: 'center',
              backgroundColor: TE_THEME.bg.surfaceElevated,
              borderWidth: 1,
              borderColor: TE_THEME.border.strong,
              borderRadius: TE_THEME.radius.sm,
              paddingHorizontal: 7,
              paddingVertical: 3,
              flexShrink: 0,
            }),
          ).style({
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            minWidth: 0,
          }),
          UIText(mut.description).style({
            fontSize: 11,
            color: TE_THEME.text.secondary,
            flexShrink: 1,
            minWidth: 0,
            textWrap: 'wrap',
          }),
          unlockRow,
        ).style({
          flexGrow: 1,
          flexShrink: 1,
          minWidth: 0,
          padding: 10,
          gap: 6,
          alignItems: 'stretch',
        }),
      )
        .named(`mutator_card_${mut.id}`)
        .style({
          flexDirection: 'row',
          justifyContent: 'flex-start',
          alignItems: 'stretch',
          overflow: 'hidden',
          padding: 0,
          minHeight: TE_LAYOUT.minTouchHeight,
          backgroundColor: TE_THEME.bg.surface,
          borderWidth: 1,
          borderColor: TE_THEME.border.hairline,
          borderRadius: TE_THEME.radius.md,
          $pressed: TE_MOTION.pressed,
        })
        .onClick(() => {
          modal.hide()
          callbacks.onSelect(mut)
        })
    })
  }).style({ gap: 8 })

  const skipBtn = UIButton(
    UIText('Оставить обычную физику').style({
      fontSize: 12,
      fontWeight: 'bold',
      color: TE_THEME.text.secondary,
      textAlign: 'center',
      textWrap: 'wrap',
    }),
  )
    .named('btn_mutator_skip')
    .style({
      backgroundColor: TE_THEME.bg.surfaceElevated,
      borderWidth: 1,
      borderColor: TE_THEME.border.strong,
      minHeight: TE_LAYOUT.minTouchHeight,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: TE_THEME.radius.md,
      justifyContent: 'center',
      alignItems: 'center',
      $pressed: TE_MOTION.pressed,
    })
    .onClick(() => {
      modal.hide()
      callbacks.onSkip?.()
    })

  const modal = UIModal(
    UIText(() => `●  ЦИКЛ #${cycleSig.value}  ·  ВЫБЕРИ МУТАТОР ФИЗИКИ (1 ИЗ 3)`).style({
      fontSize: 11,
      fontWeight: 'bold',
      color: TE_THEME.accent.amber,
      flexShrink: 1,
      minWidth: 0,
      textWrap: 'wrap',
    }),
    UIText('Правила колбы меняются до следующего Коллапса, а бонусная стихия откроется сразу:').style({
      fontSize: 11.5,
      color: TE_THEME.text.secondary,
      flexShrink: 1,
      minWidth: 0,
      textWrap: 'wrap',
    }),
    cardsColumn,
    skipBtn,
  )
    .style(
      withModalSafeArea({
        left: 18,
        right: 18,
        maxHeight: '86%',
        padding: 16,
        gap: 10,
        borderRadius: TE_THEME.radius.modal,
        backgroundColor: TE_THEME.bg.modal,
        borderWidth: 1,
        borderColor: TE_THEME.border.strong,
      }),
    )
    .transition(TE_MOTION.modalTransition)
    .onDismiss(() => {
      modal.hide()
      callbacks.onSkip?.()
    })

  return {
    modal,
    open(
      choices: ReadonlyArray<MutatorDef>,
      cycleNumber: number,
      discoveredIds: ReadonlyArray<string> = [],
    ) {
      discoveredIdsSig.value = discoveredIds.slice()
      choicesSig.value = choices.slice()
      cycleSig.value = cycleNumber
      modal.show()
    },
    close() {
      modal.hide()
    },
  }
}
