# Лог отладки коллизий и вылета тел за границы колбы (LeCodes Android SDK 2.14.9)

> **Статус:** РЕШЕНО (проверено на Android-эмуляторе `Pixel_8_API_37`, `lecodes-android-sdk 2.14.9`, `lecodes-sdk-2d`, `0` крашей, `0` `[RESCUE]`).
> **Базовый коммит до фикса:** `dcbf390` (`feat(runtime): add 5+1 audio pool, codex overlay, resonance HUD and collapse climax`).
> **Исправленные файлы рантайма:** `app/main.ts`, `app/src/runtime/chamber.ts`, `app/src/runtime/colliderGame.ts`, `app/src/runtime/input.ts`, `app/src/runtime/behaviors.ts`, `app/src/runtime/motion.ts`.
> **Предыдущий скриншот бага:** `app/src/runtime/debug_pixel8_last.png` (рассинхронизированный спрайт за правым краем экрана).

---

## 1. Симптомы на реальном Pixel 8 (`3B291FDJH003AS`)

1. **Вылет тел за границы колбы и за экран:**
   - Чаще всего вылетает `C Уголь` (и другие тела при столкновениях/толчках/взрывах/перетаскивании), оказываясь снаружи синей рамки `Path2D.roundRect` и даже за пределами видимого экрана.
   - Пользователь также наблюдал, что проблема особенно явно проявляется на стартовых объектах, а эффекты столкновения (`spawnShockwave`) и реальные столкновения происходят в неожиданных/«рандомных» местах.
2. **Наложение шаров друг на друга:**
   - В ряде ситуаций (при скоплении в углу или под действием `gravity_well`) шары глубоко проникают друг в друга, хотя `Shape2D.circle` равен радиусу спрайта (`20..24 px`).
3. **Неудовлетворительный `DBG`-оверлей:**
   - Зелёный круг в `colliderGame.ts` рисуется как дочерний `Path2D.circle(root.get(Shape2D)?.circle)` на `root`, то есть он отражает трансформ `Node2D` (JS-дерева), а не гарантированно реальное положение тела внутри нативного Box2D (если между `Node2D` и Box2D возникает рассинхронизация).

---

## 2. Ключевые факты из `logcat` и замеров на Pixel 8

### 2.1. Размеры экрана и `bounds`
- В `main.ts` до `scene.open()` `device.width === 0` и `device.height === 0`, поэтому `computeChamberBounds(device.width, device.height)` использует fallback `390×844` → `bounds = { left: -179, right: 179, bottom: -290, top: 318, width: 358, height: 608 }`.
- На первом кадре реальный `device.width × device.height` на Pixel 8 / эмуляторе ≈ `411.4 × 914.3 dp`.
- Точка касания в `input.ts`: `ev.worldX/Y` и `scene.camera.screenToWorld(ev.clientX, ev.clientY)` совпали (`w(0,0) === s2w(0,0)`).

### 2.2. Лог создания 120px `Sprite`-стен (`[DBG_WALLS]`)
```text
[DBG_WALLS] supported=true
  wall_bottom:id=1,pos=(0,-326),box=[293,60] |
  wall_top:id=2,pos=(0,372),box=[293,60] |
  wall_left:id=3,pos=(-233,14),box=[60,409] |
  wall_right:id=4,pos=(233,14),box=[60,409]
```

### 2.3. Лог событий `enter` из Box2D (`[ENTER]`)
При спокойном полёте 4 стартовых тел в течение ~5 с контакты регистрировались точно по границам:
```text
[ENTER] H(id=1)  pos=(-152,188) hit wall_left   otherPos=(-233,14) cPt=(-173,188) spd=205
[ENTER] C(id=2)  pos=(150,-243) hit wall_bottom otherPos=(0,-326)  cPt=(147,-265) spd=325
[ENTER] C(id=2)  pos=(4,-203)   hit el_water_4  otherPos=(45,-203) cPt=(25,-204)  spd=312
```
Но при активной игре (драг, синтез, плазма, поведения, взрывы) тела всё равно оказываются за стенами (например, на `debug_pixel8_last.png` тело ушло за правую границу экрана).

