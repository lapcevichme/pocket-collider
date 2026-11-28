# Контракты интерфейсов и синхронизации — Pocket Collider

> **Назначение:** единый технический договор между **Mihlap (Роль A — LeCodes Runtime)** и **Oatis (Роль B — Pure TS Domain, Python Backend, Data & Assets)**.  
> **Связанные источники правды:** [`docs/SPEC.md`](SPEC.md) · [`shared/element.schema.json`](../shared/element.schema.json) · [`AGENTS.md`](../AGENTS.md)

---

## 1. Структура монорепозитория и границы владения (без merge-конфликтов)

```text
pocket-collider/
├── shared/
│   └── element.schema.json        # Single Source of Truth (меняется только согласованно)
├── docs/
│   ├── SPEC.md
│   ├── CONTRACTS.md               # Этот файл
│   └── lecodes/
├── app/                           # Корень проекта LeCodes (app.json + main.ts)
│   ├── app.json                   # Владелец: Mihlap (A)
│   ├── main.ts                    # Владелец: Mihlap (A)
│   ├── assets/
│   │   ├── sprites/               # Владелец: Oatis (B) — заглушки -> финальные PNG
│   │   └── audio/                 # Владелец: Oatis (B) — заглушки -> финальные MP3/WAV
│   ├── data/
│   │   └── seed_graph.json        # Владелец: Oatis (B) — стартовый -> 250–300 рецептов
│   └── src/
│       ├── domain/                # Владелец: Oatis (B) — ЧИСТЫЙ TS, ZERO NPM, ZERO SDK
│       │   ├── types.ts           # Общие типы (зафиксированы на Шаге 0)
│       │   ├── constants.ts       # Общие константы и ключи storage
│       │   ├── normalize.ts       # Канонизация пар и леммы/синонимы
│       │   ├── fallback.ts        # Детерминированный морфемный фоллбэк
│       │   ├── graph.ts           # Tier 1 + wildcards + вызов transport + Tier 3 fallback
│       │   ├── progression.ts     # 4 квеста-состояния, Резонанс 0..100%, Коллапс, Кодекс
│       │   ├── apiClient.ts       # Адаптер под LeCodes fetch (таймаут 3800 мс)
│       │   └── index.ts           # Единая точка входа для импорта из runtime/
│       └── runtime/               # Владелец: Mihlap (A) — Scene2D, Physics2D, Path2D, UI, Audio
├── tests/
│   └── domain/                    # Владелец: Oatis (B) — unit-тесты для app/src/domain/ (вне бандла)
└── backend/                       # Владелец: Oatis (B) — Python (uv), FastAPI, SQLite WAL, LLM
    ├── pyproject.toml
    ├── app/                       # FastAPI сервис
    ├── scripts/                   # Генератор seed_graph.json и прогрев SQLite (1500+)
    └── tests/                     # pytest
```

### Жёсткие правила границ
1. **Zero-npm в `app/src/domain/`:** бандлер LeCodes не поддерживает внешние npm-пакеты (`Unknown library "..."`). Внутри `app/src/domain/` разрешены **только относительные импорты** (`./types`, `../data/seed_graph.json`) и стандартный ES/TS без Node-API, без `Intl` и без top-level `await`.
2. **Zero-SDK в `app/src/domain/` (кроме `apiClient.ts`):** доменное ядро не обращается к `Scene2D`, `Physics2D`, `localStorage`, `device` напрямую — зависимости передаются через параметры/интерфейсы (`ReactionTransport`, `StorageSnapshot`), чтобы Oatis гонял unit-тесты без LeCodes runtime.
3. **Защита от перезаписи при `lecodes init`:** Mihlap инициализирует проект LeCodes в `app/` (если `lecodes init` требует пустую папку — инициализирует во временной и переносит `app.json` и `main.ts` в `app/`). Папку `.lecodes/` никогда не коммитим.
4. **Префикс `localStorage`:** в LeCodes Viewer разные проекты делят один `localStorage`, поэтому все ключи обязаны иметь префикс `pocket_collider_v1:`. Сохранение вызывается **сразу при изменении состояния** (не в `app` `pause`, т.к. на Android кадры останавливаются до записи).

