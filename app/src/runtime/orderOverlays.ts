// UIModal overlays for Pocket Collider V3 (Teenage Engineering / Braun hardware aesthetic):
// 1. Judge Verdict Modal (order prompt, submitted element, 0..100% score, stamp, verdict, share())
// 2. Roguelike Mutator Picker Modal (Balatro-style 1-of-3 physical mutator cards after Collapse)

import type {
  ElementDef,
  JudgeApiResponse,
  JudgeReactionTag,
  MutatorDef,
  OrderDef,
  SeedGraphData,
} from '../domain/index'
import { TE_THEME } from './theme'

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
    card.fillText(element.name.slice(0, 18), 128, 296)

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

    card.fillStyle = TE_THEME.accent.phosphor
    card.font = 'bold 18px sans-serif'
    card.fillText(
      `+${result.resonance_bonus}% РЕЗОНАНС   ·   POCKET COLLIDER V3`,
      230,
      358,
    )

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
  openLoading: (order: OrderDef, element: ElementDef) => void
  setResult: (result: JudgeApiResponse) => void
  close: () => void
}

export function createJudgeModal(callbacks: {
  onNextOrder: () => void
  onShare: (order: OrderDef, element: ElementDef, result: JudgeApiResponse) => void
  onClose?: () => void
}): JudgeModalHandle {
  const orderSig = signal<OrderDef | null>(null)
  const elementSig = signal<ElementDef | null>(null)
  const resultSig = signal<JudgeApiResponse | null>(null)
  const loadingSig = signal(false)

  const headerText = () => {
    const o = orderSig.value
    return o ? `📻  ${o.caller.toUpperCase()}` : '📻  КВАНТОВЫЙ ЗАКАЗ'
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
        textWrap: 'wrap',
      }),
      UIText(() => elementSig.value?.flavor ?? '').style({
        fontSize: 11,
        color: TE_THEME.text.secondary,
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
    }),
    UIText('Сверяет реакцию с квантовым ГОСТом и здравым смыслом').style({
      fontSize: 11.5,
      color: TE_THEME.text.secondary,
      textAlign: 'center',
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
  })

  const verdictCard = UIColumn(
    UIRow(
      UIText(scoreText).style({
        fontSize: 38,
        fontWeight: 'bold',
        color: stampColor,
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
        }),
        UIText(() => {
          const r = resultSig.value
          return r ? `+${r.resonance_bonus}% РЕЗОНАНС` : ''
        }).style({
          fontSize: 11.5,
          fontWeight: 'bold',
          color: TE_THEME.accent.phosphor,
        }),
      ).style({
        gap: 4,
        alignItems: 'flex-start',
      }),
    ).style({
      gap: 14,
      alignItems: 'center',
      justifyContent: 'space-between',
    }),
    UIText(() => {
      const r = resultSig.value
      return r ? `«${r.verdict}»` : ''
    }).style({
      fontSize: 13,
      color: TE_THEME.text.primary,
      textWrap: 'wrap',
    }),
  ).style({
    display: () => (!loadingSig.value && resultSig.value !== null ? 'flex' : 'none'),
    gap: 10,
    backgroundColor: TE_THEME.bg.surface,
    borderWidth: 1.5,
    borderColor: stampColor,
    borderRadius: TE_THEME.radius.lg,
    padding: 14,
  })

  const shareBtn = UIButton(
    UIText('ПОДЕЛИТЬСЯ').style({
      fontSize: 12.5,
      fontWeight: 'bold',
      color: TE_THEME.text.onSignal,
    }),
  )
    .named('btn_judge_share')
    .style({
      backgroundColor: TE_THEME.accent.signal,
      padding: 11,
      borderRadius: TE_THEME.radius.md,
      justifyContent: 'center',
      flexGrow: 1,
    })
    .onClick(() => {
      const order = orderSig.value
      const el = elementSig.value
      const res = resultSig.value
      if (order && el && res) {
        callbacks.onShare(order, el, res)
      }
    })

  const nextOrderBtn = UIButton(
    UIText('СЛЕДУЮЩИЙ ЗАКАЗ').style({
      fontSize: 12.5,
      fontWeight: 'bold',
      color: TE_THEME.text.onAccent,
    }),
  )
    .named('btn_judge_next')
    .style({
      backgroundColor: TE_THEME.accent.phosphor,
      padding: 11,
      borderRadius: TE_THEME.radius.md,
      justifyContent: 'center',
      flexGrow: 1,
    })
    .onClick(() => {
      modal.hide()
      callbacks.onNextOrder()
    })

  const actionRow = UIRow(shareBtn, nextOrderBtn).style({
    display: () => (!loadingSig.value && resultSig.value !== null ? 'flex' : 'none'),
    gap: 8,
  })

  const modal = UIModal(
    UIText(headerText).style({
      fontSize: 11,
      fontWeight: 'bold',
      color: TE_THEME.accent.amber,
    }),
    UIText(() => orderSig.value?.prompt ?? '').style({
      fontSize: 13,
      fontWeight: 'bold',
      color: TE_THEME.text.primary,
      textWrap: 'wrap',
    }),
    submittedPill,
    loadingBox,
    verdictCard,
    actionRow,
  )
    .style({
      left: 18,
      right: 18,
      maxHeight: '90%',
      padding: 16,
      gap: 10,
      borderRadius: TE_THEME.radius.modal,
      backgroundColor: TE_THEME.bg.modal,
      borderWidth: 1,
      borderColor: TE_THEME.border.strong,
    })
    .onDismiss(() => {
      if (loadingSig.value) return
      modal.hide()
      callbacks.onClose?.()
    })

  return {
    modal,
    openLoading(order: OrderDef, element: ElementDef) {
      orderSig.value = order
      elementSig.value = element
      resultSig.value = null
      loadingSig.value = true
      modal.dismissible(false)
      modal.show()
    },
    setResult(result: JudgeApiResponse) {
      resultSig.value = result
      loadingSig.value = false
      modal.dismissible(true)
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
              width: 9,
              height: 9,
              borderRadius: TE_THEME.radius.pill,
              backgroundColor: unlockEl.color_primary,
              flexShrink: 0,
            }),
            UIText(
              alreadyUnlocked
                ? `✓ ${unlockEl.name} (уже открыта)`
                : `+ ЭЛЕМЕНТ: [${unlockEl.code}] ${unlockEl.name} — ${unlockEl.flavor}`,
            ).style({
              fontSize: 10.5,
              fontWeight: alreadyUnlocked ? 'normal' : 'bold',
              color: alreadyUnlocked ? TE_THEME.text.muted : TE_THEME.accent.phosphor,
              flexGrow: 1,
              flexShrink: 1,
              minWidth: 0,
              textWrap: 'wrap',
            }),
          ).style({
            gap: 6,
            alignItems: 'center',
            marginTop: 2,
          })
        : null

      return UIButton(
        UIBox(
          UIText(mut.badge).style({
            fontSize: 12,
            fontWeight: 'bold',
            color: TE_THEME.text.onAccent,
            textWrap: 'nowrap',
          }),
        ).style({
          minWidth: 68,
          height: 44,
          paddingHorizontal: 8,
          backgroundColor: mut.accentColor,
          borderRadius: TE_THEME.radius.sm,
          flexShrink: 0,
        }),
        UIColumn(
          UIText(mut.name.toUpperCase()).style({
            fontSize: 13,
            fontWeight: 'bold',
            color: TE_THEME.text.primary,
            textWrap: 'wrap',
          }),
          UIText(mut.description).style({
            fontSize: 11,
            color: TE_THEME.text.secondary,
            textWrap: 'wrap',
          }),
          unlockRow,
        ).style({
          gap: 3,
          flexGrow: 1,
          flexShrink: 1,
          minWidth: 0,
          alignItems: 'stretch',
        }),
      )
        .named(`mutator_card_${mut.id}`)
        .style({
          flexDirection: 'row',
          justifyContent: 'flex-start',
          alignItems: 'center',
          gap: 10,
          backgroundColor: TE_THEME.bg.surface,
          borderWidth: 1.5,
          borderColor: mut.accentColor,
          padding: 10,
          borderRadius: TE_THEME.radius.md,
          $pressed: { opacity: 0.78 },
        })
        .onClick(() => {
          modal.hide()
          callbacks.onSelect(mut)
        })
    })
  }).style({ gap: 8 })

  const modal = UIModal(
    UIText(() => `●  ЦИКЛ #${cycleSig.value}  ·  ВЫБЕРИ МУТАТОР ФИЗИКИ (1 ИЗ 3)`).style({
      fontSize: 11,
      fontWeight: 'bold',
      color: TE_THEME.accent.amber,
      textWrap: 'wrap',
    }),
    UIText('Правила колбы меняются до следующего Коллапса, а бонусная стихия откроется сразу:').style({
      fontSize: 11.5,
      color: TE_THEME.text.secondary,
      textWrap: 'wrap',
    }),
    cardsColumn,
  )
    .style({
      left: 18,
      right: 18,
      maxHeight: '90%',
      padding: 16,
      gap: 10,
      borderRadius: TE_THEME.radius.modal,
      backgroundColor: TE_THEME.bg.modal,
      borderWidth: 1,
      borderColor: TE_THEME.border.strong,
    })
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