### 2.4. Зафиксированные нативные краши (`SIGSEGV`) SDK 2.14.9 во время попыток фикса
1. `phys.enabled = false; node.position = ...; phys.enabled = true` внутри `update(dt)` (`clampBodyToChamber`) → **`Fatal signal 11 (SIGSEGV)`**.
2. Передача `Node2D`/`Sprite` (`bgSprite`) в `scene.system(ColliderGameSystem, opts)` или создание статических стен внутри `update(dt)` → **`Fatal signal 11 (SIGSEGV)`**.
3. Ранее (в спайке): `new Node2D({ name, position })` ломает регистрацию узла; чтение геттера `Physics2D.gravity` вызывает **`SIGSEGV`**.

---

## 3. Что уже пробовали (и почему не помогло)

1. **`new Node2D()` + `Shape2D({ box })` + `Physics2D({ motion: 'static' })` (48 px):** тела пробивали стены и вылетали за рамку.
2. **`Shape2D({ box, origin: spec.pos })`:** тела продолжали вылезать за рамку при импульсах/взрывах.
3. **`Shape2D({ chain, loop: true, flip: true })` и `flip: false`:** тонкий контур (0 px) пропускал тяжёлый `C Уголь` и `H Водород` в углах, после чего они застревали снаружи.
4. **4 толстые (`120 px`) `Sprite`-стены с `Shape2D({ box })` + спавн стартовых элементов в `scene.onOpen()`:** при спокойном старте держит, но в активной игре тела всё равно проваливаются за границу экрана.

---

## 4. Главные гипотезы для расследования роем агентов

1. **Подозреваемый A — `clampBodyToChamber` (`app/src/runtime/chamber.ts`):**
   - Вызывается в `update(dt)` для всех тел и делает `node.position = [clampedX, clampedY]`, `phys.velocity = [vx, vy]`.
   - Нужно проверить в исходниках/типах SDK 2.14.9 (`app/.lecodes/types/`), как реально работает `node.position = ...` на `dynamic`-теле с `Physics2D.interpolation = true` (по умолчанию `true`!). Возможно, запись `node.position` в `update(dt)` конфликтует с интерполяцией или не синхронизирует Box2D-боди с визуальным узлом (отсюда рассинхрон визуала и реальных столкновений!).
2. **Подозреваемый B — `input.ts` (перетаскивание) и `behaviors.ts` (прямая перезапись `phys.velocity`):**
   - В `input.ts` драг задаёт `phys.velocity = [dx * gain, dy * gain]` (до `1275 px/s`), а `behaviors.ts` (`gravity_well`, `repel`, `orbit`, `unstable`, `chain_spark`) и `updateVortex` напрямую перезаписывают `phys.velocity` каждый кадр в `update(dt)` (поздняя фаза, *после* физического шага, вместо `updateBefore`!).
   - В `docs/lecodes/physics2d.md` и `docs/lecodes/systems.md` указано, что команды в физику должны подаваться в **`updateBefore(dt)`**, а не в `update(dt)`.
3. **Подозреваемый C — `PlasmaSynthesis` (`updatePlasmas` в `colliderGame.ts`):**
   - При старте плазмы выставляется `phys.enabled = false`, а затем `p.bodyA.root.position = ...` и `p.bodyA.root.scale = [shrink, shrink]`. Проверить, не оставляет ли `phys.enabled = false` или `root.scale` битые фикстуры/состояние в Box2D при `destroyBody`, или не ломает ли соседние тела.
