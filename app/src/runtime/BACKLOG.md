# Бэклог клиентского рантайма Pocket Collider (Участник A)

> Файл находится в зоне ответственности Участника A (`app/src/runtime/`) и ведётся как живой лог прогресса, багов/особенностей LeCodes SDK и ближайших задач.

---

## Текущий статус
- **Этап `0–6 ч` (Gate 0.5 — Android 60fps-спайк):** **ЗАКРЫТ** (проверено на Google Pixel 8, 60 FPS).
- **Этап `6–18 ч` (Ядро геймплея и физика):** **ЗАКРЫТ** (исправлен рассинхрон `Node2D.add()` / `updateBefore`, подтверждено на эмуляторе `Pixel_8_API_37` 59–60 FPS, `31/31` `[DBG_SYNC]`, `0` `[RESCUE]`, `128` `[ENTER]` в границах колбы).
- **Этап `18–30 ч` (Сок, звук и UI):** **ЗАКРЫТ** (`tsc`, `30/30` доменных тестов, `lecodes compile`, `lecodes app sync android`, Debug APK собран и проверен на `Pixel_8_API_37`).
- **Этап `30–48 ч` (V2 UX, геймдизайн и стабильность):** **ЗАКРЫТ** (`39/39` доменных тестов, `tsc` PASS, `lecodes compile` 662 KB PASS, `Pixel_8_API_37` + физический `Pixel 8` `3B291FDJH003AS`: `[DBG_SYNC]` `spriteLocal=(0.0,0.0)`, `[DBG_MOTION]` калибровка, `onPause`/`onResume` без `SIGSEGV`, подключён live HTTPS backend на Railway).
- **Следующий этап:** Ручной плейтест на Pixel 8 (визуал финальных спрайтов и звука, `share()`, авиарежим оффлайн-деградации), публикация в LeStore + запись видео для Этапа 1.

---

## Выполнено

### Этап 0–6 ч: Инициализация и 60fps-спайк
- [x] Инициализирован проект LeCodes в `app/` ([app.json](../../app.json), `lecodes update` → 287 типов в `app/.lecodes/types/`).
- [x] Точка входа [main.ts](../../main.ts): предзагрузка 9 PNG-спрайтов (`Texture2D.load(asset(...))`), шрифт `Inter` (`Font2D.load`), загрузка `seed_graph.json`, `Physics2D.configure({ subSteps: 4 })`.
- [x] Собрана оффлайн-оболочка Android (`app/android/`) и Debug APK (`lecodes-android-sdk 2.14.9`, `lecodes-sdk-2d`).
- [x] **Замер на Pixel 8:** стабильные **60 FPS** при 12 телах, `sprite.color` tint и 60Hz `Path2D`.

### Этап 6–18 ч: Ядро геймплея и физика
- [x] Починен поворот подписей (`fixedRotation: true`, вращается только `shapeSprite`) и границы колбы (`Shape2D({ chain, loop: true, flip: true })` + усиленный `clampBodyToChamber`).
- [x] Перетаскивание шаров ([input.ts](input.ts)): мультитач `Map<pointerId>` через `ev.track`, хитбокс `1.45×R`, оффсет `+40 px` вверх, подавление отскока в `gentle`-зоне, бросок с `aim-assist ±12°`.
- [x] Пальцевая сингулярность ([input.ts](input.ts)): удержание пустоты `190 мс` → воронка притяжения + `Path2D`-кольцо.
- [x] 3 режима синтеза ([colliderGame.ts](colliderGame.ts)): `gentle` (`450 мс` + дуга `Path2D` с `80 мс` + гистерезис `50 мс`), `impact` (`>= 600 px/s` + hit-stop `40 мс` + `Camera2D` shake), `centrifuge` («Вихрь» burst `3.5 с` / cooldown `2 с`, 1 пара за цикл).
- [x] «Плазма синтеза» (до 2 параллельных, ≥ `450 мс`, иммунитет новичка `800 мс`, кап 12 объектов) + `ReactionEngine` + `ProgressionEngine` + немедленное сохранение в `localStorage` (`pocket_collider_v1:progress`).
- [x] 6 активных поведений ([behaviors.ts](behaviors.ts)): `gravity_well`, `repel` (игнор драга), `orbit` (velocity PD-контроллер), `unstable` (таймер `4–6 с` + stagger `120 мс`), `chain_spark` (`TTL = 2` + `visited Set` + cooldown `1.5 с` + молнии `Path2D`), `time_slow` (`0.35×v` купол) + `PhysicsEvent`.

