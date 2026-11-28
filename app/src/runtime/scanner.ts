// Optical scanner modal (PC-04 // ОПТИЧЕСКИЙ СКАНЕР) for Pocket Collider V3.
// Strictly lazy camera lifecycle: UICameraNode is NEVER constructed or mounted until open()
// so the app triggers zero permission prompts during the first 30 seconds at startup.

import type { ElementDef, ReactionTransport } from '../domain/index'
import { TE_THEME } from './theme'

export interface ScanCompletePayload {
  element: ElementDef
  detectedObject: string
  source: 'vision_llm' | 'llm' | 'server_fallback' | 'local_offline'
}

export interface ScannerModalHandle {
  modal: UIModal
  open: () => void
  close: () => void
}

const DEFAULT_STATUS_TEXT = 'Наведи на кружку, ноутбук, кота или стол'
const SCANNING_STATUS_TEXT = 'СКАНИРУЮ ОБЪЕКТ...'

// 10 curated desk objects strictly conforming to shared/element.schema.json (HSL L >= 0.45).
const DESK_OBJECTS_POOL: ReadonlyArray<ElementDef> = [
  {
    id: 'desk_cold_mug',
    name: 'Остывшая кружка',
    code: 'Mg',
    shape: 'wave',
    color_primary: '#B8845A',
    color_secondary: '#F3E2CF',
    behavior: 'time_slow',
    mass: 1.3,
    gravity_scale: 0.85,
    radius: 23,
    flavor: 'Кофе внутри давно перешёл в форму жизни.',
  },
  {
    id: 'desk_charger_1pct',
    name: 'Зарядка 1%',
    code: 'Ch',
    shape: 'star',
    color_primary: '#E85A2A',
    color_secondary: '#FED7AA',
    behavior: 'chain_spark',
    mass: 0.6,
    gravity_scale: 0.35,
    radius: 20,
    flavor: 'Держится на одном изгибе кабеля и молитве.',
  },
  {
    id: 'desk_mech_keyboard',
    name: 'Механическая клава',
    code: 'Kb',
    shape: 'hex',
    color_primary: '#5E8FB8',
    color_secondary: '#DBEAFE',
    behavior: 'repel',
    mass: 1.8,
    gravity_scale: 1.05,
    radius: 25,
    flavor: 'Щёлкает громче, чем твои мысли в 3 ночи.',
  },
  {
    id: 'desk_lost_sock',
    name: 'Потерянный носок',
    code: 'Sk',
    shape: 'orb',
    color_primary: '#9E7BB5',
    color_secondary: '#F3E8FF',
    behavior: 'orbit',
    mass: 0.5,
    gravity_scale: -0.2,
    radius: 21,
    flavor: 'Вернулся из квантового барабана стиралки.',
  },
  {
    id: 'desk_yellow_sticky',
    name: 'Жёлтый стикер',
    code: 'St',
    shape: 'crystal',
    color_primary: '#D9A036',
    color_secondary: '#FEF3C7',
    behavior: 'unstable',
    mass: 0.35,
    gravity_scale: -0.35,
    radius: 19,
    flavor: 'На нём написано «СРОЧНО», но год не указан.',
  },
  {
    id: 'desk_tired_laptop',
    name: 'Уставший ноутбук',
    code: 'Lp',
    shape: 'core',
    color_primary: '#7C8594',
    color_secondary: '#E2E8F0',
    behavior: 'unstable',
    mass: 2.3,
    gravity_scale: 1.15,
    radius: 26,
    flavor: 'Кулер уже звучит как Боинг на взлёте.',
  },
  {
    id: 'desk_dusty_cactus',
    name: 'Пыльный кактус',
    code: 'Cx',
    shape: 'star',
    color_primary: '#4D9E7A',
    color_secondary: '#D1FAE5',
    behavior: 'repel',
    mass: 1.1,
    gravity_scale: 0.7,
    radius: 22,
    flavor: 'Не поливался с прошлого релиза. Живёт из злости.',
  },
  {
    id: 'desk_empty_plate',
    name: 'Пустая тарелка',
    code: 'Pl',
    shape: 'ring',
    color_primary: '#8FA8B8',
    color_secondary: '#F1F5F9',
    behavior: 'gravity_well',
    mass: 1.5,
    gravity_scale: 0.95,
    radius: 24,
    flavor: 'Хранит археологический слой крошек от пиццы.',
  },
  {
    id: 'desk_tangled_phones',
    name: 'Наушники-узел',
    code: 'Hp',
    shape: 'ring',
    color_primary: '#CF5D57',
    color_secondary: '#FEE2E2',
    behavior: 'orbit',
    mass: 0.7,
    gravity_scale: 0.45,
    radius: 21,
    flavor: 'Топологический парадокс: завязались в кармане.',
  },
  {
    id: 'desk_omni_remote',
    name: 'Пульт от всего',
    code: 'Rm',
    shape: 'hex',
    color_primary: '#6A8E9E',
    color_secondary: '#E0F2FE',
    behavior: 'neutral',
    mass: 1.2,
    gravity_scale: 0.8,
    radius: 22,
    flavor: 'Кнопка «Выкл» не работает, зато есть таймер.',
  },
]

