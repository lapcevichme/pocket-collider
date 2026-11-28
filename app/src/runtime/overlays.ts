// UIModal overlays for Pocket Collider:
// 1. Codex overlay (curated/fallback stats, 4 live quest coach steps, elements spawn list,
//    starter mode triplet matrix + discovered formulas, 7 super-artifacts tracker)
// 2. Collapse summary card (Super-Artifact progress X/7, share(), continue artifact hunt)

import {
  BEHAVIOR_META,
  getCuratedDiscoveryStats,
  getQuestCoachStep,
  getStarterTripletMatrix,
  isFallbackElement,
  type CollapseResult,
  type Condition,
  type CuratedDiscoveryStats,
  type ElementDef,
  type ProgressionSnapshot,
  type SeedGraphData,
} from '../domain/index'

const CONDITION_LABELS_RU: Record<Condition, string> = {
  gentle: 'мягко',
  impact: 'удар',
  centrifuge: 'вихрь',
}

const DEFAULT_TOTAL_ARTIFACTS = 7

type CodexTab = 'elements' | 'formulas' | 'artifacts'

export interface CodexModalHandle {
  modal: UIModal
  open: (snapshot: ProgressionSnapshot, flaskElements?: ReadonlyArray<ElementDef>) => void
  close: () => void
}

function collectSortedDiscoveredElements(snap: ProgressionSnapshot): ElementDef[] {
  const ordered: ElementDef[] = []
  const seen = new Set<string>()

  for (const id of snap.discoveredOrder) {
    const el = snap.discoveredElements[id]
    if (el && !seen.has(el.id)) {
      seen.add(el.id)
      ordered.push(el)
    }
  }

  for (const id of Object.keys(snap.discoveredElements)) {
    const el = snap.discoveredElements[id]
    if (el && !seen.has(el.id)) {
      seen.add(el.id)
      ordered.push(el)
    }
  }

  const curated: ElementDef[] = []
  const isotopes: ElementDef[] = []
  for (const el of ordered) {
    if (isFallbackElement(el)) {
      isotopes.push(el)
    } else {
      curated.push(el)
    }
  }

  return [...curated, ...isotopes]
}

