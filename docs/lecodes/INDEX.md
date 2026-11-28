# Локальная документация LeCodes SDK (`docs/lecodes/`)

> Срез официальных `.md`-страниц с `https://le.codes/docs/...` для агентной разработки **Pocket Collider** (без 3D/AR-разделов).
> Точные сигнатуры и типы всегда сверяй в `.lecodes/types/` (появляются после `lecodes init` / `lecodes update`).

## База и CLI для агентов
- [agents.md](agents.md) — **читать первым**: правила CLI для агентов (`--yes`, `LECODES_YES=1`, цикл `render` → `test`, MCP-редакторы).
- [conventions.md](conventions.md) — конвенции SDK: логические пиксели, события, отсутствие top-level `await`, цвета.
- [globals.md](globals.md) — глобальные функции хоста (`asset()`, таймеры, import-free модель).

## 2D-движок и физика
- [scene2d.md](scene2d.md) — `Scene2D`, порядок отрисовки (`renderPriority`, `z`, `ySort`), особенность старта 2D на Android.
- [node2d.md](node2d.md) — `Node2D`, иерархия, трансформы, `animateTo`/`animateFrom`.
- [camera2d.md](camera2d.md) — `Camera2D`, `position`, `zoom`, `rotation`, `screenToWorld` / `worldToScreen`.
- [sprite.md](sprite.md) — `Sprite`, tint через `color`, `opacity`, `flipX`.
- [texture2d.md](texture2d.md) — `Texture2D.load(...)` и предзагрузка атласов.
- [physics2d.md](physics2d.md) — `Physics2D`, `Shape2D` (вешать до `Physics2D`), `mass`, `gravityScale`, `linearDamping`, `bullet`, `subSteps`.
- [path2d.md](path2d.md) — векторный `Path2D` (дуги заряда, поля, молнии, трещины Коллапса).
- [text2d.md](text2d.md) — подписи `Text2D` в 2D-сцене.
- [canvas.md](canvas.md) — `Canvas` и `Bitmap` (использовать только для оффлайн/экспорта, не в рантайме синтеза).

## Runtime, сенсоры, звук, сеть и UI
- [device.md](device.md) — `device.motion` (`gravity`, `attitude`, `recenter`), `device.vibrate(style)`, `device.platform`, отсутствие `Intl` на Android.
- [touch.md](touch.md) — `touchstart`, `ev.track({ onMove, onEnd, onCancel })`, `ev.pointerId`, `ev.worldX`/`ev.worldY`, `trackGesture`.
- [media.md](media.md) — `AudioPlayer` (`player.time = 0`, `volume`, `loop`, `completed`; на всех хостах работают `.mp3` и `.wav`).
- [network.md](network.md) — `fetch` (синхронные `res.json()`/`res.text()`/`res.bytes()`, нет `res.ok` и `res.headers`), `FormData`, `WebSocket`.
- [files-share.md](files-share.md) — `share()` (открытка Супер-Артефакта), `File`, `files`.
- [storage.md](storage.md) — `localStorage` для сохранения Кодекса и прогресса.
- [app.md](app.md) — жизненный цикл приложения (`pause`/`resume` для остановки эмбиента), ориентация экрана.
- [signals.md](signals.md) — `signal`, `computed`, `effect`, `.stored(key)`.
- [systems.md](systems.md) — `System` (`onAttach`, `update(dt)`, `updateBefore`).
- [widget.md](widget.md) — `UIWidget` поверх `Scene2D` (`scene.widgets(...)`) и перехват тачей HUD-ом.
- [screen-router.md](screen-router.md) — `UIScreen`, `Router`, переходы.
- [animate.md](animate.md) — `animate(...)`, твины и easing-функции.
