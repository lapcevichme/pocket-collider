// UIModal overlays for Pocket Collider:
// 1. Codex overlay (discovered elements, behaviors, formulas, 4 quests status)
// 2. Collapse summary card (Super-Artifact, share(), enter free sandbox)

import type {
  CollapseResult,
  Condition,
  ElementBehavior,
  ProgressionSnapshot,
  SeedGraphData,
} from '../domain/types'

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

  const headerText = () => {
    const snap = snapshotSig.value
    const count = snap ? snap.discoveredOrder.length : 0
    const questsDone = snap ? snap.quests.filter((q) => q.completed).length : 0
    return `Кодекс: ${count} эл. • Квесты ${questsDone}/4`
  }

  const elementsTabBtn = UIButton(
    UIText('Элементы').style({ fontSize: 12, color: '#FFFFFF', fontWeight: 'bold' }),
  )
    .named('codex_tab_elements')
    .style({
      backgroundColor: () => (activeTab.value === 'elements' ? '#2563EB' : '#1E293B'),
      padding: 8,
      borderRadius: 8,
    })
    .onClick(() => {
      activeTab.value = 'elements'
    })

  const formulasTabBtn = UIButton(
    UIText('Формулы').style({ fontSize: 12, color: '#FFFFFF', fontWeight: 'bold' }),
  )
    .named('codex_tab_formulas')
    .style({
      backgroundColor: () => (activeTab.value === 'formulas' ? '#2563EB' : '#1E293B'),
      padding: 8,
      borderRadius: 8,
    })
    .onClick(() => {
      activeTab.value = 'formulas'
    })

  const questSummary = UIColumn(() => {
    const snap = snapshotSig.value
    if (!snap) return []
    return seed.quests.map((q) => {
      const done = snap.quests.some((qp) => qp.id === q.id && qp.completed)
      return UIText(`${done ? '✓' : '○'} ${q.title}`).style({
        fontSize: 11,
        color: done ? '#4ADE80' : '#94A3B8',
      })
    })
  }).style({ gap: 2 })

  const listBody = UIScrollable(
    UIColumn(() => {
      const snap = snapshotSig.value
      if (!snap) return []

      if (activeTab.value === 'elements') {
        return snap.discoveredOrder.map((id) => {
          const el = snap.discoveredElements[id]
          if (!el) return UIText(id).style({ fontSize: 12, color: '#CBD5E1' })
          const behLabel = BEHAVIOR_LABELS_RU[el.behavior] ?? el.behavior
          return UIRow(
            UIText(el.code).style({
              fontSize: 12,
              fontWeight: 'bold',
              color: '#FFFFFF',
              backgroundColor: el.color_primary,
              padding: 6,
              borderRadius: 8,
            }),
            UIColumn(
              UIText(`${el.name} • ${behLabel}`).style({
                fontSize: 12,
                fontWeight: 'bold',
                color: '#F8FAFC',
              }),
              UIText(el.flavor).style({
                fontSize: 10,
                color: '#94A3B8',
              }),
            ).style({ gap: 2 }),
          ).style({
            gap: 8,
            backgroundColor: '#1E293B',
            padding: 8,
            borderRadius: 10,
          })
        })
      }

      if (snap.formulas.length === 0) {
        return [
          UIText('Пока нет открытых формул. Соедини два элемента в колбе!').style({
            fontSize: 12,
            color: '#94A3B8',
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
          return UIText(`${nameA} + ${nameB} (${condRu}) → ${nameR}`).style({
            fontSize: 12,
            color: '#E2E8F0',
            backgroundColor: '#1E293B',
            padding: 8,
            borderRadius: 8,
          })
        })
    }).style({ gap: 6 }),
  ).style({
    height: 300,
  })

  const closeBtn = UIButton(
    UIText('Закрыть').style({ fontSize: 13, color: '#FFFFFF', fontWeight: 'bold' }),
  )
    .named('codex_close')
    .style({
      backgroundColor: '#334155',
      padding: 10,
      borderRadius: 10,
    })
    .onClick(() => {
      modal.hide()
      onClose?.()
    })

  const modal = UIModal(
    UIText(headerText).style({ fontSize: 15, fontWeight: 'bold', color: '#F8FAFC' }),
    questSummary,
    UIRow(elementsTabBtn, formulasTabBtn).style({ gap: 8 }),
    listBody,
    closeBtn,
  ).style({
    left: 20,
    right: 20,
    padding: 16,
    gap: 10,
    borderRadius: 16,
    backgroundColor: '#0F172AF2',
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
      fontSize: 14,
      color: '#FFFFFF',
      fontWeight: 'bold',
    }),
  )
    .named('btn_collapse_share')
    .style({
      backgroundColor: '#7C3AED',
      padding: 12,
      borderRadius: 12,
    })
    .onClick(() => {
      const res = resultSig.value
      if (res) callbacks.onShare(res)
    })

  const sandboxBtn = UIButton(
    UIText('В свободную песочницу').style({
      fontSize: 13,
      color: '#E2E8F0',
    }),
  )
    .named('btn_collapse_sandbox')
    .style({
      backgroundColor: '#1E293B',
      padding: 11,
      borderRadius: 12,
    })
    .onClick(() => {
      modal.hide()
      callbacks.onSandbox()
    })

  const modal = UIModal(
    UIText('КОЛЛАПС ЗАВЕРШЁН').style({
      fontSize: 12,
      fontWeight: 'bold',
      color: '#38BDF8',
    }),
    UIText(() => {
      const r = resultSig.value
      return r ? `${r.artifact.code} • ${r.artifact.name}` : 'Супер-Артефакт'
    }).style({
      fontSize: 20,
      fontWeight: 'bold',
      color: '#F8FAFC',
    }),
    UIText(() => {
      const r = resultSig.value
      return r ? `Титул: ${r.artifact.title}` : ''
    }).style({
      fontSize: 14,
      color: '#C084FC',
      fontWeight: 'bold',
    }),
    UIText(() => resultSig.value?.artifact.flavor ?? '').style({
      fontSize: 12,
      color: '#CBD5E1',
    }),
    UIText(() => {
      const r = resultSig.value
      return r
        ? `Открыто элементов: ${r.totalDiscovered} • Выполнено квестов: ${r.completedQuestsCount}/4`
        : ''
    }).style({
      fontSize: 12,
      color: '#94A3B8',
    }),
    shareBtn,
    sandboxBtn,
  ).style({
    left: 24,
    right: 24,
    padding: 18,
    gap: 10,
    borderRadius: 18,
    backgroundColor: '#0F172AF5',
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