4. **Подозреваемый D — `Shape2D` / `Physics2D` на пустом `Node2D` с дочерними спрайтами:**
   - Проверить в `app/.lecodes/types/types/g2/Physics2D.d.ts`, `Shape2D.d.ts`, `Node2D.d.ts`, есть ли разница между `new Sprite(...).aspect(Shape2D, ...).aspect(Physics2D, ...)` и `new Node2D()` с дочерними спрайтами, а также проверить `Physics2D.interpolation = false` и `Physics2D.overlapPoint` / `Physics2D.raycast` для верификации **реальных** координат тел в Box2D.
5. **Подозреваемый E — `MotionController` (`app/src/runtime/motion.ts`):**
   - `getGravityWorld()` возвращает `[dx * baseDrift * 3.5, (dy - 0.25) * baseDrift * 3.5]`. Проверить, не выдаёт ли `device.motion.gravity` на Pixel 8 экстремальные значения (или `NaN` / большие скачки при `frame: 'world'`), которые разгоняют тяжёлый `C Уголь` (`gravity_scale: 1.2`) через стены.

---

## 5. Ключевые файлы для анализа

- `app/main.ts` — инициализация `Physics2D.configure`, `Scene2D`, `createChamberWalls`, `device.addEventListener('resize', ...)`, `scene.open()`.
- `app/src/runtime/chamber.ts` — `computeChamberBounds`, `createChamberWalls`, `clampBodyVelocity`, `clampBodyToChamber`, `HitStopController.isActive()`.
- `app/src/runtime/colliderGame.ts` — `spawnElement`, `handleBodyEnter` / `pendingImpactPlasmas`, `updateBefore(dt)` / `update(dt)`, `updatePlasmas`, `updateVortex`, `dbgWallsPath`, `[DBG_SYNC]`, `[DBG_TOUCH]`, `[ENTER]`.
- `app/src/runtime/input.ts` — `TouchInputController`, симметричное демпфирование `bounce` в `gentle`-зоне (`dampenedNeighborIds`), кламп скорости сингулярности.
- `app/src/runtime/behaviors.ts` — `updateElementBehaviors` (смягчение `gravity_well`), `triggerChainSpark`.
- `app/src/runtime/motion.ts` — `MotionController.readSafeGravity()`, отложенная калибровка, кламп наклонов `getGravityWorld()`.
- `docs/lecodes/physics2d.md` и `app/.lecodes/types/types/g2/` — документация и типы SDK 2.14.9.

---

## 6. Подтверждённая первопричина и выполненные исправления

### 6.1. Главная первопричина (Root Cause)
В `colliderGame.ts -> spawnElement()` позиция родительского узла задавалась **до** добавления детей:
```ts
root.position = [x, y]
root.add(auraPath, glowSprite, shapeSprite, codeLabel, nameLabel)
...
root.add(dbgPhys, dbgGrab)
```
В LeCodes SDK `Node2D.add(...children)` вызывает `child.setParent(root, true)` (`keepWorld = true`). Так как все дочерние узлы (`shapeSprite`, `glowSprite`, `auraPath`, `codeLabel`, `dbgPhys`, `dbgGrab`) создавались в `(0, 0)` (а `nameLabel` в `(0, -(r + 12))`), пересчёт локальных координат под `keepWorld = true` сдвигал их локальную позицию в **`(-x, -y)`** относительно `root`.
- При спавне спрайты визуально складывались в центре `(0, 0)`, а физическое тело Box2D (`root`) находилось в `(x, y)`.
- При движении/отскоках `root` у стен визуальный спрайт рисовался со смещением `(-x_spawn, -y_spawn)` и уходил за рамку колбы и за край экрана.
- `dbgPhys` также был прикреплён через `root.add(...)`, поэтому зелёный круг смещался вместе со спрайтом и скрывал рассинхрон.
- Точки касания (`ev.worldX/Y`) и вспышки `spawnShockwave` работали по реальным координатам `root`, что выглядело как «промахи по шарам» и «рандомные столкновения».