export function createCodexModal(
  seed: SeedGraphData,
  callbacks?: {
    onClose?: () => void
    onSpawnElement?: (el: ElementDef) => boolean
  },
): CodexModalHandle {
  const snapshotSig = signal<ProgressionSnapshot | null>(null)
  const flaskElementsSig = signal<ReadonlyArray<ElementDef>>([])
  const activeTab = signal<CodexTab>('elements')
  const spawnHintSig = signal<string | null>(null)

  const getStats = (snap: ProgressionSnapshot): CuratedDiscoveryStats =>
    getCuratedDiscoveryStats(seed, snap)

  const headerText = () => {
    const snap = snapshotSig.value
    if (!snap) return 'Кодекс'
    const stats = getStats(snap)
    return `Кодекс: ${stats.curatedDiscovered}/${stats.curatedTotal} эл. • Рец. ${stats.formulasDiscovered}/${stats.recipesTotal} • Артефакты ${stats.artifactsUnlocked}/${stats.artifactsTotal}`
  }

  const artifactsTabText = () => {
    const snap = snapshotSig.value
    if (!snap) {
      const total = Array.isArray(seed.super_artifacts)
        ? seed.super_artifacts.length
        : DEFAULT_TOTAL_ARTIFACTS
      return `Артефакты (0/${total})`
    }
    const stats = getStats(snap)
    return `Артефакты (${stats.artifactsUnlocked}/${stats.artifactsTotal})`
  }

  const switchTab = (tab: CodexTab) => {
    activeTab.value = tab
    spawnHintSig.value = null
    try {
      listBody.scrollTo(0, false)
    } catch {
      // Ignore before initial layout pass
    }
  }

  const elementsTabBtn = UIButton(
    UIText('Элементы').style({
      fontSize: 11,
      color: '#FFFFFF',
      fontWeight: 'bold',
      textWrap: 'nowrap',
    }),
  )
    .named('codex_tab_elements')
    .style({
      backgroundColor: () => (activeTab.value === 'elements' ? '#2563EB' : '#1E293B'),
      paddingHorizontal: 8,
      paddingVertical: 7,
      borderRadius: 8,
      flexGrow: 1,
      justifyContent: 'center',
    })
    .onClick(() => switchTab('elements'))

  const formulasTabBtn = UIButton(
    UIText('Формулы').style({
      fontSize: 11,
      color: '#FFFFFF',
      fontWeight: 'bold',
      textWrap: 'nowrap',
    }),
  )
    .named('codex_tab_formulas')
    .style({
      backgroundColor: () => (activeTab.value === 'formulas' ? '#2563EB' : '#1E293B'),
      paddingHorizontal: 8,
      paddingVertical: 7,
      borderRadius: 8,
      flexGrow: 1,
      justifyContent: 'center',
    })
    .onClick(() => switchTab('formulas'))

  const artifactsTabBtn = UIButton(
    UIText(artifactsTabText).style({
      fontSize: 11,
      color: '#FFFFFF',
      fontWeight: 'bold',
      textWrap: 'nowrap',
    }),
  )
    .named('codex_tab_artifacts')
    .style({
      backgroundColor: () => (activeTab.value === 'artifacts' ? '#2563EB' : '#1E293B'),
      paddingHorizontal: 8,
      paddingVertical: 7,
      borderRadius: 8,
      flexGrow: 1,
      justifyContent: 'center',
    })
    .onClick(() => switchTab('artifacts'))

  const questSummary = UIColumn(() => {
    const snap = snapshotSig.value
    if (!snap) return []
    const flaskElements = flaskElementsSig.value
    return seed.quests.map((q) => {
      const step = getQuestCoachStep(q.id, seed, snap, flaskElements)
      if (step.isCompleted) {
        return UIText(`✓ ${step.title} — ${step.hintText}`).style({
          fontSize: 10.5,
          color: '#4ADE80',
          fontWeight: 'bold',
          textWrap: 'wrap',
        })
      }
      return UIColumn(
        UIText(`○ ${step.title} (${step.stepLabel})`).style({
          fontSize: 11,
          fontWeight: 'bold',
          color: '#E2E8F0',
          textWrap: 'wrap',
        }),
        UIText(step.hintText).style({
          fontSize: 10,
          color: '#94A3B8',
          textWrap: 'wrap',
        }),
      ).style({ gap: 1 })
    })
  }).style({ gap: 4 })

  const renderElementsTab = (snap: ProgressionSnapshot): UINodeChild[] => {
    const sorted = collectSortedDiscoveredElements(snap)
    return sorted.map((el) => {
      const meta = BEHAVIOR_META[el.behavior] ?? BEHAVIOR_META.neutral
      const isIsotope = isFallbackElement(el)
      return UIButton(
        UIBox(
          UIText(el.code).style({
            fontSize: 12,
            fontWeight: 'bold',
            color: '#FFFFFF',
          }),
        ).style({
          minWidth: 36,
          height: 36,
          paddingHorizontal: 6,
          backgroundColor: el.color_primary,
          borderRadius: 8,
          flexShrink: 0,
        }),
        UIColumn(
          UIRow(
            UIText(`${meta.icon} ${el.name} • ${meta.labelRu}`).style({
              fontSize: 12,
              fontWeight: 'bold',
              color: '#F8FAFC',
              flexShrink: 1,
              minWidth: 0,
              textWrap: 'wrap',
            }),
            isIsotope
              ? UIText('~Изотоп').style({
                  fontSize: 9,
                  fontWeight: 'bold',
                  color: '#CBD5E1',
                  backgroundColor: '#334155',
                  paddingHorizontal: 5,
                  paddingVertical: 2,
                  borderRadius: 6,
                  flexShrink: 0,
                })
              : null,
          ).style({
            gap: 6,
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
          }),
          UIText(meta.shortHintRu).style({
            fontSize: 10,
            color: meta.accentColor,
            textWrap: 'wrap',
          }),
          UIText(el.flavor).style({
            fontSize: 10,
            color: '#94A3B8',
            textWrap: 'wrap',
          }),
        ).style({
          gap: 2,
          flexGrow: 1,
          flexShrink: 1,
          minWidth: 0,
          alignItems: 'stretch',
        }),
      )
        .named(`codex_el_${el.id}`)
        .style({
          flexDirection: 'row',
          justifyContent: 'flex-start',
          alignItems: 'center',
          gap: 10,
          backgroundColor: isIsotope ? '#172033' : '#1E293B',
          padding: 9,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: isIsotope ? '#475569' : el.color_primary,
          $pressed: { opacity: 0.78 },
        })
        .onClick(() => {
          if (!callbacks?.onSpawnElement) return
          if (callbacks.onSpawnElement(el)) {
            spawnHintSig.value = null
            modal.hide()
            callbacks.onClose?.()
          } else {
            spawnHintSig.value =
              'Не удалось выпустить: проверь заряд ⚡ или лимит 12 шаров в колбе'
          }
        })
    })
  }

  const renderFormulasTab = (snap: ProgressionSnapshot): UINodeChild[] => {
    const nodes: UINodeChild[] = [
      UIText('Тройки режимов (Мягко / Удар / Вихрь)').style({
        fontSize: 12,
        fontWeight: 'bold',
        color: '#38BDF8',
        textWrap: 'wrap',
      }),
    ]

    const triplets = getStarterTripletMatrix(seed, snap)
    for (const row of triplets) {
      const gentleLabel = row.gentleName ?? '???'
      const impactLabel = row.impactName ?? '???'
      const vortexLabel = row.centrifugeName ?? '???'
      const foundCount =
        (row.gentleName ? 1 : 0) + (row.impactName ? 1 : 0) + (row.centrifugeName ? 1 : 0)

      nodes.push(
        UIText(
          `${row.aName} + ${row.bName} → мягко: ${gentleLabel} | удар: ${impactLabel} | вихрь: ${vortexLabel}`,
        ).style({
          fontSize: 11,
          color: foundCount === 3 ? '#86EFAC' : foundCount > 0 ? '#E2E8F0' : '#94A3B8',
          backgroundColor: '#1E293B',
          padding: 8,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: foundCount === 3 ? '#22C55E66' : foundCount > 0 ? '#38BDF866' : '#334155',
          textWrap: 'wrap',
        }),
      )
    }

    nodes.push(
      UIText(`Открытые формулы (${snap.formulas.length})`).style({
        fontSize: 12,
        fontWeight: 'bold',
        color: '#F8FAFC',
        marginTop: 4,
      }),
    )

    if (snap.formulas.length === 0) {
      nodes.push(
        UIText('Пока нет открытых формул. Соедини два элемента в колбе!').style({
          fontSize: 11,
          color: '#94A3B8',
          textWrap: 'wrap',
        }),
      )
      return nodes
    }

    const reversed = snap.formulas.slice().reverse()
    for (const f of reversed) {
      const nameA = snap.discoveredElements[f.aId]?.name ?? seed.elements[f.aId]?.name ?? f.aId
      const nameB = snap.discoveredElements[f.bId]?.name ?? seed.elements[f.bId]?.name ?? f.bId
      const resultEl = snap.discoveredElements[f.resultId] ?? seed.elements[f.resultId]
      const nameR = resultEl?.name ?? f.resultId
      const condRu = CONDITION_LABELS_RU[f.condition] ?? f.condition
      const isotopeTag = resultEl && isFallbackElement(resultEl) ? ' (~Изотоп)' : ''

      nodes.push(
        UIText(`${nameA} + ${nameB} (${condRu}) → ${nameR}${isotopeTag}`).style({
          fontSize: 11,
          color: '#E2E8F0',
          backgroundColor: '#1E293B',
          padding: 8,
          borderRadius: 8,
          textWrap: 'wrap',
        }),
      )
    }

    return nodes
  }

  const renderArtifactsTab = (snap: ProgressionSnapshot): UINodeChild[] => {
    const artifacts = Array.isArray(seed.super_artifacts) ? seed.super_artifacts : []
    const unlockedSet = new Set(snap.unlockedArtifacts)

    return artifacts.map((a) => {
      const meta = BEHAVIOR_META[a.dominant_behavior] ?? BEHAVIOR_META.neutral
      const isUnlocked = unlockedSet.has(a.id)

      if (!isUnlocked) {
        return UIRow(
          UIBox(
            UIText('🔒').style({
              fontSize: 14,
              color: '#94A3B8',
            }),
          ).style({
            minWidth: 36,
            height: 36,
            backgroundColor: '#0F172A',
            borderRadius: 10,
            borderWidth: 1,
            borderColor: '#334155',
            flexShrink: 0,
          }),
          UIColumn(
            UIText('🔒 ???').style({
              fontSize: 12,
              fontWeight: 'bold',
              color: '#94A3B8',
            }),
            UIText(
              `Наполни колбу элементами «${meta.icon} ${meta.labelRu}» и запусти Коллапс при 100%`,
            ).style({
              fontSize: 10,
              color: '#CBD5E1',
              textWrap: 'wrap',
            }),
          ).style({
            gap: 2,
            flexGrow: 1,
            flexShrink: 1,
            minWidth: 0,
          }),
        )
          .named(`codex_artifact_${a.id}`)
          .style({
            gap: 10,
            alignItems: 'center',
            backgroundColor: '#111827',
            padding: 9,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: '#334155',
          })
      }

      return UIRow(
        UIBox(
          UIText(a.code).style({
            fontSize: 12,
            fontWeight: 'bold',
            color: '#FFFFFF',
          }),
        ).style({
          minWidth: 36,
          height: 36,
          paddingHorizontal: 6,
          backgroundColor: a.color_primary,
          borderRadius: 10,
          flexShrink: 0,
        }),
        UIColumn(
          UIText(a.name).style({
            fontSize: 12,
            fontWeight: 'bold',
            color: '#F8FAFC',
            textWrap: 'wrap',
          }),
          UIText(`${a.title} • ${meta.icon} ${meta.labelRu}`).style({
            fontSize: 10.5,
            fontWeight: 'bold',
            color: a.color_secondary,
            textWrap: 'wrap',
          }),
          UIText(a.flavor).style({
            fontSize: 10,
            color: '#CBD5E1',
            textWrap: 'wrap',
          }),
        ).style({
          gap: 2,
          flexGrow: 1,
          flexShrink: 1,
          minWidth: 0,
        }),
      )
        .named(`codex_artifact_${a.id}`)
        .style({
          gap: 10,
          alignItems: 'center',
          backgroundColor: '#1E293B',
          padding: 9,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: a.color_primary,
        })
    })
  }

  const listBody = UIScrollable(
    UIColumn(() => {
      const snap = snapshotSig.value
      if (!snap) return []

      if (activeTab.value === 'elements') {
        return renderElementsTab(snap)
      }
      if (activeTab.value === 'formulas') {
        return renderFormulasTab(snap)
      }
      return renderArtifactsTab(snap)
    }).style({ gap: 6 }),
  ).style({
    height: 260,
    flexShrink: 1,
  })

  const spawnHintText = UIText(() => spawnHintSig.value ?? '').style({
    display: () => (spawnHintSig.value ? 'flex' : 'none'),
    fontSize: 10.5,
    color: '#FACC15',
    textWrap: 'wrap',
  })

  const closeBtn = UIButton(
    UIText('Закрыть').style({ fontSize: 13, color: '#FFFFFF', fontWeight: 'bold' }),
  )
    .named('codex_close')
    .style({
      backgroundColor: '#334155',
      padding: 10,
      borderRadius: 10,
      justifyContent: 'center',
    })
    .onClick(() => {
      spawnHintSig.value = null
      modal.hide()
      callbacks?.onClose?.()
    })

  const modal = UIModal(
    UIText(headerText).style({
      fontSize: 13,
      fontWeight: 'bold',
      color: '#F8FAFC',
      textWrap: 'wrap',
    }),
    questSummary,
    UIRow(elementsTabBtn, formulasTabBtn, artifactsTabBtn).style({ gap: 6 }),
    listBody,
    spawnHintText,
    closeBtn,
  )
    .style({
      left: 16,
      right: 16,
      maxHeight: '90%',
      padding: 14,
      gap: 8,
      borderRadius: 16,
      backgroundColor: '#0F172AF2',
    })
    .onDismiss(() => {
      spawnHintSig.value = null
      modal.hide()
      callbacks?.onClose?.()
    })

  return {
    modal,
    open(snapshot: ProgressionSnapshot, flaskElements: ReadonlyArray<ElementDef> = []) {
      snapshotSig.value = snapshot
      flaskElementsSig.value = flaskElements.slice()
      spawnHintSig.value = null
      modal.show()
    },
    close() {
      spawnHintSig.value = null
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
  totalArtifacts?: number
}): CollapseModalHandle {
  const resultSig = signal<CollapseResult | null>(null)
  const totalArtifacts = callbacks.totalArtifacts ?? DEFAULT_TOTAL_ARTIFACTS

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
      justifyContent: 'center',
    })
    .onClick(() => {
      const res = resultSig.value
      if (res) callbacks.onShare(res)
    })

  const sandboxBtn = UIButton(
    UIText('Продолжить охоту за артефактами').style({
      fontSize: 13,
      color: '#E2E8F0',
      fontWeight: 'bold',
      textWrap: 'wrap',
      textAlign: 'center',
    }),
  )
    .named('btn_collapse_sandbox')
    .style({
      backgroundColor: '#1E293B',
      padding: 11,
      borderRadius: 12,
      justifyContent: 'center',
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
      return r ? `Артефакт ${r.snapshot.unlockedArtifacts.length}/${totalArtifacts}` : ''
    }).style({
      fontSize: 12,
      fontWeight: 'bold',
      color: '#FACC15',
    }),
    UIText(() => {
      const r = resultSig.value
      return r ? `${r.artifact.code} • ${r.artifact.name}` : 'Супер-Артефакт'
    }).style({
      fontSize: 20,
      fontWeight: 'bold',
      color: '#F8FAFC',
      textWrap: 'wrap',
    }),
    UIText(() => {
      const r = resultSig.value
      return r ? `Титул: ${r.artifact.title}` : ''
    }).style({
      fontSize: 14,
      color: '#C084FC',
      fontWeight: 'bold',
      textWrap: 'wrap',
    }),
    UIText(() => resultSig.value?.artifact.flavor ?? '').style({
      fontSize: 12,
      color: '#CBD5E1',
      textWrap: 'wrap',
    }),
    UIText(() => {
      const r = resultSig.value
      return r
        ? `Открыто элементов: ${r.totalDiscovered} • Выполнено квестов: ${r.completedQuestsCount}/4`
        : ''
    }).style({
      fontSize: 12,
      color: '#94A3B8',
      textWrap: 'wrap',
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