---

## 2. TS-контракт доменного ядра (`app/src/domain/`)

Полные типы зафиксированы в [`app/src/domain/types.ts`](../app/src/domain/types.ts).

### 2.1. Публичные точки входа (`app/src/domain/index.ts`)

```ts
// 1. Стартовые 4 элемента (H, C, Ig, Aq) и таблица Супер-Артефактов
export function getStarterElements(seed: SeedGraphData): ElementDef[]
export function getSuperArtifacts(seed: SeedGraphData): SuperArtifactDef[]

// 2. Движок синтеза (Tier 1 seed + wildcards -> Tier 2/3 backend -> local morpheme fallback)
export interface ReactionEngine {
  resolve(a: ElementDef, b: ElementDef, condition: Condition): Promise<SynthesisResult>
  resolveOfflineOnly(a: ElementDef, b: ElementDef, condition: Condition): SynthesisResult
  canonicalKey(aNameOrId: string, bNameOrId: string, condition: Condition): string
}

export function createReactionEngine(config: {
  seed: SeedGraphData
  transport?: ReactionTransport | null   // null = строго оффлайн
}): ReactionEngine

// 3. Транспорт под LeCodes global fetch (использует Promise.race с таймаутом 3800 мс)
export function createLeCodesTransport(config: {
  baseUrl: string                        // например, "https://collider.example.com/api/v1"
  clientId: string                       // стабильный UUID из localStorage
  timeoutMs?: number                     // default: 3800
}): ReactionTransport

// 4. Движок прогрессии (4 квеста + Резонанс 0..100% + Кодекс + Коллапс)
export interface ProgressionEngine {
  getState(): ProgressionSnapshot
  recordDiscovery(result: SynthesisResult, a: ElementDef, b: ElementDef): ProgressionUpdate
  recordPhysicsEvent(event: PhysicsEvent): ProgressionUpdate
  triggerCollapse(activeElements: ElementDef[]): CollapseResult
  markSandboxMode(): ProgressionSnapshot
  resetFlaskOnly(): void                 // НЕ сбрасывает Кодекс и открытия (кнопка "Сброс")
  serialize(): string                    // JSON для localStorage
}

export function createProgressionEngine(config: {
  seed: SeedGraphData
  savedJson?: string | null              // из localStorage.getItem(STORAGE_KEYS.PROGRESS)
}): ProgressionEngine
```

### 2.2. Ключи `localStorage` (`app/src/domain/constants.ts`)
- `pocket_collider_v1:progress` — сериализованный `ProgressionSnapshot` (Кодекс, формулы, квесты, Резонанс, артефакты).
- `pocket_collider_v1:client_id` — сгенерированный один раз псевдо-UUID клиента (передаётся в заголовке `X-Client-Id`).
- `pocket_collider_v1:settings` — настройки звука/вибрации (`{ sound: boolean, haptics: boolean }`).

### 2.3. Правила загрузки `seed_graph.json` в клиенте
Mihlap загружает JSON один раз на старте через макрос `asset`:
```ts
const seed = asset('./data/seed_graph.json') as unknown as SeedGraphData
```
и передаёт `seed` в `createReactionEngine({ seed, transport })` и `createProgressionEngine({ seed, savedJson })`.

---

## 3. Контракт событий физики (`PhysicsEvent`) → квесты и Резонанс

Клиент (`runtime/`) не хардкодит логику начисления процентов Резонанса и прогресса квестов — он просто отправляет типизированные события в `progression.recordPhysicsEvent(event)` и отрисовывает возвращённый `ProgressionUpdate`.

