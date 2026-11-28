# Бэклог клиентского рантайма Pocket Collider (Участник A)

> Файл находится в зоне ответственности Участника A (`app/src/runtime/`) и ведётся как живой лог прогресса, багов/особенностей LeCodes SDK и ближайших задач.

---

## Текущий статус
- **Этап `0–6 ч` (Gate 0.5 — Android 60fps-спайк):** **ЗАКРЫТ** (проверено на Google Pixel 8, 60 FPS).
- **Этап `6–18 ч` (Ядро геймплея и физика):** **ЗАКРЫТ** (исправлен рассинхрон `Node2D.add()` / `updateBefore`, подтверждено на эмуляторе `Pixel_8_API_37` 59–60 FPS, `31/31` `[DBG_SYNC]`, `0` `[RESCUE]`, `128` `[ENTER]` в границах колбы).
- **Этап `18–30 ч` (Сок, звук и UI):** **ЗАКРЫТ** (`tsc`, `30/30` доменных тестов, `lecodes compile`, `lecodes app sync android`, Debug APK собран и проверен на `Pixel_8_API_37`).
- **Следующий этап:** `30–48 ч` — Интеграция с live HTTPS backend (`createLeCodesTransport`), слепой 30-секундный плейтест на реальном Android и публикация в LeStore.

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
11. **Фазы `updateBefore(dt)` / `update(dt)` и `enter`-коллбэк Box2D:** скорости/гравитацию подавать в `updateBefore(dt)`, `phys.enabled = false` не вызывать синхронно внутри `enter` (ставить в очередь до следующего `updateBefore`), не менять `root.scale` на теле с `Physics2D` (масштабировать визуальных детей), и при `gentle`-синтезе демпфировать `bounce` симметрично на обоих шарах (Box2D берёт `max(a, b)`). Подтверждено прогоном на `Pixel_8_API_37` (`31/31` `[DBG_SYNC]`, `9/9` `[DBG_TOUCH]` `maxDrift=0.00`, `0` `[RESCUE]`, `128` `[ENTER]` в колбе, 59–60 FPS).

---

## Следующие задачи (Backlog)

### Этап 30–48 ч: Полировка и релиз
- [ ] Интеграция с live HTTPS backend (`createLeCodesTransport` + постоянный `clientId` в `pocket_collider_v1:client_id`) + проверка оффлайн-фоллбэка.
- [ ] Слепой 30-секундный плейтест на реальном Android (Pixel 8: 60 FPS, проверка `repel` cut-line, проверка звука и `share()`).
- [ ] Публикация в LeStore + проверка QR-кода на чистом устройстве + запись экранного видео для Этапа 1.