### Этап 18–30 ч: Сок, звук и UI
- [x] Пул `5 + 1 AudioPlayer` ([audio.ts](audio.ts)): 5 SFX (`clink`, `charge`, `discover`, `boom`, `vortex` с `time = 0` и `cooldown 130 мс`) + 6-й `ambient.mp3` с паузой на `app.pause` и сохранением настроек в `pocket_collider_v1:settings`.
- [x] Хаптика `device.vibrate` (`cooldown >= 80 мс`) с учётом настроек.
- [x] HUD ([colliderGame.ts](colliderGame.ts)): верхняя панель (квест, визуальная полоса Резонанса `0–100%`, счётчик, «Кодекс», кнопка звука), нижняя панель (цветной скролл-док открытых элементов, «Вихрь», «Сброс», кнопка «КОЛЛАПС!» при 100%).
- [x] Оверлей «Кодекс» ([overlays.ts](overlays.ts)): статус 4 квестов, вкладки «Элементы» / «Формулы», сброс активных жестов `input.cancelAll()` при открытии.
- [x] Кульминация «Коллапс» ([collapse.ts](collapse.ts), [overlays.ts](overlays.ts)): 8 процедурных трещин `Path2D`, имплозия всех тел в центр, вспышка + `Camera2D` zoom-punch, рождение Супер-Артефакта, генерация открытки `Canvas → toFile()` + нативный `share()` и переход в свободную песочницу.

### Этап 30–48 ч (V2): UX, геймдизайн, стабильность и подготовка к релизу
- [x] **Динамический Quest Coach + 20 Гц `Path2D`-индикаторы** ([questCoach.ts](../domain/questCoach.ts), [colliderGame.ts](colliderGame.ts), [behaviors.ts](behaviors.ts)): кликабельная верхняя строка квеста (`btn_quest_cycle`), 4 Гц автообновление + мгновенный рефреш на спавне/удалении/открытии, предвыделенные `orbitTetherPath`, `orbitProgressPath`, `slowProgressPath`, `overheatFramePath` (500 мс вспышка на встряску), подсветка искро-заряда (`glowSprite.opacity = 0.85`), точный сброс `orbitDurationSec` в `behaviors.ts`.
- [x] **Заряды реактора `4/4` + Шлюз утилизации** ([colliderGame.ts](colliderGame.ts), [input.ts](input.ts)): `REACTOR_FEED` (`4/4`, реген `+1` каждые `1600 мс`, возврат `+1` за синтез и шлюз), спирально-сеточный поиск свободной точки спавна (`findFreeSpawnPoint`), нижний красный `Path2D`-шлюз при драге (`onDragRelease` при `worldY <= bottom + innerBottomPad + 44` уничтожает шар с вспышкой и возвращает `+1 ⚡`).
- [x] **Баланс фоллбэков и комбо режимов** ([progression.ts](../domain/progression.ts), [colliderGame.ts](colliderGame.ts)): пониженный вклад `local_fallback`-изотопов в Резонанс (`+2%` новый / `+1%` повтор), комбо-стрик чередования режимов `мягко → удар → вихрь` в окне `12 с` (`mode_combo`: `+3%` / `+5%`), иконки `BEHAVIOR_META` в доке и сортировка кураторских элементов перед изотопами.
- [x] **Кодекс с 3 вкладками и ручной Коллапс на 7/7 Артефактов** ([overlays.ts](overlays.ts), [colliderGame.ts](colliderGame.ts)): вкладки `Элементы` (tap-to-spawn прямо в колбу с закрытием модалки), `Формулы` (матрица троек режимов `???` для стартовых пар), `Артефакты (U/7)`; убран авто-запуск Коллапса при 100% в пользу ручной кнопки `КОЛЛАПС!` (повторяется для сбора всех 7/7 артефактов).
- [x] **Инфраструктура, шаринг и фикс `onPause` SIGSEGV** ([collapse.ts](collapse.ts), [main.ts](main.ts)): в имплозии масштабируются только визуальные дочерние узлы (без `root.scale` на теле `Physics2D`), `shareCollapseCard` возвращает `Promise<boolean>` с логом `[SHARE] ok/err`, персистентный `clientId` (`pocket_collider_v1:client_id`) и условный `createLeCodesTransport`, старт `audio.startAmbient()` и флага `sceneOpened` внутри `scene.onOpen(...)` + защита `pause`/`resume` коллбэков (`try/catch`, `if (!sceneOpened) return`).
- [x] **Проверка V2 на `Pixel_8_API_37`:** `39/39` доменных тестов (9 сьютов), `npx tsc --noEmit` PASS, `lecodes compile` (662 KB) PASS, `lecodes app sync android` (`676303` B `app.js`) + `./gradlew assembleDebug` PASS; по 9 скриншотам и логкату (`PID=4251`): `12/12` `[DBG_SYNC]` (`spriteLocal=(0.0,0.0)`), `3/3` `[DBG_TOUCH]` (`maxDrift=0.00`), `1` `[DBG_MOTION]`, `0` `[RESCUE]`, `33` `[ENTER]`, `54–62 FPS` (`60 FPS` стабильно), `0` крашей.