| `event.type` | Когда отправляет Mihlap (`runtime/`) | Влияние в `ProgressionEngine` (Oatis) |
| :--- | :--- | :--- |
| `orbit_sustained` | Тело с `behavior: 'orbit'` держится на орбите вокруг `gravity_well` непрерывно `>= 2.0 с` (раз в сессию орбиты). | Закрывает квест **`q1` («Запусти орбиту»)** + добавляет Резонанс (`+12%`, с анти-спам кулдауном). |
| `unstable_slowed` | Тело с `behavior: 'unstable'` находится внутри купола `time_slow` (`R <= 180 px`) `>= 1.0 с`. | Закрывает квест **`q2` («Укроти распад»)** + добавляет Резонанс (`+12%`). |
| `chain_impact` | Разряд `chain_spark` разогнал соседнее тело, и оно в течение `2.0 с` вызвало `impact`-синтез. | Закрывает квест **`q3` («Цепной импульс»)** + добавляет Резонанс (`+15%`). |
| `centrifuge_merged` | Во время burst-цикла «Вихря» (`3.5 с`) успешно слилась пара (`condition: 'centrifuge'`). | Закрывает квест **`q4` («Слияние в Вихре»)** + добавляет Резонанс (`+12%`). |
| `chain_reaction` | Цепная физическая реакция (взрыв `unstable` или искра `chain_spark` задели `>= 2` тел). | Добавляет Резонанс (`+5%`, не чаще раза в `3 с`). |
| `overheat_shake` | Сработала тряска-перегрев (`device.motion`, cooldown `600 мс`). | Добавляет Резонанс (`+3%`, не чаще раза в `4 с`). |
| `discovery` *(через `recordDiscovery`)* | Завершена «Плазма синтеза» (новое или повторное открытие). | Новое открытие: `+10%` Резонанса (+`+5%` за `is_first_discovery`); повторное открытие: `+2%`. |

> **Гарантия 5-минутной дуги:** суммарный баланс Резонанса настроен в `progression.ts` так, чтобы 4 квеста (`~51%`) + 5–6 открытий и пара цепных реакций уверенно доводили шкалу до **`100%`** за 3–5 минут игры эксперта.

---

## 4. HTTP API-контракт (Backend FastAPI ↔ Client LeCodes)

- **Base URL:** `https://<vps-domain>/api/v1` (строго HTTPS; на Android cleartext `http://` запрещён).
- **CORS:** разрешить `*` для `GET, POST, OPTIONS` и заголовков `Content-Type, X-Client-Id` (для `lecodes dev --web` и Web Player).

### 4.1. `GET /api/v1/health`
Ответ `200 OK`:
```json
{
  "status": "ok",
  "cached_recipes": 1542,
  "llm_enabled": true
}
```

### 4.2. `POST /api/v1/react`
**Headers:**
- `Content-Type: application/json`
- `X-Client-Id: <uuid>` (обязательно передавать с клиента для справедливого rate-limit)

**Request:**
```json
{
  "a": "Уголь",
  "b": "Уголь",
  "condition": "impact",
  "lang": "ru"
}
```
- `a`, `b`: непустые строки (1–32 символа, название на русском или `id`).
- `condition`: `"gentle" | "impact" | "centrifuge"`.
- `lang`: `"ru"` (по умолчанию `"ru"`).

**Response (`200 OK`):**
```json
{
  "key": "уголь+уголь:impact",
  "element": {
    "id": "diamond",
    "name": "Алмаз",
    "code": "Dm",
    "shape": "crystal",
    "color_primary": "#38BDF8",
    "color_secondary": "#E0F2FE",
    "behavior": "neutral",
    "mass": 3.2,
    "gravity_scale": 1.3,
    "radius": 24,
    "flavor": "Углерод, переживший экстремальное давление."
  },
  "is_first_discovery": true,
  "cached": false,
  "source": "llm"
}
```
- `element` **строго валидируется** по [`shared/element.schema.json`](../shared/element.schema.json).
- `source`: `"cache" | "llm" | "server_fallback"` (диагностическое поле).
- **Rate-limit / сбой LLM:** при превышении `30 LLM/мин` на `(IP, X-Client-Id)`, исчерпании дневного лимита токенов или ошибке провайдера сервер **НЕ возвращает `429`/`503`**, а отдаёт **`200 OK`** с `source: "server_fallback"` от серверного морфемного генератора.
- **Клиентский `fetch` (особенности LeCodes):**
  - В `FetchResponse` нет `res.ok` и `res.headers`, а `res.json()` **синхронный** (без `await`).
  - Таймаут `3800 мс` реализуется через `Promise.race` + `setTimeout` (с обязательным `clearTimeout`).
  - Любая сетевая ошибка, таймаут, `res.status !== 200` или исключение в `res.json()` бесшовно переключают движок на локальный Tier 3 морфемный фоллбэк — UI никогда не показывает пользователю ошибку сети.

