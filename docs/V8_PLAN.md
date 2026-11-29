# Pocket Collider V8 — Финальный план доработок (Портрет, Гравитация и Орбита, Мутаторы, Обрезка имён)

> Цель V8 (финальный релизный проход за ~9 часов до сдачи, без изменений бэкенда): зафиксировать строго портретный режим на Android/LeStore, вывести скрытую физику гравитации и орбит на ранний этап игры, ослабить агрессивную физику мутаторов с переработкой их UI в сдержанной эстетике Teenage Engineering / Braun и устранить визуальное переполнение длинных имён элементов вроде «Карстовая Воронка» на клиенте.

---

## 1. Фиксация портретной ориентации (Portrait-Only Lock)

### Проблема (V7)
* В `app/app.json` уже задано `"orientation": "portrait"`, однако в `app/android/app/src/main/AndroidManifest.xml` у `.MainActivity` отсутствует `android:screenOrientation="portrait"`, а в `app/main.ts` не вызывается рантаймовый `app.setOrientation('portrait')`.
* При повороте телефона Android переворачивает интерфейс в альбомный режим, под который колба и HUD не рассчитаны.

### Решение
1. В `app/android/app/src/main/AndroidManifest.xml` на `<activity android:name=".MainActivity" ...>` добавить `android:screenOrientation="portrait"` (файл не перезаписывается при `lecodes app sync`).
2. В `app/main.ts` при старте `main()` добавить защищённый вызов нативного API LeCodes:
   ```ts
   try {
     app.setOrientation('portrait')
   } catch {
     // Ignore on hosts without orientation lock support
   }
   ```
   Это гарантирует блокировку портретного режима и в standalone APK, и при запуске через QR-код в LeStore.
3. Опционально там же в `app/main.ts` вызвать `try { app.setKeepAwake(true) } catch {}`, чтобы экран телефона не гас при наклонах и наблюдении за орбитами.

*Ключевые файлы:* `app/android/app/src/main/AndroidManifest.xml`, `app/main.ts`.

---

## 2. Раннее знакомство игрока с гравитацией и орбитой (`gravity_well` + `orbit`)

### Проблема (V7)
* В движке уже есть эффектные физические поведения: `gravity_well` (`◎`) и `orbit` (`↻` с визуальной связкой `orbitTetherPath`), и они открываются уже на глубине 1 (`Земля + Земля (Вихрь) → Планета ◎`, `Вода + Вода (Вихрь) → Водоворот ◎`, `Воздух + Воздух (Вихрь) → Торнадо ↻`, `Воздух + Огонь (Вихрь) → Огненный смерч ↻`) и глубине 2 (`Камень + Планета → Луна ↻`, `Огонь + Плазма → Солнце ◎`).
* Однако ни онбординг (`getOnboardingGoal`), ни первые заказы никак не подводят игрока к созданию грави-ядра и орбиты — многие игроки даже не узнают, что шары умеют вращаться на орбите.
* Кроме того, в `app/src/runtime/behaviors.ts` элемент с поведением `orbit` сейчас никак не проявляет орбитальное движение, если в колбе ещё нет отдельного `gravity_well`.

### Решение (без ломки существующих тестов и индексов `0..2`)
1. **Подсказка-ориентир на Шаге 3 онбординга (`centrifuge` в `app/src/domain/questCoach.ts`):**
   * Обновить текст шага: `«Нажми «Вихрь» (попробуй Земля+Земля → Планета ◎ или Воздух+Воздух → Торнадо ↻)»`.
   * Засчитывается по-прежнему **любое** слияние через Вихрь, чтобы не затягивать и не усложнять онбординг.