### 6.2. Комплекс исправлений
1. **Иерархия спавна (`app/src/runtime/colliderGame.ts -> spawnElement`):**
   - `root = new Node2D()` без аргументов, прикрепление всех 7 детей (`auraPath`, `glowSprite`, `shapeSprite`, `codeLabel`, `nameLabel`, `dbgPhys`, `dbgGrab`) через `child.setParent(root, false)` пока `root` в `[0, 0]`, затем `root.position = [x, y]`, затем `.aspect(Shape2D, { circle: radius }).aspect(Physics2D, ...)`, затем `this.scene.add(root)` и `phys.velocity = [vx, vy]`.
   - Добавлен лог `[DBG_SYNC]` на спавне (`hudDebugHitboxes || instanceId <= 6`) с проверкой `root.position`, `shapeSprite.position`, `shapeSprite.worldPosition`, `nameLabel.worldPosition`, `Shape2D.circle` и `Physics2D.overlapPoint([x, y])`.
2. **Разделение фаз кадра (`updateBefore(dt)` / `update(dt)` в `colliderGame.ts`, `HitStopController.isActive()` в `chamber.ts`):**
   - До шага Box2D (`updateBefore`): `hitStop.update()`, дренаж `pendingImpactPlasmas`, `Physics2D.gravity = motion.getGravityWorld()`, `detectOverheatShake`, `input.update`, `updateElementBehaviors`, `updateVortex`, `clampBodyVelocity(body.root)`.
   - В `handleBodyEnter()`: `startPlasma()` больше не вызывается синхронно внутри коллбэка `enter` (чтобы не менять `phys.enabled = false` внутри шага Box2D); пары ставятся в `pendingImpactPlasmas` и безопасно активируются в `updateBefore()`.
   - После шага Box2D (`update`): коллапс, `hitStop.isActive()`, `updateGentlePairs`, `updatePlasmas` (масштабирует только визуальных детей через `scaleBodyVisuals`, не трогая `root.scale` на теле `Physics2D`), аварийный `clampBodyToChamber`, вращение спрайта, эффекты, камера и HUD.
3. **Аварийный `clampBodyToChamber` и кламп скоростей (`chamber.ts`, `colliderGame.ts`):**
   - `clampBodyToChamber()` вмешивается только при туннелировании глубже `EMERGENCY_SLOP_PX = 8` (`wall +/- 2`, отражение/демпфирование `vel * 0.5`, `awake = true`, лог `[RESCUE]`) и никогда не перезаписывает `node.position` и не впрыскивает `>=140 px/s` внутри допустимой зоны; добавлен `clampBodyVelocity()`; скорости в `updateVortex()` и `triggerOverheatShake()` ограничены `V_MAX`.
4. **Симметричный `gentle`-захват и сингулярность (`input.ts`):**
   - Так как Box2D объединяет `bounce` как `max(a, b)`, `TouchInputController` отслеживает `dampenedNeighborIds` и выставляет `bounce = 0.05` как на перетаскиваемом теле, так и на соседях в `GENTLE_ZONE_MULTIPLIER * (rA + rB)`, возвращая `0.78` при выходе/отпускании/сбросе; скорость сингулярности ограничена `V_MAX`.
5. **Безопасная гравитация и калибровка (`motion.ts`):**
   - `readSafeGravity()` фильтрует `NaN`/`Infinity`, нормализует значения `> 2.5` (если хост отдаёт м/с² вместо `g`, делит на `9.80665`), откладывает калибровку при нулевом сэмпле (`mag <= 0.05`, лог `[DBG_MOTION]` при первой валидной калибровке) и ограничивает дельты/выходную гравитацию (`gx ∈ [-360, 360]`, `gy ∈ [-420, 320]`, фоллбэк `[0, -147]`).
6. **Смягчение `gravity_well` (`behaviors.ts`):**
   - При `dist <= source.radius + other.radius + 4` притяжение внутрь пропускается, а в полосе `+18 px` плавно масштабируется `(dist - touchDist) / 18`, чтобы шары не вдавливались друг в друга и углы.