---

## 5. Контракт `app/data/seed_graph.json`

```json
{
  "version": 1,
  "starters": ["hydrogen", "carbon", "fire", "water"],
  "elements": {
    "hydrogen": { "id": "hydrogen", "name": "Водород", "code": "H", "shape": "orb", "color_primary": "#60A5FA", "color_secondary": "#DBEAFE", "behavior": "neutral", "mass": 0.4, "gravity_scale": -0.35, "radius": 20, "flavor": "Самый лёгкий газ во Вселенной." }
  },
  "synonyms": {
    "водяной пар": "пар",
    "магма": "лава"
  },
  "recipes": {
    "уголь+уголь:gentle": "graphite",
    "уголь+уголь:impact": "diamond"
  },
  "wildcards": [
    {
      "id": "wc_black_hole_impact",
      "match_a": { "id": "black_hole" },
      "match_b": { "any": true },
      "condition": "impact",
      "result_id": "supernova"
    }
  ],
  "quests": [
    { "id": "q1", "title": "Запусти орбиту", "hint": "Удержи тело на орбите вокруг грави-ядра", "type": "state_orbit" },
    { "id": "q2", "title": "Укроти распад", "hint": "Замедли нестабильный элемент куполом времени", "type": "state_time_slow_unstable" },
    { "id": "q3", "title": "Цепной импульс", "hint": "Передай искру и запусти ударный синтез", "type": "state_chain_impact" },
    { "id": "q4", "title": "Слияние в Вихре", "hint": "Включи Вихрь и слей пару в ядре", "type": "condition_centrifuge" }
  ],
  "super_artifacts": [
    {
      "id": "artifact_singularity_heart",
      "name": "Сердце Сингулярности",
      "code": "Sg",
      "title": "Сингулярный Алхимик",
      "dominant_behavior": "gravity_well",
      "color_primary": "#A855F7",
      "color_secondary": "#F3E8FF",
      "flavor": "Материя подчинилась твоей гравитации."
    }
  ]
}
```

### Правило канонического ключа рецепта
1. Имя элемента переводится в `trim().toLowerCase()`, `ё → е`, множественные пробелы схлопываются.
2. Применяется словарь `synonyms` (если найдено совпадение — заменяется на каноническую лемму).
3. Пара `[normA, normB]` сортируется в лексикографическом порядке по Unicode code point (`a < b ? -1 : a > b ? 1 : 0`, **без `localeCompare`**, т.к. `Intl` отсутствует на Android!).
4. Ключ имеет вид `${first}+${second}:${condition}`.
*(И TS-нормализатор в `app/src/domain/normalize.ts`, и Python-нормализатор в `backend/` обязаны использовать абсолютно идентичный алгоритм.)*

---

## 6. Контракт ассетов (`app/assets/`)

Все пути указаны относительно корня `app/` (для вызовов `asset('./assets/...')` — строго строковые литералы!).

### 6.1. Графика (`app/assets/sprites/`)
| Путь | Размер (px) | Требования к формату | Использование |
| :--- | :---: | :--- | :--- |
| `assets/sprites/shape_orb.png` | `128×128` | PNG RGBA, центрированная форма, **белый (`#FFFFFF`) с полутонами альфы** для tint через `sprite.color` | `shape: "orb"` |
| `assets/sprites/shape_hex.png` | `128×128` | То же | `shape: "hex"` |
| `assets/sprites/shape_crystal.png` | `128×128` | То же | `shape: "crystal"` |
| `assets/sprites/shape_ring.png` | `128×128` | То же | `shape: "ring"` |
| `assets/sprites/shape_star.png` | `128×128` | То же | `shape: "star"` |
| `assets/sprites/shape_core.png` | `128×128` | То же | `shape: "core"` |
| `assets/sprites/shape_wave.png` | `128×128` | То же | `shape: "wave"` |
| `assets/sprites/glow.png` | `128×128` | PNG RGBA, мягкий радиальный белый градиент (`#FFFFFF` → alpha `0`) | Подложка свечения шара и «Плазмы» |
| `assets/sprites/bg_chamber.png` | `720×1280` | PNG/JPG (оптимизировано `< 300 КБ`), тёмная хай-тек камера коллайдера без мелкого шума в центре | Фон `Scene2D` |

