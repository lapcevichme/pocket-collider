// Pocket Collider V7 — Element Tray Bottom Sheet UI (Braun / Teenage Engineering pocket hardware).
// Import-free LeCodes SDK globals only, no Intl/localeCompare, no top-level await.

import {
  BEHAVIOR_META,
  isFallbackElement,
  type ElementDef,
} from '../domain/index'
import { TE_MOTION, TE_THEME } from './theme'

export interface ElementTrayHandle {
  modal: UIModal
  open: (
    discoveredElements: ReadonlyArray<ElementDef>,
    starterIds: ReadonlyArray<string>,
    feedCharges: number,
    maxCharges: number,
    recentIds?: ReadonlyArray<string>,
  ) => void
  updateCharges: (feedCharges: number, maxCharges: number) => void
  close: () => void
}

type TrayFilter = 'all' | 'base' | 'physics' | 'recent'

const BASE_UNLOCK_IDS: ReadonlyArray<string> = [
  'water',
  'fire',
  'earth',
  'air',
  'human',
  'electricity',
  'cat',
  'money',
  'coffee',
  'deadline',
]

const FILTER_TABS: ReadonlyArray<{ id: TrayFilter; label: string; name: string }> = [
  { id: 'all', label: 'Все', name: 'tray_filter_all' },
  { id: 'base', label: '★ База', name: 'tray_filter_base' },
  { id: 'physics', label: '⚡ Физика', name: 'tray_filter_physics' },
  { id: 'recent', label: '🕒 Новые', name: 'tray_filter_recent' },
]

const EMPTY_MESSAGES: Record<TrayFilter, string> = {
  all: 'Нет открытых элементов.',
  base: 'Базовые элементы ещё не открыты.',
  physics: 'Элементы с физическими полями (↻ ❄ ✹ ⚡ ◎ ⇄) появятся после первых реакций.',
  recent: 'Новых и сканированных элементов пока нет — соедини шары в колбе или открой 📷 ЧИТ-СКАН.',
}

function normalizeSearchText(raw: string): string {
  return raw.trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ')
}

function isScannedElement(id: string): boolean {
  return id.startsWith('scan_') || id.startsWith('desk_')
}

function dedupeElements(elements: ReadonlyArray<ElementDef>): ElementDef[] {
  const seen = new Set<string>()
  const unique: ElementDef[] = []
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i]
    if (!el || seen.has(el.id)) continue
    seen.add(el.id)
    unique.push(el)
  }
  return unique
}

function sortCuratedFirst(elements: ReadonlyArray<ElementDef>): ElementDef[] {
  const curated: ElementDef[] = []
  const isotopes: ElementDef[] = []
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i]
    if (isFallbackElement(el)) {
      isotopes.push(el)
    } else {
      curated.push(el)
    }
  }
  return [...curated, ...isotopes]
}

function filterTrayElements(
  filter: TrayFilter,
  elements: ReadonlyArray<ElementDef>,
  starterIds: ReadonlyArray<string>,
  recentIds: ReadonlyArray<string>,
): ElementDef[] {
  if (filter === 'all') {
    return sortCuratedFirst(elements)
  }

  if (filter === 'physics') {
    const active: ElementDef[] = []
    for (let i = 0; i < elements.length; i++) {
      const el = elements[i]
      if (el.behavior !== 'neutral') {
        active.push(el)
      }
    }
    return sortCuratedFirst(active)
  }

  const byId = new Map<string, ElementDef>()
  for (let i = 0; i < elements.length; i++) {
    byId.set(elements[i].id, elements[i])
  }

  if (filter === 'base') {
    const result: ElementDef[] = []
    const added = new Set<string>()
    const combinedIds = [...starterIds, ...BASE_UNLOCK_IDS]
    for (let i = 0; i < combinedIds.length; i++) {
      const id = combinedIds[i]
      if (added.has(id)) continue
      const el = byId.get(id)
      if (!el) continue
      added.add(id)
      result.push(el)
    }
    return result
  }

  // 'recent': recentIds first -> scanned items (reverse discovery) -> remaining non-starters (reverse discovery)
  const starterSet = new Set<string>(starterIds)
  const result: ElementDef[] = []
  const added = new Set<string>()

  for (let i = 0; i < recentIds.length; i++) {
    const id = recentIds[i]
    if (added.has(id)) continue
    const el = byId.get(id)
    if (!el) continue
    added.add(id)
    result.push(el)
  }

  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i]
    if (added.has(el.id) || !isScannedElement(el.id)) continue
    added.add(el.id)
    result.push(el)
  }

  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i]
    if (added.has(el.id) || starterSet.has(el.id)) continue
    added.add(el.id)
    result.push(el)
  }

  return result
}

