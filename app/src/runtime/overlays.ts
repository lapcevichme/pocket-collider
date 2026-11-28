// UIModal overlays for Pocket Collider (Teenage Engineering / Braun Pocket Instrument theme):
// 1. Codex overlay (discovered elements, behaviors, formulas, 4 quests status)
// 2. Collapse summary card (Super-Artifact, share(), enter free sandbox)

import type {
  CollapseResult,
  Condition,
  ElementBehavior,
  ProgressionSnapshot,
  SeedGraphData,
} from '../domain/types'
import { TE_THEME } from './theme'

const BEHAVIOR_LABELS_RU: Record<ElementBehavior, string> = {
  neutral: 'Нейтральный',
  gravity_well: 'Грави-ядро',
  repel: 'Отталкивание',
  orbit: 'Орбита',
  unstable: 'Нестабильный',
  chain_spark: 'Цепная искра',
  time_slow: 'Купол времени',
}

const CONDITION_LABELS_RU: Record<Condition, string> = {
  gentle: 'мягко',
  impact: 'удар',
  centrifuge: 'вихрь',
}

export interface CodexModalHandle {
  modal: UIModal
  open: (snapshot: ProgressionSnapshot) => void
  close: () => void
}

export function createCodexModal(
  seed: SeedGraphData,
  onClose?: () => void,
): CodexModalHandle {
  const snapshotSig = signal<ProgressionSnapshot | null>(null)
  const activeTab = signal<'elements' | 'formulas'>('elements')

  const headerTitle = () => {
    const snap = snapshotSig.value
    const count = snap ? snap.discoveredOrder.length : 0
    return `КОДЕКС  ·  ${count} ЭЛ.`
  }

  const questCounter = () => {
    const snap = snapshotSig.value
    const done = snap ? snap.quests.filter((q) => q.completed).length : 0
    return `ПРОТОКОЛ ${done}/4`
  }

  const elementsTabBtn = UIButton(
    UIText('Элементы').style({
      fontSize: 12,
      fontWeight: 'bold',
      color: () => (activeTab.value === 'elements' ? TE_THEME.text.onSignal : TE_THEME.text.secondary),
    }),
  )
    .named('codex_tab_elements')
    .style({
      backgroundColor: () =>
        activeTab.value === 'elements' ? TE_THEME.accent.signal : TE_THEME.bg.surface,
      borderWidth: 1,
      borderColor: () =>
        activeTab.value === 'elements' ? TE_THEME.accent.signal : TE_THEME.border.hairline,
      padding: 8,
      borderRadius: TE_THEME.radius.md,
    })
    .onClick(() => {
      activeTab.value = 'elements'
    })

  const formulasTabBtn = UIButton(
    UIText('Формулы').style({
      fontSize: 12,
      fontWeight: 'bold',
      color: () => (activeTab.value === 'formulas' ? TE_THEME.text.onSignal : TE_THEME.text.secondary),
    }),
  )
    .named('codex_tab_formulas')
    .style({
      backgroundColor: () =>
        activeTab.value === 'formulas' ? TE_THEME.accent.signal : TE_THEME.bg.surface,
      borderWidth: 1,
      borderColor: () =>
        activeTab.value === 'formulas' ? TE_THEME.accent.signal : TE_THEME.border.hairline,
      padding: 8,
      borderRadius: TE_THEME.radius.md,
    })
    .onClick(() => {
      activeTab.value = 'formulas'
    })

  const questSummary = UIColumn(() => {
    const snap = snapshotSig.value
    if (!snap) return []
    return seed.quests.map((q) => {
      const done = snap.quests.some((qp) => qp.id === q.id && qp.completed)
      return UIText(`${done ? '●' : '○'}  ${q.title}`).style({
        fontSize: 11,
        color: done ? TE_THEME.accent.phosphor : TE_THEME.text.muted,
      })
    })
  }).style({
    gap: 3,
    backgroundColor: TE_THEME.bg.surface,
    borderWidth: 1,
    borderColor: TE_THEME.border.hairline,
    borderRadius: TE_THEME.radius.md,
    padding: 10,
  })

  const listBody = UIScrollable(
    UIColumn(() => {
      const snap = snapshotSig.value
      if (!snap) return []

      if (activeTab.value === 'elements') {
        return snap.discoveredOrder.map((id) => {
          const el = snap.discoveredElements[id]
          if (!el) return UIText(id).style({ fontSize: 12, color: TE_THEME.text.secondary })
          const behLabel = BEHAVIOR_LABELS_RU[el.behavior] ?? el.behavior
          return UIRow(
            UIText(el.code).style({
              fontSize: 12,
              fontWeight: 'bold',
              color: TE_THEME.text.onAccent,
              backgroundColor: el.color_primary,
              padding: 6,
              borderRadius: TE_THEME.radius.sm,
            }),
            UIColumn(
              UIText(`${el.name}  ·  ${behLabel}`).style({
                fontSize: 12,
                fontWeight: 'bold',
                color: TE_THEME.text.primary,
              }),
              UIText(el.flavor).style({
                fontSize: 10,
                color: TE_THEME.text.secondary,
              }),
            ).style({ gap: 2 }),
          ).style({
            gap: 10,
            alignItems: 'center',
            backgroundColor: TE_THEME.bg.surface,
            borderWidth: 1,
            borderColor: TE_THEME.border.hairline,
            padding: 9,
            borderRadius: TE_THEME.radius.md,
          })
        })
      }

      if (snap.formulas.length === 0) {
        return [
          UIText('Журнал пуст — соедини два элемента в колбе.').style({
            fontSize: 12,
            color: TE_THEME.text.muted,
          }),
        ]
      }

      return snap.formulas
        .slice()
        .reverse()
        .map((f) => {
          const nameA = snap.discoveredElements[f.aId]?.name ?? f.aId
          const nameB = snap.discoveredElements[f.bId]?.name ?? f.bId
          const nameR = snap.discoveredElements[f.resultId]?.name ?? f.resultId
          const condRu = CONDITION_LABELS_RU[f.condition] ?? f.condition
          return UIText(`${nameA} + ${nameB} [${condRu}] → ${nameR}`).style({
            fontSize: 12,
            color: TE_THEME.text.primary,
            backgroundColor: TE_THEME.bg.surface,
            borderWidth: 1,
            borderColor: TE_THEME.border.hairline,
            padding: 9,
            borderRadius: TE_THEME.radius.md,
          })
        })
    }).style({ gap: 6 }),
  ).style({
    height: 290,
  })

  const closeBtn = UIButton(
    UIText('Закрыть').style({
      fontSize: 13,
      color: TE_THEME.text.primary,
      fontWeight: 'bold',
    }),
  )
    .named('codex_close')
    .style({
      backgroundColor: TE_THEME.bg.surfaceElevated,
      borderWidth: 1,
      borderColor: TE_THEME.border.strong,
      padding: 10,
      borderRadius: TE_THEME.radius.md,
    })
    .onClick(() => {
      modal.hide()
      onClose?.()
    })

  const headerRow = UIRow(
    UIText(headerTitle).style({
      fontSize: 14,
      fontWeight: 'bold',
      color: TE_THEME.text.primary,
    }),
    UIText(questCounter).style({
      fontSize: 11,
      fontWeight: 'bold',
      color: TE_THEME.accent.phosphor,
    }),
  ).style({ gap: 10, alignItems: 'center' })

  const modal = UIModal(
    headerRow,
    questSummary,
    UIRow(elementsTabBtn, formulasTabBtn).style({ gap: 8 }),
    listBody,
    closeBtn,
  ).style({
    left: 18,
    right: 18,
    padding: 16,
    gap: 10,
    borderRadius: TE_THEME.radius.modal,
    backgroundColor: TE_THEME.bg.modal,
    borderWidth: 1,
    borderColor: TE_THEME.border.strong,
  })

  return {
    modal,
    open(snapshot: ProgressionSnapshot) {
      snapshotSig.value = snapshot
      modal.show()
    },
    close() {
      modal.hide()
    },
  }
}