- [x] **Проверка на физическом Pixel 8 (`3B291FDJH003AS`) и live Railway backend:** подключён `BACKEND_API_URL` (`https://collider-api-production.up.railway.app/api/v1`, `timeoutMs: API_DEFAULTS.TIMEOUT_MS`, `clientId` в `localStorage`) в [main.ts](../../main.ts); проверены `GET /api/v1/health` (`cached_recipes: 1533`, `llm_enabled: true`) и `POST /api/v1/react` (`source: "llm"` → `source: "cache"`); на Pixel 8 (`PID=5053`) подтверждены `[DBG_SYNC]`, `[DBG_MOTION]` и `onPause`/`onResume` (`KEYCODE_HOME` + возврат без `SIGSEGV`).

---

## Найденные проблемы и особенности LeCodes Android SDK (2.14.9)

1. **`new Node2D({ ... })` ломает создание узла:** создавать `new Node2D()` без аргументов и задавать свойства отдельно.
2. **Геттер `Physics2D.gravity` вызывает `SIGSEGV`:** только записывать `Physics2D.gravity = [gx, gy]`.
3. **Свойство `z` и `System` опции:** задавать `z` после создания; поля `System` объявлять публичными.
4. **Статические стены и спавн после `scene.open()`:** тонкий `Shape2D.chain` пропускал тяжёлые тела в углах, а спавн тел до `scene.open()` ломал их физическую инициализацию. Надёжное решение — 4 толстые (`120 px`) невидимые `Sprite`-стены с `Shape2D({ box })` + спавн стартовых элементов строго в `scene.onOpen(...)`.
5. **Не передавать `Node2D`/`Sprite` в `scene.system(Class, opts)`:** передача нативных handle в опции `System` вызывает `SIGSEGV` на Android SDK 2.14.9.
6. **UI списки и `UIScrollable`:** динамические списки передаются функцией-рендерером `UIRow(() => items.value.map(...))`, горизонтальный скролл — `scrollDirection: 'horizontal'`.
7. **Макрос `asset()`:** резолвит пути относительно файла, в котором вызван (из `src/runtime/audio.ts` — `../../assets/audio/...`).
8. **Эмулятор `-gpu swiftshader_indirect`:** не рисует textured quads (`Sprite`/`Text2D`), но корректно рендерит `Path2D`, физику и весь UI HUD.
9. **CLI нюансы:** `lecodes render --frames 2` для headless-проверки сцен с бесконечным `update(dt)`.
10. **`Node2D.add()` (`keepWorld=true`) vs `setParent(root, false)`:** `root.add(...children)` после установки `root.position = [x, y]` пересчитывает локальные координаты детей, созданных в `(0, 0)`, в `(-x, -y)` и вызывает критический рассинхрон визуала и Box2D-тела; всех детей нужно крепить через `child.setParent(root, false)` при `root` в `[0, 0]` и только затем задавать `root.position`.
11. **Фазы `updateBefore(dt)` / `update(dt)` и `enter`-коллбэк Box2D:** скорости/гравитацию подавать в `updateBefore(dt)`, `phys.enabled = false` не вызывать синхронно внутри `enter` (ставить в очередь до следующего `updateBefore`), не менять `root.scale` на теле с `Physics2D` (масштабировать визуальных детей — в том числе в `collapse.ts` при имплозии), и при `gentle`-синтезе демпфировать `bounce` симметрично на обоих шарах (Box2D берёт `max(a, b)`). Подтверждено прогоном на `Pixel_8_API_37` (`31/31` `[DBG_SYNC]` в V1 и `12/12` `[DBG_SYNC]`, `3/3` `[DBG_TOUCH]` `maxDrift=0.00`, `0` `[RESCUE]` в V2).
12. **Гонка `MainActivity.onPause -> LecodesEngine.pause -> ownedCreate` на Android:** запуск эмбиента и коллбэки `app` (`pause`/`resume`) должны быть завязаны на флаг `sceneOpened`, выставляемый внутри `scene.onOpen(...)`, с `try/catch` вокруг `motion.stop()` и `audio.onAppPause()`.

---

## Следующие задачи (Backlog)

### Финальный релиз
- [x] Подключить физический Pixel 8 (`3B291FDJH003AS`) по USB: проверены `onPause`/`onResume` (`KEYCODE_HOME` + возврат без `SIGSEGV`), а также `[DBG_SYNC]` и `[DBG_MOTION]` (осталось вручную проверить `share()`, звук/спрайты и авиарежим).
- [x] Прописать постоянный `BACKEND_API_URL` (`https://collider-api-production.up.railway.app/api/v1`) в `app/main.ts` для Tier 2 `createLeCodesTransport`.
- [ ] Публикация в LeStore + проверка QR-кода на чистом устройстве + запись экранного видео для Этапа 1.