> **Проверка 6-часового спайка (Mihlap):** если `sprite.color` tint на Android не окрашивает PNG-спрайт должным образом, Mihlap сразу пишет Oatis — спрайты остаются светлыми нейтральными ядрами, а цвет элемента рисуется через кольцо/ободок `Path2D` поверх спрайта.

### 6.2. Аудио (`app/assets/audio/`)
Строго **`.mp3`** (или `.wav` для сверхкоротких кликов), **каждый файл `< 50 КБ`** (моно, `22050` или `44100 Hz`), чтобы одинаково декодироваться на Android и desktop-хосте.

| Путь | Канал | Назначение | Длительность |
| :--- | :--- | :--- | :---: |
| `assets/audio/clink.mp3` | SFX пул #1 | Холостой упругий отскок (с cooldown `130 мс`) | `0.1–0.2 с` |
| `assets/audio/charge.mp3` | SFX пул #2 | Нарастающий гул «Плазмы синтеза» | `0.5–0.8 с` |
| `assets/audio/discover.mp3` | SFX пул #3 | Приятный кристальный аккорд нового открытия / квеста | `0.6–1.0 с` |
| `assets/audio/boom.mp3` | SFX пул #4 | Удар `impact`, взрыв `unstable`, кульминация Коллапса | `0.4–0.7 с` |
| `assets/audio/vortex.mp3` | SFX пул #5 | Свист/гул активации «Вихря» (`centrifuge`) | `0.8–1.2 с` |
| `assets/audio/ambient.mp3` | Выделенный #6 | Бесшовный тихий фоновый эмбиент реактора (`loop: true`, `volume: 0.25–0.35`, пауза при `app` `pause`) | `6–10 с` (обрезка под `< 50 КБ` битрейтом `32–48 kbps`) |

---

## 7. Точки синхронизации (Sync Gates) и Cut-lines

| Гейт | Время | Участники | Что проверяем и фиксируем |
| :--- | :---: | :--- | :--- |
| **Gate 0** | `0–1.5 ч` | Mihlap + Oatis | Контракт утверждён, `lecodes init` в `app/` компилируется, заглушки ассетов + `types.ts` + стартовый `seed_graph.json` в `main`. |
| **Gate 0.5 (Spike)** | `6 ч` | Mihlap → Oatis | Отчёт с реального Android: работает ли `sprite.color` tint; держат ли 60fps покадровый `Path2D`, `12 × Text2D`, `Camera2D` shake. |
| **Gate 1 (Core Integration)** | `16–18 ч` | Mihlap + Oatis | Подключение реального `app/src/domain/` + 250–300 рецептов `seed_graph.json` + live HTTPS `POST /api/v1/react`. **Cut-line 18ч:** стабильность PD-орбиты. |
| **Gate 2 (Assets & Playtest)** | `28–30 ч` | Mihlap + Oatis | Подмена заглушек на финальные AI-спрайты и 6 аудиофайлов; прогретая БД (1500+). **Cut-line 24ч/30ч:** судьба `repel` и сложность трещин Коллапса. |
| **Gate 3 (Freeze)** | `36 ч` | Mihlap + Oatis | 60fps + 0 критических багов + слепой плейтест 30 сек + оффлайн-тест. Запрет бонусов при любых проблемах. |
| **Gate 4 (Ship)** | `40–48 ч` | Mihlap → Oatis | Публикация в LeStore + тест QR с чистого телефона → запись экранного видео (Этап 1) + карточка + репетиция 5-мин защиты. |