export interface CollapseModalHandle {
  modal: UIModal
  open: (result: CollapseResult) => void
  close: () => void
}

export function createCollapseModal(callbacks: {
  onShare: (result: CollapseResult) => void
  onSandbox: () => void
}): CollapseModalHandle {
  const resultSig = signal<CollapseResult | null>(null)

  const shareBtn = UIButton(
    UIText('Поделиться открыткой').style({
      fontSize: 13,
      color: TE_THEME.text.onSignal,
      fontWeight: 'bold',
    }),
  )
    .named('btn_collapse_share')
    .style({
      backgroundColor: TE_THEME.accent.signal,
      padding: 12,
      borderRadius: TE_THEME.radius.md,
    })
    .onClick(() => {
      const res = resultSig.value
      if (res) callbacks.onShare(res)
    })

  const sandboxBtn = UIButton(
    UIText('В свободную песочницу').style({
      fontSize: 13,
      color: TE_THEME.text.primary,
    }),
  )
    .named('btn_collapse_sandbox')
    .style({
      backgroundColor: TE_THEME.bg.surface,
      borderWidth: 1,
      borderColor: TE_THEME.border.strong,
      padding: 11,
      borderRadius: TE_THEME.radius.md,
    })
    .onClick(() => {
      modal.hide()
      callbacks.onSandbox()
    })

  const artifactCard = UIColumn(
    UIText(() => {
      const r = resultSig.value
      return r ? `[ ${r.artifact.code} ]  ${r.artifact.name}` : 'Супер-Артефакт'
    }).style({
      fontSize: 20,
      fontWeight: 'bold',
      color: TE_THEME.text.primary,
    }),
    UIText(() => {
      const r = resultSig.value
      return r ? `ТИТУЛ · ${r.artifact.title.toUpperCase()}` : ''
    }).style({
      fontSize: 12,
      color: TE_THEME.accent.amber,
      fontWeight: 'bold',
    }),
    UIText(() => resultSig.value?.artifact.flavor ?? '').style({
      fontSize: 12,
      color: TE_THEME.text.secondary,
    }),
  ).style({
    gap: 6,
    backgroundColor: TE_THEME.bg.surface,
    borderWidth: 1,
    borderColor: TE_THEME.border.strong,
    borderRadius: TE_THEME.radius.lg,
    padding: 14,
  })

  const modal = UIModal(
    UIText('●  КОЛЛАПС ЗАВЕРШЁН  ·  PC-01').style({
      fontSize: 11,
      fontWeight: 'bold',
      color: TE_THEME.accent.phosphor,
    }),
    artifactCard,
    UIText(() => {
      const r = resultSig.value
      return r
        ? `Открыто элементов: ${r.totalDiscovered}  ·  Протокол: ${r.completedQuestsCount}/4`
        : ''
    }).style({
      fontSize: 11,
      color: TE_THEME.text.muted,
    }),
    shareBtn,
    sandboxBtn,
  ).style({
    left: 20,
    right: 20,
    padding: 18,
    gap: 12,
    borderRadius: TE_THEME.radius.modal,
    backgroundColor: TE_THEME.bg.modal,
    borderWidth: 1,
    borderColor: TE_THEME.border.strong,
  })

  return {
    modal,
    open(result: CollapseResult) {
      resultSig.value = result
      modal.show()
    },
    close() {
      modal.hide()
    },
  }
}