interface ScanBackendShape {
  element: ElementDef
  detected_object?: string
  source?: 'vision_llm' | 'llm' | 'server_fallback'
}

export function createScannerModal(options: {
  transport?: ReactionTransport | null
  onScanned: (payload: ScanCompletePayload) => void
  onClose?: () => void
}): ScannerModalHandle {
  const isOpenSig = signal(false)
  const activeCameraSig = signal<UICameraNode | null>(null)
  const errorSig = signal<string | null>(null)
  const facingSig = signal<CameraFacing>('back')
  const scanningSig = signal(false)
  const statusSig = signal<string>(DEFAULT_STATUS_TEXT)

  let lastDeskIndex = -1

  const pickDeskElement = (): ElementDef => {
    let idx = Math.floor(Math.random() * DESK_OBJECTS_POOL.length)
    if (DESK_OBJECTS_POOL.length > 1 && idx === lastDeskIndex) {
      idx = (idx + 1) % DESK_OBJECTS_POOL.length
    }
    lastDeskIndex = idx
    return DESK_OBJECTS_POOL[idx]
  }

  const close = (): void => {
    activeCameraSig.value = null
    isOpenSig.value = false
    scanningSig.value = false
    modal.hide()
  }

  const finishWithElement = (payload: ScanCompletePayload): void => {
    if (!isOpenSig.value) return
    close()
    options.onScanned(payload)
  }

  const sendPhotoToBackend = async (file: unknown): Promise<void> => {
    if (!isOpenSig.value) return
    scanningSig.value = true
    statusSig.value = SCANNING_STATUS_TEXT

    try {
      const res = options.transport?.scanPhoto
        ? ((await options.transport.scanPhoto(file)) as ScanBackendShape | null)
        : null

      if (!isOpenSig.value) return

      if (res && res.element) {
        const detectedObject =
          typeof res.detected_object === 'string' && res.detected_object.trim().length > 0
            ? res.detected_object.trim()
            : res.element.name
        const source: ScanCompletePayload['source'] = res.source ?? 'vision_llm'
        finishWithElement({
          element: res.element,
          detectedObject,
          source,
        })
        return
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.log(`[SCANNER] backend scan err=${msg}`)
    } finally {
      scanningSig.value = false
    }

    // Resilient fallback: always drop a funny desk object if backend/vision is unavailable.
    if (!isOpenSig.value) return
    const fallbackEl = pickDeskElement()
    finishWithElement({
      element: fallbackEl,
      detectedObject: fallbackEl.name,
      source: 'local_offline',
    })
  }

  const handleCapture = async (): Promise<void> => {
    const cam = activeCameraSig.value
    if (scanningSig.value || !cam || errorSig.value) return

    scanningSig.value = true
    statusSig.value = 'ДЕЛАЮ СНИМОК...'
    try {
      const file = await cam.takePhoto()
      if (!isOpenSig.value) return
      await sendPhotoToBackend(file)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.log(`[SCANNER] takePhoto err=${msg}`)
      if (isOpenSig.value) {
        scanningSig.value = false
        statusSig.value = 'Камера не отдала кадр. Попробуй снова или нажми 🎲 СТОЛ.'
      }
    }
  }

  const handleFlip = async (): Promise<void> => {
    const cam = activeCameraSig.value
    if (scanningSig.value || !cam || errorSig.value) return
    const nextFacing: CameraFacing = facingSig.value === 'back' ? 'front' : 'back'
    facingSig.value = nextFacing
    try {
      await cam.setFacingMode(nextFacing)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.log(`[SCANNER] setFacingMode err=${msg}`)
      statusSig.value = 'Не удалось переключить объектив.'
    }
  }

  const handleGallery = async (): Promise<void> => {
    if (scanningSig.value) return
    if (typeof openFilePicker !== 'function') {
      statusSig.value = 'Выбор из галереи недоступен — нажми 🎲 СТОЛ.'
      return
    }
    try {
      const file = await openFilePicker({ accept: 'image/*' })
      if (!file || !isOpenSig.value) return
      await sendPhotoToBackend(file)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.log(`[SCANNER] openFilePicker err=${msg}`)
      if (isOpenSig.value) {
        statusSig.value = 'Не удалось открыть галерею. Попробуй 🎲 СТОЛ.'
      }
    }
  }

  const handleDeskPick = (): void => {
    if (scanningSig.value) return
    const el = pickDeskElement()
    finishWithElement({
      element: el,
      detectedObject: el.name,
      source: 'local_offline',
    })
  }

  const canUseShutter = (): boolean =>
    !scanningSig.value && activeCameraSig.value !== null && errorSig.value === null

  const canFlipCamera = (): boolean =>
    !scanningSig.value && activeCameraSig.value !== null && errorSig.value === null

  const fallbackPreviewCard = UIColumn(
    UIText('[ 📷 ОПТИЧЕСКИЙ СЛОТ ]').style({
      fontSize: 12,
      fontWeight: 'bold',
      color: TE_THEME.accent.amber,
      textAlign: 'center',
    }),
    UIText(() => errorSig.value ?? 'Камера неактивна').style({
      fontSize: 12.5,
      fontWeight: 'bold',
      color: TE_THEME.text.primary,
      textAlign: 'center',
      textWrap: 'wrap',
    }),
    UIText('Используй ГАЛЕРЕЯ для фото или 🎲 СТОЛ для предмета со стола').style({
      fontSize: 11,
      color: TE_THEME.text.secondary,
      textAlign: 'center',
      textWrap: 'wrap',
    }),
  ).style({
    height: 280,
    padding: 20,
    gap: 8,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: TE_THEME.bg.surface,
  })

  const previewViewport = UIColumn(() => {
    if (isOpenSig.value && activeCameraSig.value && !errorSig.value) {
      return [activeCameraSig.value]
    }
    return [fallbackPreviewCard]
  }).style({
    height: 280,
    borderRadius: TE_THEME.radius.md,
    overflow: 'hidden',
    backgroundColor: TE_THEME.bg.surface,
    borderWidth: 1,
    borderColor: TE_THEME.border.strong,
  })

  const closeBtn = UIButton(
    UIText('✕').style({
      fontSize: 14,
      fontWeight: 'bold',
      color: TE_THEME.text.primary,
    }),
  )
    .named('scanner_close')
    .style({
      width: 32,
      height: 32,
      backgroundColor: TE_THEME.bg.surfaceElevated,
      borderWidth: 1,
      borderColor: TE_THEME.border.strong,
      borderRadius: TE_THEME.radius.sm,
      justifyContent: 'center',
      alignItems: 'center',
      $pressed: { opacity: 0.72 },
    })
    .onClick(() => {
      close()
      options.onClose?.()
    })

  const headerRow = UIRow(
    UIText('PC-04 // ОПТИЧЕСКИЙ СКАНЕР').style({
      fontSize: 11.5,
      fontWeight: 'bold',
      color: TE_THEME.accent.amber,
      flexShrink: 1,
      minWidth: 0,
      textWrap: 'wrap',
    }),
    closeBtn,
  ).style({
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  })

  const statusBar = UIBox(
    UIText(() => statusSig.value).style({
      fontSize: 11.5,
      fontWeight: () => (scanningSig.value ? 'bold' : 'normal'),
      color: () => (scanningSig.value ? TE_THEME.accent.amber : TE_THEME.text.secondary),
      textAlign: 'center',
      textWrap: 'wrap',
    }),
  ).style({
    backgroundColor: TE_THEME.bg.panelSubtle,
    borderWidth: 1,
    borderColor: TE_THEME.border.hairline,
    borderRadius: TE_THEME.radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
  })

  const shutterBtn = UIButton(
    UIText(() => (scanningSig.value ? 'СКАНИРУЮ...' : 'СНЯТЬ')).style({
      fontSize: 13,
      fontWeight: 'bold',
      color: TE_THEME.text.onSignal,
    }),
  )
    .named('btn_scanner_capture')
    .style({
      flexGrow: 1,
      height: 44,
      backgroundColor: TE_THEME.accent.signal,
      borderRadius: TE_THEME.radius.md,
      justifyContent: 'center',
      alignItems: 'center',
      opacity: () => (canUseShutter() ? 1 : 0.42),
      pointerEvents: () => (canUseShutter() ? 'all' : 'none'),
      $pressed: { opacity: 0.78 },
    })
    .onClick(() => {
      void handleCapture()
    })

  const flipBtn = UIButton(
    UIText('🔄').style({
      fontSize: 16,
      color: TE_THEME.text.primary,
    }),
  )
    .named('btn_scanner_flip')
    .style({
      width: 52,
      height: 44,
      backgroundColor: TE_THEME.bg.surfaceElevated,
      borderWidth: 1,
      borderColor: TE_THEME.border.strong,
      borderRadius: TE_THEME.radius.md,
      justifyContent: 'center',
      alignItems: 'center',
      opacity: () => (canFlipCamera() ? 1 : 0.42),
      pointerEvents: () => (canFlipCamera() ? 'all' : 'none'),
      $pressed: { opacity: 0.75 },
    })
    .onClick(() => {
      void handleFlip()
    })

  const galleryBtn = UIButton(
    UIText('ГАЛЕРЕЯ').style({
      fontSize: 12,
      fontWeight: 'bold',
      color: TE_THEME.text.primary,
    }),
  )
    .named('btn_scanner_gallery')
    .style({
      flexGrow: 1,
      height: 40,
      backgroundColor: TE_THEME.bg.surface,
      borderWidth: 1,
      borderColor: TE_THEME.border.strong,
      borderRadius: TE_THEME.radius.md,
      justifyContent: 'center',
      alignItems: 'center',
      opacity: () => (scanningSig.value ? 0.45 : 1),
      pointerEvents: () => (scanningSig.value ? 'none' : 'all'),
      $pressed: { opacity: 0.75 },
    })
    .onClick(() => {
      void handleGallery()
    })

  const deskBtn = UIButton(
    UIText('🎲 СТОЛ').style({
      fontSize: 12,
      fontWeight: 'bold',
      color: TE_THEME.accent.amber,
    }),
  )
    .named('btn_scanner_desk')
    .style({
      flexGrow: 1,
      height: 40,
      backgroundColor: TE_THEME.bg.surface,
      borderWidth: 1,
      borderColor: TE_THEME.accent.amber,
      borderRadius: TE_THEME.radius.md,
      justifyContent: 'center',
      alignItems: 'center',
      opacity: () => (scanningSig.value ? 0.45 : 1),
      pointerEvents: () => (scanningSig.value ? 'none' : 'all'),
      $pressed: { opacity: 0.75 },
    })
    .onClick(handleDeskPick)

  const primaryControlsRow = UIRow(shutterBtn, flipBtn).style({
    gap: 8,
    alignItems: 'center',
  })

  const secondaryControlsRow = UIRow(galleryBtn, deskBtn).style({
    gap: 8,
    alignItems: 'center',
  })

  const modal = UIModal(
    headerRow,
    previewViewport,
    statusBar,
    primaryControlsRow,
    secondaryControlsRow,
  )
    .style({
      left: 16,
      right: 16,
      maxHeight: '90%',
      padding: 14,
      gap: 10,
      borderRadius: TE_THEME.radius.modal,
      backgroundColor: TE_THEME.bg.modal,
      borderWidth: 1,
      borderColor: TE_THEME.border.strong,
    })
    .onDismiss(() => {
      close()
      options.onClose?.()
    })

  const open = (): void => {
    errorSig.value = null
    scanningSig.value = false
    statusSig.value = DEFAULT_STATUS_TEXT
    isOpenSig.value = true

    if (typeof UICameraNode !== 'undefined' && UICameraNode.supported) {
      try {
        const camera = UICameraNode({ facingMode: facingSig.value }).style({
          width: '100%',
          height: 280,
        })
        camera.onError((err) => {
          const msg = err && typeof err.message === 'string' ? err.message : 'permission_or_hw'
          console.log(`[SCANNER] camera error=${msg}`)
          errorSig.value = 'Камера недоступна или нет доступа. Используй ГАЛЕРЕЯ или 🎲 СТОЛ.'
          activeCameraSig.value = null
        })
        activeCameraSig.value = camera
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        console.log(`[SCANNER] camera init err=${msg}`)
        errorSig.value = 'Не удалось запустить камеру. Используй ГАЛЕРЕЯ или 🎲 СТОЛ.'
        activeCameraSig.value = null
      }
    } else {
      activeCameraSig.value = null
      errorSig.value = 'Живая камера не поддерживается на этом экране. Нажми ГАЛЕРЕЯ или 🎲 СТОЛ.'
    }

    modal.show()
  }

  return {
    modal,
    open,
    close,
  }
}
