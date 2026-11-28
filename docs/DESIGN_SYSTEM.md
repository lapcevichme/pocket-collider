# Дизайн-система Pocket Collider — «Physical Hardware v2» (Braun / Teenage Engineering)

> **Цель:** 0% «нейрослопа» — никаких синих Tailwind-плашек, никаких прозрачных неоновых проволочек и мутного свечения. Экран ощущается как **настоящий тактильный железный прибор** (Braun ET66 / Teenage Engineering OP-1 / TP-7) с пескоструйным анодированным корпусом и плотными матовыми эмалевыми фишками.
> **Источник токенов в коде:** [`app/src/runtime/theme.ts`](../app/src/runtime/theme.ts)

---

## 1. Материалы и принципы
1. **Физический корпус (`bg_chamber.png`, 111 КБ):** пескоструйный тёплый графитовый алюминий (`#1C1B19`) с микро-зерном, 4 утопленными винтами по углам, утопленным матовым стеклом камеры (`#121210`), швейцарской верньерной шкалой (`00..120`), шелкографией `PC-04 POCKET COLLIDER` / `0.15G SYNC` и перфорацией корпуса внизу.
2. **Плотные эмалевые фишки (`shape_*.png`, 8× supersampled):** НЕ полые светящиеся контуры, а **плотные матовые керамические/металлические клавиши-токены** с утопленной лункой, фасками и чётким силуэтом (клавиша `orb`, гайка `hex`, баухаус-призма `crystal`, катушка `ring`, штамп `star`, энкодер `core`, фрезерованная ручка `wave`).
3. **Убиваем дешёвый неон:** `glowOpacity: 0.14` — лишь едва заметное отражение фишки на матовом стекле, никакого кислотного блюра.
4. **Палитра эмалевых пигментов Дитера Рамса:**
   - **Киноварь (`#E84E24`)** — кнопка «ВИХРЬ», активная вкладка Кодекса, «Поделиться открыткой».
   - **Матовый шалфей (`#4D9E7A`)** — полоса Резонанса, выполненные протоколы `●`, дуга `gentle`.
   - **Горчичная охра (`#D9A036`)** — «КОЛЛАПС!», тосты-подсказки, титул Супер-Артефакта.
   - **Шелкография (`#EDE8DC` / `#A6A29A`)** на матовом графите (`#141412` / `#1F1E1C`) с волосяной рамкой `1 px` (`#3A3834` / `#4E4C46`).
5. **Чистый боевой HUD:** убрать отладочный счётчик `FPS` из верхней панели.

---

## 2. Маппинг HUD и сцены на `TE_THEME`

| Элемент | Было (AI-slop) | Стало (`TE_THEME`) |
| :--- | :--- | :--- |
| Фон `Scene2D` (`main.ts`) | `#070B14` | `TE_THEME.bg.scene` (`#121210`) |
| Рамка колбы (`chamber.ts`) | `#38BDF888`, `width: 2` | `TE_THEME.border.chamberFrame` (`#3E3C3799`), `width: 1.5` |
| Свечение шара (`colliderGame.ts`) | яркое неоновое гало | `opacity: TE_THEME.glowOpacity` (`0.14`) — чистая матовая эмаль |
| Верхняя панель (`colliderGame.ts`) | `#0F172AE0` + `FPS` | `TE_THEME.bg.panel` + `borderWidth: 1, borderColor: TE_THEME.border.hairline`, **без FPS** |
| Шкала Резонанса | `#38BDF8` / `#FACC15` на `#1E293B` | `TE_THEME.accent.phosphor` / `TE_THEME.accent.amber` на `TE_THEME.bg.track` |
| Кнопка «Кодекс» | `#1D4ED8` | `TE_THEME.bg.surfaceElevated` + `borderWidth: 1, borderColor: TE_THEME.border.strong`, радиус `TE_THEME.radius.md` |
| Кнопка «Звук» | `#334155` | `TE_THEME.bg.surface` + `borderWidth: 1, borderColor: TE_THEME.border.hairline` |
| Кнопка «Вихрь» | `#7C3AED` | `TE_THEME.accent.signal` (`#E84E24`) + текст `TE_THEME.text.onSignal` |
| Кнопка «Сброс» | `#334155` | `TE_THEME.bg.surface` + `borderWidth: 1, borderColor: TE_THEME.border.strong` |
| Кнопка «КОЛЛАПС!» | `#FACC15` | `TE_THEME.accent.amber` (`#D9A036`) + текст `TE_THEME.text.onAccent` |
| Чипы нижнего дока | `#1E293BE6` + `borderColor: primary` | `TE_THEME.bg.dockChip` + `borderColor: TE_THEME.border.hairline` + квадратный бейдж кода `el.color_primary` |
| Кодекс & Коллапс (`overlays.ts`) | уже обновлены | используют `TE_THEME` |
| Открытка `shareCollapseCard` (`collapse.ts`) | `#070B14` + неоновая рамка `6px` | `TE_THEME.bg.scene` + тонкая двойная рамка прибора + штамп `PC-04 // POCKET COLLIDER` |