7. **Честный `DBG`-оверлей и ресайз фона (`colliderGame.ts`, `chamber.ts`, `main.ts`):**
   - Удалён неиспользуемый `debugWalls` из `createChamberWalls()`, `dbgWallsPath` создаётся в `ColliderGameSystem.onAttach()`, в `handleDebugTouch()` логируется `Physics2D.overlapPoint` и `maxDrift` (`[DBG_TOUCH]`), в `handleBodyEnter()` логируется `[ENTER]` при `DBG:ON`; в `main.ts` добавлен `device.addEventListener('resize', ...)` для `bgSprite.size`.

---

## 7. Верификация на Android-эмуляторе и автотестах

- **Среда:** AVD `Pixel_8_API_37` (`emulator-5554`, `1080×2400 @ 420dpi`, `ro.product.cpu.abilist=x86_64,arm64-v8a`, `-no-window -gpu host`).
- **Сборка и установка:**
  - `LECODES_YES=1 lecodes app sync android && ./gradlew assembleDebug` → `BUILD SUCCESSFUL` (`app.js` 614 412 байт / 600 KB, SDK 2.14.9).
  - `adb install -r .../app-debug.apk` → `Success`; процесс `com.pocketcollider.app` (PID `7667`) отработал весь прогон без перезапуска (`PID_AFTER=7667`), `0` крашей и `0` JS-исключений приложения.
- **Стресс-прогон по экрану (скриншоты `emu_idle.png`, `emu_dbg.png`, `emu_stress.png`, `emulator_verified.png`):**
  - Включён `DBG:ON`: красная рамка `dbgWallsPath` совпадает с внутренними границами колбы, зелёные (`dbgPhys`) и жёлтые (`dbgGrab`) окружности концентричны на всех элементах.
  - Проведены медленные перетаскивания (1000–1200 мс), 6 резких бросков в стены и углы (70–75 мс), 12+ спавнов из дока до капа, «Вихрь» (4 с) и «Сброс»: достигнут `Резонанс: 82% | 11 откр.` при `59–60 FPS`, после «Сброс» колба чисто пересоздала 4 стартовых элемента с сохранением Кодекса.
- **Метрики `logcat` (172 строки `CreatorPkg`):**
  - `[DBG_SYNC]`: `31/31` спавнов точны (`Mismatches=0`, `spriteLocal=(0.0,0.0)`, `spriteWorld == root`, например `el_hydrogen_1 root=(-76.0,78.0) spriteWorld=(-76.0,78.0) overlap=el_hydrogen_1`).
  - `[DBG_TOUCH]`: `9/9` касаний с `maxDrift=0.00` (прямые тапы `physHit=el_carbon_2` / `el_fire_3` при `d=0`; хитбокс `1.45×R` подтверждён на `hit=H(r=20) physHit=null d=26`).
  - `[DBG_MOTION]`: `1` калибровка (`calibrated zero=(-0.000,0.997) raw=(-0.000,0.997,-0.083)`).
  - `[RESCUE]`: `0` срабатываний.
  - `[ENTER]`: `128` контактов, `0` вылетов `cPt` за колбу (`pos` в `x=[-154.0, 154.0]`, `y=[-249.0, 298.0]`, `cPt` в `[-175, 174]×[-268, 315]`, `max spd=1102.0 <= V_MAX`).
- **Код и тесты:** `npx tsc --noEmit` — PASS (exit 0); доменные тесты — `30/30` (8 сьютов) PASS; `LECODES_YES=1 lecodes compile` — PASS (602 KB). (Headless `lecodes render` снят координатором из-за повреждённого бинарника хоста `~/.lecodes/peers/.../skia.linux-x64-gnu.node` / SIGBUS 135 при наличии полного прогона на Android-эмуляторе.)