2. **Гарантированный ранний «Орбитальный» заказ (Guided #4, индекс `3`, сразу после Чит-сканера в `app/src/domain/orders.ts`):**
   * Индексы `0..2` (`ord_01_spider`, `ord_02_cat_3am`, `ord_03_cheat_scanner`) **не менять**, чтобы все текущие тесты заказов остались зелёными.
   * Поставить на позицию Guided #4 заказ `ord_04_mini_orbit` («Диспетчер орбиты»):
     * `prompt` / `shortPrompt`: *«Запусти мини-космос! Собери Планету (Земля+Земля в Вихре) или Торнадо (Воздух+Воздух в Вихре)»*.
     * `preferredBehaviors: ['orbit', 'gravity_well']`.
     * `preferredKeywords: ['планет', 'лун', 'орбит', 'торнад', 'смерч', 'космос', 'звезд', 'солнц', 'водоворот', 'гора', 'дыра']`.
3. **Соло-поведение для `orbit` в `app/src/runtime/behaviors.ts`:**
   * Если в колбе есть `orbit`-шар, но ещё нет ни одного `gravity_well`, позволить ему мягко выходить на круговую орбиту вокруг ближайшего тяжёлого/не-орбитального шара (или центра колбы при одиночном спавне) с пониженной тягой и аккуратной связкой `orbitTetherPath`.
   * Как только в колбе появляется `gravity_well`, `orbit`-шары приоритетно пристёгиваются к нему. Игрок увидит магию орбит сразу при создании первого `Торнадо`, `Огненного смерча`, `Радуги` или `Луны`.
4. **Одноразовый wow-баннер при первом открытии физик (`app/src/runtime/colliderGame.ts`):**
   * Первое открытие `gravity_well`: `«◎ Грави-ядро притягивает шары! Сделай ↻ Орбиту (Воздух+Воздух в Вихре), чтобы закрутить спутник!»`
   * Первое открытие `orbit`: `«↻ Орбита запущена! Положи рядом ◎ Грави-ядро (Земля+Земля в Вихре) — шары встанут в систему!»`

*Ключевые файлы:* `app/src/domain/questCoach.ts`, `app/src/domain/orders.ts`, `app/src/runtime/behaviors.ts`, `app/src/runtime/colliderGame.ts`, `tests/domain/orders.test.ts`.

---

## 3. Ослабление физики мутаторов и аппаратный редизайн их UI

### Проблема (V7)
1. **Слишком агрессивная физика мутаторов:** при выборе мутатора после Коллапса шары в колбе начинают хаотично летать с огромной скоростью и бесконечно сталкиваться (особенно `explosive_bounce` с упругостью `0.89` и разгоном `* 1.18 + 35` на каждом контакте со стенами и между шарами; `antigravity` с жёсткой тягой к потолку; `heavy_anvil` с `×2.2`). Поток коллизий и вспышек вызывает подлагивания и мешает управлять колбой.
2. **Кислотно-неоновый интерфейс мутаторов:** в `createMutatorModal` (`app/src/runtime/orderOverlays.ts`) огромные ярко-цветные плашки `68×44`, кричащие неоновые рамки на всю карточку и перегруженная строка флейвора элемента. Аналогичный «ядовитый» цветной бейдж висит в шапке HUD (`🔥 БОУНС`, `🧲 МАГНИТ`). Это ломает сдержанный аппаратный стиль Teenage Engineering / Braun.

### Решение — Часть 3A: Умеренная, тактильная физика мутаторов
* При вызове `syncActiveMutatorModifiers()` (активация/смена мутатора) мягко демпфировать текущие скорости всех свободных шаров (`× 0.45`), чтобы переход не провоцировал мгновенную «взрывную» карусель столкновений.
* Новые сбалансированные коэффициенты (`app/src/runtime/colliderGame.ts`, `app/src/runtime/behaviors.ts`, описания в `app/src/domain/mutators.ts`):
  * **`explosive_bounce` («Взрывные отскоки»):**
    * `EXPLOSIVE_BOUNCE_RESTITUTION`: `0.89 → 0.83`
    * `EXPLOSIVE_BOUNCE_COOLDOWN_MS`: `700 → 1300`
    * `EXPLOSIVE_BOUNCE_MIN_SPEED`: `85 → 150`
    * `EXPLOSIVE_BOUNCE_SPEED_CAP`: `520 → 380`
    * Формула ускорения: `speed * 1.18 + 35 → speed * 1.08 + 18`
    * **Убрать буст на столкновениях шар↔шар** (оставить мягкий пинбол-толчок только при ударе о стенки колбы!).
  * **`antigravity` («Антигравитация»):**
    * Снизить тягу вверх с `rawGy + (0.26 + BASE_DRIFT_G) * 980` (`[-320, 420]`) до плавной невесомости `rawGy + (0.09 + BASE_DRIFT_G) * 980`, clamp `[-180, 160]`.
  * **`heavy_anvil` («Чугунный пресс»):**
    * Множитель гравитации: `×2.2 → ×1.45`, clamp `[-720, 320] → [-380, 220]`.
    * `HEAVY_ANVIL_IMPACT_SPEED`: `440 → 500`.
  * **`hyper_magnet` («Гипер-магнит»):**
    * `setSingularityMultipliers(2.0, 1.6) → setSingularityMultipliers(1.35, 1.25)`.
  * **`turbo_vortex` («Турбо-вихрь»):**
    * `vortexScale`: `1.6 → 1.25`, кулдаун: `×0.5 → ×0.65`.
  * **`chain_chaos` («Цепной хаос»):**
    * `SPARK_CHAOS_RADIUS_SCALE`: `1.45 → 1.2`, `SPARK_CHAOS_COOLDOWN_MS`: `900 → 1400`, импульс искр в режиме хаоса снизить до `0.65×` (~350 px/s).
* Обновить строки `description` в `app/src/domain/mutators.ts` под актуальные значения (`×1.45`, `×1.35`, `1.25×` и т.д.).

### Решение — Часть 3B: Аппаратный TE/Braun-редизайн модалки и бейджа мутаторов
1. **Приглушённая эмалевая палитра в `app/src/domain/mutators.ts`:**
   * Заменить неоновые цвета `accentColor` на тёплые приглушённые эмалевые акценты TE/Braun (терракота `#C85A32`, приглушённый кобальт `#4F86A8`, охра `#C28A32`, шалфей `#4D9E7A`, графитовый аметист `#8A6FB8`, тёплый янтарь `#D4913B`).
2. **Чистая карточка мутатора в `createMutatorModal` (`app/src/runtime/orderOverlays.ts`):**
   * Убрать кричащий `68×44` сплошной цветной блок слева и неоновую обводку по периметру карточки.
   * Карточка: матовая поверхность `TE_THEME.bg.surface`, спокойная рамка `1 px` `TE_THEME.border.hairline`, слева — тонкая вертикальная эмалевая полоска-маркер шириной `4 px` (`mut.accentColor`).
   * Чёткая 3-уровневая иерархия текста внутри:
     1. Верхняя строка (`UIRow`, `justifyContent: 'space-between'`): название заглавными (`ЧУГУННЫЙ ПРЕСС`, `12.5px bold`) + справа компактная тёмная аппаратная пилюля с цветной LED-точкой (`● ПРЕСС`, фон `TE_THEME.bg.surfaceElevated`, рамка `TE_THEME.border.strong`).
     2. Средняя строка: краткое правило физики (`11px`, `TE_THEME.text.secondary`).
     3. Нижняя компактная плашка (`TE_THEME.bg.panelSubtle`, `paddingHorizontal: 8, paddingVertical: 4`, `borderRadius: sm`): лаконично `+ [Cf] Кофе` (убрать длинный флейвор элемента!) или `✓ Деньги · уже открыт` в `TE_THEME.text.muted`.
   * Внизу модалки добавить сдержанную кнопку `Оставить обычную физику` (вызывает `onSkip` и закрывает модалку без навязывания мутатора).
3. **Спокойный бейдж мутатора в верхнем HUD (`app/src/runtime/colliderGame.ts`):**
   * Заменить сплошную кислотную заливку `hudMutatorBadge` на тёмную аппаратную кнопку в едином стиле с `Кодекс` и `Звук` (`TE_THEME.bg.surfaceElevated`, рамка `1 px` `hudMutatorColor`, цветная LED-точка + текст `TE_THEME.text.primary`).

*Ключевые файлы:* `app/src/domain/mutators.ts`, `app/src/runtime/orderOverlays.ts`, `app/src/runtime/colliderGame.ts`, `app/src/runtime/behaviors.ts`, `tests/domain/mutators.test.ts`.

---

## 4. Исправление переполнения длинных имён элементов на фронте («Карстовая Воронка» и др.)

### Проблема (чисто фронтенд, бэкенд не трогаем)
* На скриншоте Pixel 8 название элемента `Карстовая Воронка` в 5-м слоте нижнего быстрого дока (`btn_dock_recent`) вылезает за левую и правую границы карточки.
* Причина в Yoga/Flexbox-вёрстке `app/src/runtime/colliderGame.ts` (`recentQuickBtn` и `starterDockButtons`): у родительского `UIButton` стоит `flexDirection: 'column', alignItems: 'center'` без `overflow: 'hidden'`, а у дочернего `UIText` нет `width: '100%'` / `maxWidth: '100%'`. Из-за этого центрированный текст растягивается на полную ширину строки и `textOverflow: 'ellipsis'` никогда не срабатывает.

### Решение (аудит всех карточек, чипов и подписей)
1. Добавить общую чистую утилиту `truncateLabel(text: string, maxChars: number): string` (без `Intl`, безопасная обрезка по символам с добавлением `'…'`) поверх CSS-обрезки.
2. **Нижний быстрый док (`app/src/runtime/colliderGame.ts` — `starterDockButtons` и `recentQuickBtn`):**
   * На сами `UIButton` добавить `overflow: 'hidden'`.
   * На `UIText` имени добавить `width: '100%'`, `maxWidth: '100%'`, сохранив `textAlign: 'center', textWrap: 'nowrap', lineClamp: 1, textOverflow: 'ellipsis'`.
   * Дополнительно прогонять `recentQuickElement.value.name` через `truncateLabel(..., 10)` для предсказуемого вида даже в узком слоте.
3. **Шторка элементов (`app/src/runtime/elementTray.ts` — `buildElementCard`):**
   * На `tray_card_${el.id}` добавить `overflow: 'hidden'`, на `UIText(el.name)` добавить `width: '100%'`, `maxWidth: '100%'`, чтобы длинные сгенерированные названия не распирали 3-колоночную сетку.
4. **Кодекс и карточки заказов (`app/src/runtime/overlays.ts`, `app/src/runtime/orderOverlays.ts`):**
   * Проверить все `UIText` с `el.name`: однострочные чипы ограничить `width: '100%', overflow: 'hidden', lineClamp: 1, textOverflow: 'ellipsis'`; заголовки в модалках должны иметь `flexShrink: 1, minWidth: 0, textWrap: 'wrap'`.
5. **Подпись шара внутри колбы (`Text2D` в `colliderGame.ts`):**
   * Ограничить выводимую подпись шара через `truncateLabel(el.name, 22)`, чтобы длинные названия не выходили за рамку колбы у стенок.

*Ключевые файлы:* `app/src/runtime/colliderGame.ts`, `app/src/runtime/elementTray.ts`, `app/src/runtime/overlays.ts`, `app/src/runtime/orderOverlays.ts`.

---

## 5. План распределения роя (3 воркера, минимум квоты) и финальный чеклист перед сдачей

### Компактный рой (`workspace: "inherit"`, непересекающиеся файлы)
1. **`physics-and-orbit`**: `app/android/app/src/main/AndroidManifest.xml`, `app/main.ts`, `app/src/domain/questCoach.ts`, `app/src/domain/orders.ts`, `app/src/domain/mutators.ts`, `app/src/runtime/behaviors.ts` (фиксация портрета, ослабление констант/текстов мутаторов + TE-цвета, соло-орбита + онбординг/заказ орбиты).
2. **`ui-mutators-and-overflow`**: `app/src/runtime/orderOverlays.ts`, `app/src/runtime/elementTray.ts`, `app/src/runtime/overlays.ts` (TE-редизайн модалки мутаторов + полный аудит обрезки имён в шторке, Кодексе и оверлеях).
3. **`collider-integrator`** (после или синхронно с `physics-and-orbit`): `app/src/runtime/colliderGame.ts` (новые константы мутаторов, демпфирование `× 0.45`, аппаратный бейдж мутатора в HUD, wow-баннеры для `gravity_well`/`orbit`, `overflow: 'hidden'` + `width: '100%'` + `truncateLabel` на доке и `Text2D`).

### Чеклист финальной верификации
* `npx tsx --test tests/domain/*.test.ts` — 0 падений.
* `cd app && npx tsc --noEmit && LECODES_YES=1 lecodes compile && LECODES_YES=1 lecodes app sync`.
* `cd app/android && ./gradlew assembleDebug` + `adb install -r ...` на Pixel 8.
* Ручная проверка на телефоне:
  1. Поворот устройства на 90° не поворачивает интерфейс.
  2. Сборка `Планеты` (`Земля+Земля` в Вихре) / `Торнадо` (`Воздух+Воздух` в Вихре) наглядно показывает орбиту и подсказку.
  3. Модалка и бейдж мутатора выглядят чисто (без неона), а активация мутатора после Коллапса ощущается управляемой и без лагов.
  4. Длинные имена вроде `Карстовая Воронка` аккуратно помещаются с `…` в быстром доке, шторке элементов и Кодексе.
* Финал по правилам трека: публикация в LeStore, тест запуска по QR-коду с чистого устройства, запись экранного видео для Этапа 1.