function buildPlaceholderCard(): UIBox {
  return UIBox().style({
    flexGrow: 1,
    flexBasis: 0,
    minWidth: 0,
    minHeight: 62,
    backgroundColor: 'transparent',
    pointerEvents: 'none',
  })
}

export function createElementTrayModal(options: {
  onSpawn: (element: ElementDef) => boolean
  onClose?: () => void
}): ElementTrayHandle {
  const elementsSig = signal<ElementDef[]>([])
  const starterIdsSig = signal<string[]>([])
  const recentIdsSig = signal<string[]>([])
  const feedChargesSig = signal<number>(0)
  const maxChargesSig = signal<number>(4)
  const activeFilterSig = signal<TrayFilter>('all')
  const searchQuerySig = signal<string>('')
  const multiSpawnSig = signal<boolean>(false)
  const spawnHintSig = signal<string | null>(null)

  const close = (): void => {
    spawnHintSig.value = null
    searchQuerySig.value = ''
    try {
      searchInput.value = ''
      searchInput.blur()
    } catch {
      // Ignore if input is not mounted
    }
    modal.hide()
  }

  const scrollToTop = (): void => {
    try {
      gridScroll.scrollTo(0, false)
    } catch {
      // Ignore before initial layout pass
    }
  }

  const switchFilter = (filter: TrayFilter): void => {
    if (activeFilterSig.value !== filter) {
      activeFilterSig.value = filter
    }
    spawnHintSig.value = null
    scrollToTop()
  }

  const dragHandle = UIBox()
    .named('tray_drag_handle')
    .style({
      width: 38,
      height: 4,
      borderRadius: 999,
      alignSelf: 'center',
      backgroundColor: TE_THEME.border.strong,
      flexShrink: 0,
    })

  const titleText = UIText(() => `⊞ ЭЛЕМЕНТЫ (${elementsSig.value.length})`)
    .named('tray_title')
    .style({
      fontSize: 12.5,
      fontWeight: 'bold',
      color: TE_THEME.text.primary,
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      textWrap: 'nowrap',
      lineClamp: 1,
      textOverflow: 'ellipsis',
    })

  const chargeBadge = UIText(() => `⚡ ${feedChargesSig.value}/${maxChargesSig.value}`)
    .named('tray_charges_badge')
    .style({
      fontSize: 10.5,
      fontWeight: 'bold',
      color: () => (feedChargesSig.value > 0 ? TE_THEME.accent.amber : TE_THEME.accent.danger),
      backgroundColor: TE_THEME.bg.surface,
      borderWidth: 1,
      borderColor: () =>
        feedChargesSig.value > 0 ? TE_THEME.border.hairline : TE_THEME.accent.danger,
      paddingHorizontal: 7,
      paddingVertical: 5,
      borderRadius: TE_THEME.radius.sm,
      flexShrink: 0,
      textWrap: 'nowrap',
    })

  const multiSpawnBtn = UIButton(
    UIText(() => (multiSpawnSig.value ? 'СЕРИЯ' : '1 ТАП')).style({
      fontSize: 10.5,
      fontWeight: 'bold',
      color: () => (multiSpawnSig.value ? TE_THEME.text.onAccent : TE_THEME.text.secondary),
      textWrap: 'nowrap',
    }),
  )
    .named('tray_multi_toggle')
    .style({
      backgroundColor: () =>
        multiSpawnSig.value ? TE_THEME.accent.phosphor : TE_THEME.bg.surface,
      borderWidth: 1,
      borderColor: () =>
        multiSpawnSig.value ? TE_THEME.accent.phosphor : TE_THEME.border.strong,
      paddingHorizontal: 9,
      minHeight: 36,
      borderRadius: TE_THEME.radius.md,
      justifyContent: 'center',
      alignItems: 'center',
      flexShrink: 0,
      $pressed: TE_MOTION.pressed,
    })
    .onClick(() => {
      multiSpawnSig.value = !multiSpawnSig.value
      spawnHintSig.value = null
    })

  const closeBtn = UIButton(
    UIText('✕').style({
      fontSize: 14,
      fontWeight: 'bold',
      color: TE_THEME.text.primary,
    }),
  )
    .named('tray_close')
    .style({
      minWidth: 36,
      minHeight: 36,
      backgroundColor: TE_THEME.bg.surfaceElevated,
      borderWidth: 1,
      borderColor: TE_THEME.border.strong,
      borderRadius: TE_THEME.radius.md,
      justifyContent: 'center',
      alignItems: 'center',
      flexShrink: 0,
      $pressed: TE_MOTION.pressed,
    })
    .onClick(() => {
      close()
      options.onClose?.()
    })

  const headerRow = UIRow(titleText, chargeBadge, multiSpawnBtn, closeBtn).style({
    gap: 6,
    alignItems: 'center',
  })

  const statusHintBanner = UIRow(
    UIText(() => spawnHintSig.value ?? '').style({
      fontSize: 11,
      fontWeight: 'bold',
      color: TE_THEME.accent.amber,
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      textWrap: 'wrap',
    }),
  )
    .named('tray_status_hint')
    .style({
      display: () => (spawnHintSig.value ? 'flex' : 'none'),
      backgroundColor: TE_THEME.bg.surface,
      borderWidth: 1,
      borderColor: TE_THEME.accent.amber,
      borderRadius: TE_THEME.radius.md,
      paddingHorizontal: 10,
      paddingVertical: 6,
    })

  const searchInput = UIInput({
    placeholder: 'Поиск по имени или описанию...',
    placeholderColor: TE_THEME.text.muted,
    type: 'search',
    keyboardShrink: true,
    keyboardDismiss: true,
    autocorrect: false,
    autocapitalize: 'none',
    maxLength: 40,
    fontSize: 12,
    color: TE_THEME.text.primary,
    backgroundColor: TE_THEME.bg.surface,
    borderWidth: 1,
    borderColor: TE_THEME.border.strong,
    borderRadius: TE_THEME.radius.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
    minHeight: 38,
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 0,
  })
    .style({ enterKey: 'search' })
    .named('tray_search_input')
    .onChange((val) => {
      searchQuerySig.value = val
      spawnHintSig.value = null
      scrollToTop()
    })
    .onSubmit(() => {
      try {
        searchInput.blur()
      } catch {
        // Ignore blur errors
      }
    })

  const clearSearchBtn = UIButton(
    UIText('×').style({
      fontSize: 16,
      fontWeight: 'bold',
      color: TE_THEME.text.secondary,
    }),
  )
    .named('tray_search_clear')
    .style({
      display: () => (searchQuerySig.value.length > 0 ? 'flex' : 'none'),
      minWidth: 38,
      minHeight: 38,
      backgroundColor: TE_THEME.bg.surfaceElevated,
      borderWidth: 1,
      borderColor: TE_THEME.border.strong,
      borderRadius: TE_THEME.radius.md,
      justifyContent: 'center',
      alignItems: 'center',
      flexShrink: 0,
      $pressed: TE_MOTION.pressed,
    })
    .onClick(() => {
      searchInput.value = ''
      searchQuerySig.value = ''
      scrollToTop()
    })

  const searchRow = UIRow(searchInput, clearSearchBtn).style({
    gap: 6,
    alignItems: 'center',
  })

  const filterRow = UIRow(
    FILTER_TABS.map((tab) =>
      UIButton(
        UIText(tab.label).style({
          fontSize: 11,
          fontWeight: 'bold',
          textWrap: 'nowrap',
          color: () =>
            activeFilterSig.value === tab.id ? TE_THEME.text.onSignal : TE_THEME.text.secondary,
        }),
      )
        .named(tab.name)
        .style({
          backgroundColor: () =>
            activeFilterSig.value === tab.id ? TE_THEME.accent.signal : TE_THEME.bg.surface,
          borderWidth: 1,
          borderColor: () =>
            activeFilterSig.value === tab.id ? TE_THEME.accent.signal : TE_THEME.border.hairline,
          paddingHorizontal: 6,
          minHeight: 38,
          borderRadius: TE_THEME.radius.md,
          flexGrow: 1,
          justifyContent: 'center',
          alignItems: 'center',
          $pressed: TE_MOTION.pressed,
        })
        .onClick(() => switchFilter(tab.id)),
    ),
  ).style({
    gap: 6,
    alignItems: 'center',
  })

  const buildElementCard = (el: ElementDef): UIButton => {
    const meta = BEHAVIOR_META[el.behavior] ?? BEHAVIOR_META.neutral
    const isIsotope = isFallbackElement(el)

    return UIButton(
      UIRow(
        UIBox(
          UIText(el.code).style({
            fontSize: 10.5,
            fontWeight: 'bold',
            color: TE_THEME.text.onAccent,
            textWrap: 'nowrap',
          }),
        ).style({
          backgroundColor: el.color_primary,
          paddingHorizontal: 6,
          paddingVertical: 2,
          borderRadius: TE_THEME.radius.sm,
          minWidth: 26,
          flexShrink: 0,
        }),
        UIText(meta.icon).style({
          fontSize: 12,
          color: el.behavior === 'neutral' ? TE_THEME.text.muted : meta.accentColor,
          flexShrink: 0,
        }),
      ).style({
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 4,
      }),
      UIText(el.name).style({
        fontSize: 11.5,
        fontWeight: 'bold',
        color: TE_THEME.text.primary,
        width: '100%',
        maxWidth: '100%',
        minWidth: 0,
        textWrap: 'nowrap',
        lineClamp: 1,
        textOverflow: 'ellipsis',
      }),
    )
      .named(`tray_card_${el.id}`)
      .style({
        flexDirection: 'column',
        alignItems: 'stretch',
        justifyContent: 'space-between',
        flexGrow: 1,
        flexBasis: 0,
        minWidth: 0,
        minHeight: 62,
        overflow: 'hidden',
        paddingHorizontal: 8,
        paddingVertical: 7,
        gap: 5,
        backgroundColor: isIsotope ? TE_THEME.bg.panelSubtle : TE_THEME.bg.surface,
        borderWidth: 1,
        borderColor: isIsotope ? TE_THEME.border.hairline : TE_THEME.border.strong,
        borderRadius: TE_THEME.radius.md,
        $pressed: TE_MOTION.pressed,
      })
      .onClick(() => {
        try {
          searchInput.blur()
        } catch {
          // Ignore blur errors
        }
        const spawned = options.onSpawn(el)
        if (spawned) {
          spawnHintSig.value = null
          if (!multiSpawnSig.value) {
            close()
            options.onClose?.()
          }
          return
        }
        spawnHintSig.value =
          feedChargesSig.value < 1
            ? 'Нет зарядов ⚡ — соедини 2 шара в колбе или подожди 1.6с'
            : 'Не удалось выпустить элемент: проверь колбу или режим'
      })
  }

  const gridScroll = UIScrollable(
    UIColumn(() => {
      const q = normalizeSearchText(searchQuerySig.value)
      const filtered =
        q.length > 0
          ? sortCuratedFirst(elementsSig.value).filter((el) => {
              const behLabel = BEHAVIOR_META[el.behavior]?.labelRu ?? ''
              return (
                normalizeSearchText(el.name).includes(q) ||
                normalizeSearchText(el.flavor).includes(q) ||
                normalizeSearchText(el.code).includes(q) ||
                normalizeSearchText(behLabel).includes(q)
              )
            })
          : filterTrayElements(
              activeFilterSig.value,
              elementsSig.value,
              starterIdsSig.value,
              recentIdsSig.value,
            )

      if (filtered.length === 0) {
        const emptyText =
          q.length > 0
            ? `Ничего не найдено по запросу «${searchQuerySig.value.trim()}»`
            : EMPTY_MESSAGES[activeFilterSig.value]
        return [
          UIBox(
            UIText(emptyText).style({
              fontSize: 12,
              color: TE_THEME.text.secondary,
              textAlign: 'center',
              textWrap: 'wrap',
            }),
          ).style({
            paddingVertical: 32,
            paddingHorizontal: 16,
            backgroundColor: TE_THEME.bg.surface,
            borderWidth: 1,
            borderColor: TE_THEME.border.hairline,
            borderRadius: TE_THEME.radius.md,
          }),
        ]
      }

      const rows: UIRow[] = []
      for (let i = 0; i < filtered.length; i += 3) {
        const slice = filtered.slice(i, i + 3)
        const rowChildren: Array<UIButton | UIBox> = slice.map(buildElementCard)
        while (rowChildren.length < 3) {
          rowChildren.push(buildPlaceholderCard())
        }
        rows.push(
          UIRow(rowChildren).style({
            gap: 8,
            alignItems: 'stretch',
          }),
        )
      }
      return rows
    }).style({
      gap: 8,
      alignItems: 'stretch',
      paddingBottom: 4,
    }),
  ).style({
    height: 308,
    flexShrink: 1,
    overscrollMode: 'absorb',
  })

  const modal = UIModal(dragHandle, headerRow, statusHintBanner, searchRow, filterRow, gridScroll)
    .named('element_tray_modal')
    .style({
      left: 0,
      right: 0,
      bottom: 0,
      maxHeight: '72%',
      paddingHorizontal: 14,
      paddingTop: 10,
      paddingBottom: 'comfort-bottom',
      borderTopLeftRadius: 18,
      borderTopRightRadius: 18,
      borderBottomLeftRadius: 0,
      borderBottomRightRadius: 0,
      backgroundColor: TE_THEME.bg.modal,
      borderWidth: 1,
      borderColor: TE_THEME.border.strong,
      gap: 10,
    })
    .transition(TE_MOTION.sheetTransition)
    .onDismiss(() => {
      close()
      options.onClose?.()
    })

  return {
    modal,
    open(
      discoveredElements: ReadonlyArray<ElementDef>,
      starterIds: ReadonlyArray<string>,
      feedCharges: number,
      maxCharges: number,
      recentIds: ReadonlyArray<string> = [],
    ) {
      elementsSig.value = dedupeElements(discoveredElements)
      starterIdsSig.value = starterIds.slice()
      recentIdsSig.value = recentIds.slice()
      maxChargesSig.value = Math.max(1, Math.round(maxCharges))
      feedChargesSig.value = Math.max(0, Math.round(feedCharges))
      activeFilterSig.value = 'all'
      searchQuerySig.value = ''
      try {
        searchInput.value = ''
        searchInput.blur()
      } catch {
        // Ignore before initial layout pass
      }
      spawnHintSig.value = null
      scrollToTop()
      modal.show()
    },
    updateCharges(feedCharges: number, maxCharges: number) {
      const nextMax = Math.max(1, Math.round(maxCharges))
      const nextFeed = Math.max(0, Math.round(feedCharges))
      maxChargesSig.value = nextMax
      feedChargesSig.value = nextFeed
      if (nextFeed > 0 && spawnHintSig.value && spawnHintSig.value.indexOf('Нет зарядов') === 0) {
        spawnHintSig.value = null
      }
    },
    close,
  }
}
