# Бэклог клиентского рантайма Pocket Collider (Участник A)

> Файл находится в зоне ответственности Участника A (`app/src/runtime/`) и ведётся как живой лог прогресса, багов/особенностей LeCodes SDK и ближайших задач.

---

## Текущий статус
- **Этап `0–6 ч` (Gate 0.5 — Android 60fps-спайк):** **ЗАКРЫТ** (проверено на Google Pixel 8, 60 FPS).
- **Этап `6–18 ч` (Ядро геймплея и физика):** **ЗАКРЫТ** (проверено на Android-эмуляторе `Jury_4GB`, `tsc` + `lecodes compile` + `lecodes render` + живой прогон APK).
- **Следующий этап:** `18–30 ч` — Сок, звук (`5+1 AudioPlayer`), полировка HUD, Кодекс и кульминация «Коллапс» + `share()`.

---

## Выполнено

### Этап 0–6 ч: Инициализация и 60fps-спайк
- [x] Инициализирован проект LeCodes в `app/` ([app.json](../../app.json), `lecodes update` → 287 типов в `app/.lecodes/types/`).
- [x] Реализована точка входа [main.ts](../../main.ts): предзагрузка 9 PNG-спрайтов (`Texture2D.load(asset(...))`), шрифт `Inter` (`Font2D.load`), загрузка `seed_graph.json`, `Physics2D.configure({ subSteps: 4 })`.
- [x] Собрана оффлайн-оболочка Android (`app/android/`) и Debug APK (`lecodes-android-sdk 2.14.9`, `lecodes-sdk-2d`).
- [x] **Результаты замера на Pixel 8:** стабильные **60 FPS** при 12 телах, `sprite.color` tint и 60Hz `Path2D`.

### Этап 6–18 ч: Ядро геймплея и физика
- [x] Починен поворот подписей (`fixedRotation: true` на `Physics2D`, вращается только `shapeSprite`) и границы колбы (единый замкнутый контур `Shape2D({ chain, loop: true, flip: true })` + усиленный `clampBodyToChamber`).
- [x] Перетаскивание шаров ([input.ts](input.ts)): мультитач `Map<pointerId>` через `ev.track`, хитбокс `1.45×R`, оффсет `+40 px` вверх от пальца, подавление отскока в `gentle`-зоне, бросок с `aim-assist ±12°`.
- [x] Пальцевая сингулярность ([input.ts](input.ts)): удержание пустоты `190 мс` → воронка притяжения + `Path2D`-кольцо.
- [x] 3 режима синтеза ([colliderGame.ts](colliderGame.ts)): `gentle` (`450 мс` + дуга `Path2D` с `80 мс` + гистерезис `50 мс`), `impact` (`>= 600 px/s` + hit-stop `40 мс` + `Camera2D` shake), `centrifuge` («Вихрь» burst `3.5 с` / cooldown `2 с`, ровно 1 пара за цикл).
- [x] «Плазма синтеза» (до 2 параллельных, минимум `450 мс`, иммунитет новичка `800 мс`, кап 12 объектов) + подключение `ReactionEngine` и `ProgressionEngine` (`app/src/domain/`) с немедленным сохранением в `localStorage` (`pocket_collider_v1:progress`).
- [x] 6 активных поведений ([behaviors.ts](behaviors.ts)): `gravity_well`, `repel` (строго игнорирует драг), `orbit` (velocity PD-контроллер с `linearDamping = 0`), `unstable` (таймер `4–6 с` + stagger `120 мс`), `chain_spark` (`TTL = 2` + `visited Set` + cooldown `1.5 с` + молнии `Path2D`), `time_slow` (`0.35×v` купол) + отправка `PhysicsEvent` в `ProgressionEngine`.
- [x] Базовый интерактивный HUD (активный квест, Резонанс %, счётчик открытий, горизонтальный скролл-док открытых элементов, «Вихрь», «Сброс», намёк при холостом отскоке).

---

## Найденные проблемы и особенности LeCodes Android SDK (2.14.9)

1. **`new Node2D({ ... })` ломает создание узла:** создавать `new Node2D()` без аргументов и задавать свойства отдельно.
2. **Геттер `Physics2D.gravity` вызывает `SIGSEGV`:** только записывать `Physics2D.gravity = [gx, gy]`.
3. **Свойство `z` и `System` опции:** задавать `z` после создания; поля `System` объявлять публичными.
4. **Статические стенки и `Shape2D.chain`:** `wall.position` / `Shape2D.origin` для отдельных `box`-стенок не всегда удерживали быстрые тела на Android 2.14.9. Единый замкнутый `Shape2D({ chain: [...], loop: true, flip: true })` (обход CCW) держит колбу надёжно и бесшовно.
5. **UI списки и `UIScrollable`:** в SDK нет `UIForEach`; динамические списки передаются функцией-рендерером `UIRow(() => items.value.map(...))`, горизонтальный скролл — `scrollDirection: 'horizontal'`.
6. **Эмулятор `-gpu swiftshader_indirect`:** софтверный OpenGL (`GFXSTREAM: set vao to self, no-op`) не рисует textured quads (`Sprite`/`Text2D`), но корректно рендерит `Path2D`, физику и весь UI HUD. Для проверки PNG-спрайтов использовать аппаратный GPU или реальный Android.
7. **CLI нюансы:** `lecodes render --frames 2` для headless-проверки сцен с бесконечным `update(dt)`.

---

## Следующие задачи (Backlog)

### Этап 18–30 ч: Сок, звук и UI
- [ ] Пул `5 + 1 AudioPlayer` (5 SFX с `cooldown 130 мс` + эмбиент с паузой на `app.pause`).
- [ ] Доработка визуальной полировки HUD: полоса прогресса Резонанса (`0–100%`), кнопка «Кодекс», цветовые бейджи элементов в доке.
- [ ] Оверлей «Кодекс» (список открытых элементов, их поведения/флейвор, открытые формулы, блокировка сцены + сброс активных жестов при открытии).
- [ ] Кульминация «Коллапс» (при 100% Резонанса: трещины `Path2D`, имплозия в центр, вспышка + `Camera2D` zoom-punch, рождение Супер-Артефакта, карточка итогов + `share()` + переход в свободную песочницу).

### Этап 30–48 ч: Полировка и релиз
- [ ] Интеграция с live HTTPS backend (`createLeCodesTransport`) + проверка оффлайн-фоллбэка.
- [ ] Слепой 30-секундный плейтест на реальном Android (60 FPS, `repel` cut-line).
- [ ] Публикация в LeStore + проверка QR-кода на чистом устройстве.
