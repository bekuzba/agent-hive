# Статус задач

**Как отмечать:** меняйте только колонки «Статус», «Кто» и «Заметка» в своей строке.
Статусы: `todo` → `in progress` → `done`; если стоите — `blocked` и причина в заметке; `backlog` — отложено до решения PO, не брать.
«Кто»: `design` / `dev` (или имя). План и зависимости — в [PLAN.md](PLAN.md), описания — в [tasks/](tasks/).

## Дизайнер (`design/`)

| Задача | Этап | Зависит от | Статус | Кто | Заметка |
|---|---|---|---|---|---|
| [D-01 Визуальная основа и токены](tasks/D-01-tokens.md) | M0 | — | done | design | `design/tokens.css`; токены видны в `design/mockup.html` (отдельного foundations.html нет) |
| [D-02 Свёрнутая иконка и индикатор](tasks/D-02-collapsed-icon.md) | M1 | D-01 | done | design | `mockup.html` §1, `design/logo.svg`, окно 64×64 — SPEC §2 |
| [D-03 Каркас панели и навигация](tasks/D-03-panel-shell.md) | M3 | D-01 | done | design | `mockup.html` §2 и §5 (4 угла), SPEC §3 |
| [D-04 Карточки вопросов](tasks/D-04-question-cards.md) | M3 | D-03 | done | design | `mockup.html` §2, §6 (стопка, отправлено, таймаут, ошибка), SPEC §4 |
| [D-05 Сессии, агенты, баннер](tasks/D-05-sessions-agents.md) | M3 | D-03 | done | design | `mockup.html` §2 (4 состояния), SPEC §5 |
| [D-06 Вкладка «Терминал»](tasks/D-06-terminal-tab.md) | M4 | D-03 | done | design | `mockup.html` §3, §7 (запуск, ошибка), SPEC §6 |
| [D-07 Вкладка «Настройки»](tasks/D-07-settings-tab.md) | M4 | D-03 | done | design | `mockup.html` §4, §7 (3 состояния хуков), SPEC §7 |
| [D-08 Анимации, иконки, итоговая спецификация](tasks/D-08-handoff.md) | M5 | D-02…D-07 | done | design | SPEC.md; иконка приложения `design/icon/` (svg, png 1024, icns, ico); REVIEW.md не делали — приёмка PO пройдена |
| D-09 «Claude закончил» (SPEC §11.1) — **v1** | M5 | D-05 | done | design | `mockup.html` §8 |
| D-13 Языки en/ru/es/zh-CN/ja (SPEC §11.2) — **v1** | M5 | D-01…D-07 | done | design | `mockup.html` §12, `design/i18n/*.json` (190 ключей) |
| [D-14 Поведение и размер панели](tasks/D-14-panel-behavior-size.md) — **v1** | M5 | D-02, D-03, D-07, D-13 | done | design | `mockup.html` §4, §13; SPEC §11.3; widget.css §21; булавка, группа в «Настройках», размеры S/M/L и 3 размера панели, строки на 5 языках; блокирует DEV-30/31 |
| [D-15 Подробности сессии (аккордеон)](tasks/D-15-session-details.md) — **v1** | M5 | D-05, D-09, D-13, D-14 | done | design | `mockup.html` §14; SPEC §11.6; widget.css §22; i18n `sd.*`; блокирует DEV-32; клик по строке теперь раскрывает, окно — кнопкой |
| [D-16 AC-13 и правки v1.2](tasks/D-16-dock-and-v12.md) — **v1** | M5 | D-02, D-03, D-14 | done | design | SPEC §11.7–11.9; widget.css §24–25; mockup §15; блокирует DEV-33/34/35 |
| [D-17 Иконки трея, 4 состояния](tasks/D-17-tray-icons.md) — v2 | v2 | D-08, D-12 | done | design | `design/tray/` (PNG template, ico), mockup §11, SPEC §14.1–14.2 |
| [D-18 Экран первого запуска](tasks/D-18-first-run.md) — v2 | v2 | D-07, D-13 | done | design | mockup §16–17, SPEC §14.3–14.5, i18n `welcome.*`, `set.sound*`, `notif.body*` |
| [D-19 «Завис» и «агент завершён»](tasks/D-19-small-states.md) — v2, опционально | v2 | D-05 | todo | design | утверждено, можно начинать |
| D-10 «Да, и больше не спрашивать» (SPEC §12.1) — бэклог v2 | v2 | D-04 | done | design | `mockup.html` §9 |
| D-11 Горячие клавиши (SPEC §12.2) — бэклог v2 | v2 | D-03 | done | design | `mockup.html` §10 |
| D-12 Трей, «Не беспокоить», скрытие (SPEC §12.3) — бэклог v2 | v2 | D-02 | done | design | `mockup.html` §11; PNG иконок трея — в v2, не в D-08 |

## Разработчик (`app/`)

| Задача | Этап | Зависит от | Статус | Кто | Заметка |
|---|---|---|---|---|---|
| [DEV-01 Node.js + каркас Electron](tasks/DEV-01-environment.md) | M0 | согласие пользователя | done | dev | Node 24 LTS портативно в app/.tools (с согласия пользователя), Electron 45, чистый JS без сборки |
| [DEV-02 Разведка формата хуков](tasks/DEV-02-hooks-recon.md) | M0 | — | done | dev | по документации; реальные payload не сняты (это правка настоящего settings.json). Формат команды — README «Подключение хуков» |
| [DEV-03 Оверлей-окно](tasks/DEV-03-overlay-window.md) | M1 | DEV-01 | done | dev | panel-окно, всегда сверху, все рабочие столы, showInactive; перетаскивание мышью вручную не проверено (нет доступа к мыши) |
| [DEV-04 Раскрытие и сворачивание](tasks/DEV-04-expand-collapse.md) | M1 | DEV-03 | done | dev | hover 250 мс / уход 700 мс опросом курсора, раскрытие к центру, авто-раскрытие при вопросе |
| [DEV-05 Конфиг виджета](tasks/DEV-05-config-store.md) | M2 | DEV-01 | done | dev | ~/.claude/widget: config.json (0600), prefs.json, *.curlrc |
| [DEV-06 Читатель сессий](tasks/DEV-06-sessions-reader.md) | M2 | DEV-02 | done | dev | только <pid>.json живых pid; тесты |
| [DEV-07 HTTP-сервер](tasks/DEV-07-http-server.md) | M2 | DEV-05, DEV-02 | done | dev | тесты allow/deny/passthrough/таймаут/закрытие клиентом/токен + сквозной тест через sh+curl |
| [DEV-08 Модель состояния](tasks/DEV-08-state-model.md) | M2 | DEV-06, DEV-07 | done | dev | тесты |
| [DEV-09 Установщик хуков](tasks/DEV-09-hooks-installer.md) | M2 | DEV-02, DEV-05 | done | dev | тесты: байт в байт, файла не было, двойной install, битый JSON, один бэкап |
| [DEV-10 Каркас панели в UI](tasks/DEV-10-panel-shell.md) | M3 | DEV-04, D-01, D-03 | done | dev | по design/ (sync-design копирует tokens/widget.css и спрайт) |
| [DEV-11 Вкладка «Статус»](tasks/DEV-11-status-tab.md) | M3 | DEV-08, DEV-10, D-05 | done | dev | проверено на живых сессиях + имитации хуков |
| [DEV-12 Поток разрешений](tasks/DEV-12-permission-flow.md) | M3 | DEV-07, DEV-08, DEV-10, D-04 | done | dev | Да/Нет/Открыть терминал проверены настоящей командой curl |
| [DEV-13 Активация окна сессии](tasks/DEV-13-focus-window.md) | M4 | DEV-06 | done | dev | macOS: Terminal/iTerm2 по tty (AppleScript), иначе open -a; Windows — не проверено |
| [DEV-14 Терминалы и запуск claude](tasks/DEV-14-terminal-launcher.md) | M4 | DEV-01 | done | dev | Terminal проверен (окно в папке с пробелом); iTerm2/Warp/Ghostty не установлены — не проверены |
| [DEV-15 UI вкладки «Терминал»](tasks/DEV-15-terminal-tab-ui.md) | M4 | DEV-10, DEV-14, D-06 | done | dev |  |
| [DEV-16 UI вкладки «Настройки»](tasks/DEV-16-settings-tab-ui.md) | M4 | DEV-05, DEV-09, DEV-10, D-07 | done | dev |  |
| [DEV-17 Устойчивость при выключенном виджете](tasks/DEV-17-resilience.md) | M5 | DEV-09, DEV-12 | done | dev | повторно 09.12 на настоящих командах из settings.json: виджет закрыт — событие exit 0 / 0,10 с, permission exit 0, пусто, 0,11 с (вопрос в терминале); зависший порт — 2,1 с; нет curl — exit 0 |
| [DEV-18 Аудит Windows](tasks/DEV-18-windows-audit.md) | M5 | DEV-13, DEV-14, DEV-16 | done | dev | app/docs/windows-audit.md; тест загрузки platform/win32 при process.platform=win32, команда хука с Windows-путём; исправлен % в пути для .bat. На Windows не запускался — шаги ручной проверки в аудите |
| [DEV-19 Сборка .dmg / .exe](tasks/DEV-19-packaging.md) | M5 | DEV-18, D-08 | review | dev | dist:mac пересобран 09.12 с иконкой D-08 (build/icon.icns, CFBundleIconFile=icon.icns): app/dist/Claude Widget-0.1.0.dmg (x64, без подписи), hdiutil verify OK. win.icon=build/icon.ico, linux.icon=build/icon.png прописаны; dist:win не запускался B-05 (09.12): тень иконки — новый токен дизайнера (0 1px 4px…); по решению дизайнера hover без scale (brightness 1.07), бейдж и метка на −5 px, окна 60/68/80 прежние, края проверены измерением; .dmg пересобран. AC-13 (09.12): два окна (иконка + панель рядом), computePanelBounds, drag двигает обе, зона наведения иконка+зазор+панель; B-06: фон панели непрозрачный; настройка openMode (hover/click). |
| [DEV-20 Самопроверка по AC](tasks/DEV-20-acceptance-selfcheck.md) | M5 | все | review | dev | app/ACCEPTANCE.md: AC-1…AC-12 — шаги и результат; AC-8 только по коду, AC-7 без CLI claude; npm test 65/65 |

### Добавлено в первую версию (решение PO)

| Задача | Этап | Зависит от | Статус | Кто | Заметка |
|---|---|---|---|---|---|
| [DEV-21 «Claude закончил» (is-done)](tasks/DEV-21-claude-done.md) | M5 | DEV-08, DEV-11, D-09 | review | dev | сделано: state.js (done/seenDone, сброс при раскрытии), значок-галочка, строка «Готово · запрос · время»; тесты в state.test.js; снимки проверены |
| [DEV-25 Языки: модуль перевода и настройка «Язык»](tasks/DEV-25-i18n-core.md) | M5 | DEV-10, DEV-16, D-13 | review | dev | сделано: src/renderer/i18n.js (мн. число Intl.PluralRules, запасной en), pref language, systemLocale; sync-design генерирует design/i18n.js; test/i18n.test.js |
| [DEV-26 Языки: перевод всех экранов](tasks/DEV-26-i18n-screens.md) | M5 | DEV-25, DEV-21 | review | dev | сделано: все строки renderer через t(); ошибки main — коды; 6 ключей не было в design/i18n (EXTRA в i18n.js) — передать дизайнеру; проверены es/ja/zh-CN |
| [DEV-30 Закрепление панели и задержки](tasks/DEV-30-panel-pin-delays.md) | M5 | DEV-04, DEV-16, DEV-25, D-14 | review | dev | сделано: prefs pinned/collapseDelayMs/expandDelayMs, булавка в шапке, Esc и повторный клик по «Статусу» сворачивают; константы убраны из main.js |
| [DEV-31 Размеры иконки и панели](tasks/DEV-31-widget-sizes.md) | M5 | DEV-04, DEV-16, DEV-25, D-14 | review | dev | сделано: geometry.js ICON_SIZES/PANEL_SIZES, центр иконки сохраняется, панель ужимается до workArea; test/geometry.test.js. Окна иконки 60/68/80 (по --orb-window-pad), а не 56/64/76 из таблицы SPEC — иначе обрезается бейдж |
| [DEV-32 Подробности сессии](tasks/DEV-32-session-details.md) | M5 | DEV-08, DEV-11, DEV-13, DEV-21, DEV-25, D-15 | review | dev | сделано: state.js кольцевой буфер 20 действий/сессию (ok/fail по PostToolUse/PostToolUseFailure и tool_response), в строке 5 новых + prompt + startedAt; аккордеон по SPEC §11.6, без хуков — подсказка; тесты в state.test.js |
| [DEV-33 Панель отдельным окном рядом с иконкой](tasks/DEV-33-dock-two-windows.md) | M5 | DEV-04, DEV-31, D-16 | in progress | dev | AC-13; вариант «два окна», `computePanelBounds`, тесты геометрии |
| [DEV-34 Клик по иконке; «Открывать: при наведении / по клику»](tasks/DEV-34-open-mode.md) | M5 | DEV-33, DEV-16, DEV-25, D-16 | in progress | dev | AC-13 |
| [DEV-35 Правки v1.2: число в иконке, шестерёнка-переключатель](tasks/DEV-35-v12-tweaks.md) | M5 | D-16 | in progress | dev | по просьбе пользователя |

### Баги первой версии

Сначала правит дизайнер (CSS в `design/`), затем разработчик копирует CSS в `app/` и проверяет. «Кто» — тот, у кого задача сейчас.

| Задача | Этап | Зависит от | Статус | Кто | Заметка |
|---|---|---|---|---|---|
| [B-01 Бейдж-счётчик сливается с кольцом](tasks/B-01-badge-contrast.md) | M5 | D-02 | done | design → dev | заменено правкой v1.2: число внутри иконки (SPEC §11.7) |
| [B-02 Фон панели слишком прозрачный](tasks/B-02-panel-opacity.md) | M5 | D-01, D-03 | done | design → dev | заменено B-06 |
| [B-03 Разбор Bash (присваивания)](tasks/B-03-bash-parse.md) | M5 | DEV-11 | done | dev | принято PO |
| [B-04 Чистка «Последнего запроса»](tasks/B-04-prompt-cleanup.md) | M5 | DEV-21, DEV-32 | done | dev | принято PO |
| [B-05 Квадратная тень иконки](tasks/B-05-icon-shadow.md) | M5 | D-02, DEV-31 | done | design → dev | принято PO |
| [B-06 Панель непрозрачная](tasks/B-06-panel-opaque.md) | M5 | B-02 | done | design → dev | исправлено; нативный blur — DEV-43 (v2, не рекомендую) |

### Публикация на GitHub и ребрендинг в Hive (PLAN §13)

| Задача | Этап | Зависит от | Статус | Кто | Заметка |
|---|---|---|---|---|---|
| [D-20 Ребрендинг: дизайн (соты, янтарь, вопрос фиолетовый)](tasks/D-20-rebrand-design.md) | публикация | D-08 | in progress | design | `design/rebrand/` |
| [DEV-44 Ребрендинг в коде](tasks/DEV-44-rebrand-code.md) | публикация | D-20 | in progress | dev | название, appId, иконка, имена артефактов; миграция хуков/папки данных (R31) |
| [DOC-01 Документы для публикации](tasks/DOC-01-publication-docs.md) | публикация | D-20, DEV-44 | review | manager | файлы в корне и `.github/` написаны; осталось: скриншоты, ссылка доната, лицензия, сверка с кодом, пробный запуск `release.yml` |

### v2 — утверждено PO и пользователем 09.12 (PLAN §12)

Порядок: D-17, D-18 и DEV-42 сразу → DEV-22 → DEV-24 → DEV-27 → DEV-29 → волна 2 (DEV-23, 36, 37) → DEV-40 → проверка пользователем (DEV-41) → DEV-28. Разработку v2 разработчик начинает после DEV-33/34/35.

| Задача | Волна | Зависит от | Статус | Кто | Заметка |
|---|---|---|---|---|---|
| [DEV-42 Установка CLI claude, закрытие AC-7](tasks/DEV-42-install-claude-cli.md) | 1 | согласие пользователя | todo | dev | только с согласия пользователя |
| [DEV-22 «Да, и больше не спрашивать»](tasks/DEV-22-allow-always.md) | 1 | DEV-12, D-10 | review | dev | go: поля permission_suggestions и updatedPermissions есть (docs + бинарник CLI 2.1.340). Split-кнопка, ответ хука, итог карточки готовы, 76 тестов. Осталось проверить на живом claude, что запрос больше не приходит (ждём логин, DEV-42) |
| [DEV-24 Трей, «Не беспокоить», скрытие](tasks/DEV-24-tray-dnd.md) | 1 | DEV-33, DEV-34, DEV-08, D-17 | review | dev | Трей (4 состояния), меню, «Не беспокоить», скрытие иконки (1 ч/до завтра/навсегда), панель у трея. 81 тест. Windows-ветка и вид значка на скриншоте не проверены |
| [DEV-27 Настройки v2](tasks/DEV-27-settings-v2.md) | 1 | DEV-16, DEV-24 | review | dev | Группа «Уведомления» (DND, «Когда Claude закончил», звук + «Проверить»), карточка первого запуска; звук при вопросе заодно реализован. Поле сочетания — в DEV-23 |
| [DEV-29 Уведомление «Claude закончил»](tasks/DEV-29-done-notification.md) | 1 | DEV-21, DEV-24, DEV-27 | review | dev | Условия показа, тексты, длительность — 85 тестов, событие проверено вживую. Системное уведомление на неподписанной macOS не показывается (R18); по решению PO добавлен запасной путь: звук «готово», значок трея, пункты «Готово: …» в меню трея, подсказка и кнопка в настройках |
| [DEV-23 Горячие клавиши](tasks/DEV-23-hotkeys.md) | 2 | DEV-33, DEV-34, D-11 | review | dev | AC-17: глобальное сочетание, клавиши в панели, поле записи, подсказки, фокус. 90 тестов |
| [DEV-36 Экран первого запуска](tasks/DEV-36-first-run.md) | 2 | D-18, DEV-16, DEV-33 | review | dev | Сделан в DEV-27 (карточка, флаг welcomeSeen, «Подключить хуки»); повторный показ из настроек не делал |
| [DEV-37 Звук при вопросе](tasks/DEV-37-question-sound.md) | 2 | DEV-27, DEV-24 | todo | dev | AC-18 |
| [DEV-38 Зависшие действия, серые агенты](tasks/DEV-38-small-states.md) | отложено | D-19, DEV-32 | backlog | dev | AC-20 отложен |
| [DEV-39 «Продолжить сессию»](tasks/DEV-39-continue-session.md) | отложено | DEV-14, DEV-42 | backlog | dev | AC-20 отложен |
| [DEV-40 Сборка .exe](tasks/DEV-40-win-build.md) | Windows | DEV-19 | todo | dev | `.exe` без подписи; способ сборки — спросить пользователя (Wine = установка) |
| [DEV-41 Проверка на настоящей Windows](tasks/DEV-41-win-manual-check.md) | Windows | DEV-40 | todo | пользователь | проверяет сам на втором компьютере по `docs/WINDOWS-CHECK.md` |
| [DEV-43 Нативный blur (исследование)](tasks/DEV-43-native-blur.md) | отменено | DEV-33, B-06 | backlog | dev | PO: blur в v2 не делаем |
| [DEV-28 v2: регрессия и самопроверка](tasks/DEV-28-v2-selfcheck.md) | закрытие | все выбранные | review | dev | Регрессия 90 тестов, аудит Windows, .dmg и .exe пересобраны |

### Linux — версия 0.3.0 (утверждено, после публикации; PLAN §14)

Начинать после выпуска 0.2.0 и публикации. Проверка — по `docs/LINUX-CHECK.md`.

| Задача | Этап | Зависит от | Статус | Кто | Заметка |
|---|---|---|---|---|---|
| [D-21 Подсказки Linux в интерфейсе](tasks/D-21-linux-hints.md) | 0.3.0 | D-07, D-13 | todo | design | композитор, трей, Wayland, нет wmctrl |
| [DEV-45 platform/linux](tasks/DEV-45-linux-platform.md) | 0.3.0 | DEV-14, DEV-13, DEV-44 | todo | dev | терминалы, окно сессии X11/Wayland |
| [DEV-46 Особенности Linux, подсказки, README](tasks/DEV-46-linux-window-quirks.md) | 0.3.0 | DEV-45, D-21, DEV-24, DEV-23 | todo | dev | |
| [DEV-47 AppImage + .deb в Actions](tasks/DEV-47-linux-packaging.md) | 0.3.0 | DEV-44, DEV-45 | todo | dev | ветка в release.yml уже есть |
| [DEV-48 Проверка Ubuntu X11/Wayland, KDE](tasks/DEV-48-linux-verification.md) | 0.3.0 | DEV-45…DEV-47 | todo | dev + пользователь | VM — только с согласия пользователя |

## Критерии приёмки → задачи

| AC | Задачи | Принято PO |
|---|---|---|
| AC-1 запуск, поверх всех, перетаскивание, раскрытие | DEV-01, DEV-03, DEV-04, DEV-10, D-02, D-03 | ✅ принято (мышь — проверено пользователем) |
| AC-2 хуки сливаются и откатываются | DEV-02, DEV-09, DEV-16, D-07 | ✅ принято |
| AC-3 сессии со статусом и инструментом | DEV-06, DEV-07, DEV-08, DEV-11, D-05 | ✅ принято |
| AC-4 субагенты появляются и исчезают | DEV-08, DEV-11, D-05 | ✅ принято |
| AC-5 карточка разрешения: Да / Нет / Открыть терминал | DEV-07, DEV-12, DEV-13, D-04 | ✅ принято (Да проверен PO) |
| AC-6 выключенный виджет не мешает | DEV-09, DEV-17 | ✅ принято по отчёту dev |
| AC-7 вкладка «Терминал» запускает claude | DEV-14, DEV-15, D-06 | ⚠️ частично: Terminal.app; CLI claude не установлен, iTerm2/Warp/Ghostty не проверены |
| AC-8 код работает на Windows | DEV-13, DEV-14, DEV-18, DEV-19 | ⚠️ только код; нужна проверка на Windows |
| AC-9 (v1) «Claude закончил»: галочка до наведения | DEV-21, D-09 | ✅ принято |
| AC-10 (v1) 5 языков без перезапуска, без «дыр» и обрезанных кнопок | DEV-25, DEV-26, D-13 | ✅ принято |
| AC-11 (v1) поведение и размер панели: булавка, задержки, размеры, сразу и сохраняется, 5 языков | D-14, DEV-30, DEV-31 | ✅ принято |
| AC-12 (v1) подробности сессии: аккордеон, путь и время, запрос, действие и лента 5 действий, субагенты, «Открыть окно», подсказка без хуков | D-15, DEV-32 | ✅ принято |
| AC-13 (v1) иконка на месте, панель рядом, клик по иконке, «Открывать: при наведении / по клику» | D-16, DEV-33, DEV-34, DEV-35 | в работе |
| AC-22 (0.3.0) Linux: AppImage/.deb, чек-лист на Ubuntu X11/Wayland и KDE, подсказки вместо падений | D-21, DEV-45…DEV-48 | утверждено, после публикации |
| AC-14…AC-21 (v2, проект PLAN §12.3) трей, уведомление, «Да, всегда», горячие клавиши, первый запуск, Windows, малые улучшения, регрессия | D-17…D-19, DEV-22…DEV-24, DEV-27…DEV-29, DEV-36…DEV-43 | утверждено (AC-20 отложен) |

## Заметки / блокеры
<!-- Дописывайте сюда строкой: дата — кто — что. -->
- 2026-12-09 — менеджер — на машине нет Node.js и CLI `claude`, `~/.claude/settings.json` отсутствует; вопросы к PO — PLAN.md §6.
- 2026-12-09 — дизайнер — все экраны в одном `design/mockup.html` (вместо отдельных файлов по папкам из задач); CSS компонентов — `design/widget.css`, брать как есть. Описание — `design/SPEC.md`.
- 2026-12-09 — дизайнер — РЕШЕНИЕ PO: в первую версию добавлено состояние «Claude закончил» (`.is-done`): галочка на иконке, сбрасывается при наведении курсора на виджет. Описание — `design/SPEC.md` §11.1, макет — `design/mockup.html` §8. CSS дописан в конец `widget.css` (секция 16) и `tokens.css` — скопировать оба файла в `app/` заново. «Да, всегда», горячие клавиши, трей и «Не беспокоить», уведомления о завершении — идеи v2 (SPEC §12), в первую версию не входят. Языки (en, ru, es, zh-CN, ja; строки в `design/i18n/`) — тоже в первой версии (решение PO), SPEC §11.2; по умолчанию язык системы, если он среди пяти, иначе en.
- 2026-12-09 — менеджер — заведены DEV-21…DEV-29 и строки D-09…D-13. После поправки PO: в v1 только DEV-21 (упрощённый, без уведомления); DEV-25/26 (языки) — blocked до решения PO; DEV-22…24, 27…29 — бэклог v2. См. PLAN.md §7.
- 2026-12-09 — менеджер — РЕШЕНИЕ PO: языки входят в v1 → DEV-25, DEV-26 переведены в todo (AC-10). Бэклог v2 — PLAN.md §8; критерии v2 будут заданы при старте v2.
- 2026-12-09 — менеджер — PO подтвердил AC-9 и AC-10. Новое требование пользователя в v1 — AC-11 «Поведение и размер панели»: заведены D-14, DEV-30, DEV-31 (PLAN.md §10). Разработчик ждёт D-14.
- 2026-12-09 — менеджер — PO: в v1 добавлены AC-12 «Подробности сессии» (D-15, DEV-32) и баги B-01, B-02 (дизайнер → разработчик). PLAN.md §11.
- 2026-12-09 — дизайнер — D-14, D-15 готовы; дизайн B-01 (нейтральный бейдж с вырезом, окно иконки +4 px) и B-02 (фон панели .96) готов, остаётся код (разработчику написано: `npm run sync-design`).
- 2026-12-09 — дизайнер — «готово» стало отдельной меткой .orb__done (низ слева, видна при любом кольце), SPEC §11.1, widget.css §23; 6 ключей из EXTRA перенесены в design/i18n (+ orb.hasDone), 163 ключа; MCP-имена инструментов усекаются (§23).
- 2026-12-09 — PO — финальная приёмка v1: AC-1…6, 9…12 приняты; AC-7 и AC-8 условно (нет claude CLI и Windows-машины). .dmg собран.
- 2026-12-09 — дизайнер — D-08: иконка приложения design/icon/{icon.svg,icon.png 1024,icon.icns,icon.ico}, собрана встроенными sips/iconutil/AppKit, ничего не устанавливалось.
- 2026-12-09 — дизайнер — B-05 (дизайн): --shadow-icon компактная (0 1px 4px …), hover без scale (brightness), бейдж и метка «готово» вынос −5 px; всё в пределах поля 8 px. SPEC §2 и §13 (поправка B-05).
- 2026-12-09 — PO — B-05 (квадратная тень иконки) принят: пользователь подтвердил на реальных обоях.
- 2026-12-09 — дизайнер — v1.2: число сессий внутри орба (widget.css §24, SPEC §11.7, mockup §1), перенесено из app.css; ключ tab.settingsClose в design/i18n (165 ключей); шестерёнка-переключатель описана в SPEC §11.7.
- 2026-12-09 — дизайнер — AC-13: иконка остаётся, панель рядом (SPEC §11.8, widget.css §25, mockup §15: 4 угла, бок, 3 размера); B-06: --panel-bg непрозрачный, blur убран (SPEC «Поправка B-06»).
- 2026-12-09 — дизайнер — v1.4: «Открывать панель» (при наведении / по клику) в Настройки → Панель: mockup §4 и §13, SPEC §11.10, widget.css §26, i18n set.openMode* (169 ключей).
- 2026-12-09 — менеджер — учтены B-03…B-06 (приняты/исправлены), AC-13 (D-16 done; DEV-33…35 в работе). Подготовлен план v2: PLAN.md §12 (состав, AC-14…AC-21, порядок, риски R25–R30, вопросы 20–25); задачи D-17…D-19, DEV-36…DEV-43 заведены, остальные v2-задачи переведены из backlog в todo «ждёт утверждения». Утверждает PO с пользователем.
- 2026-12-09 — PO — AC-13 (панель рядом с иконкой, клик/наведение, openMode) принят: тесты 72/72, .dmg пересобран. v1 закрыта; Windows и AC-7 (claude CLI) переносятся в v2.
- 2026-12-09 — менеджер — v2 УТВЕРЖДЁН: волна 1 → волна 2, Windows — `.exe` + проверка пользователем (`docs/WINDOWS-CHECK.md`), CLI — официальным установщиком; AC-20 отложен (D-19, DEV-38, DEV-39 → backlog), DEV-43 отменён. D-17, D-18 дизайнеру — сразу. PLAN §12.8.
- 2026-12-09 — дизайнер — D-17 и D-18 готовы: значки трея design/tray/ (4 состояния, mac template @1x/@2x, win ico 16+32), mockup §11, §16 (первый запуск, 4 размера), §17 (уведомление, звук, группа «Уведомления»), SPEC §14, widget.css §26–27, i18n 190 ключей.
- 2026-12-09 — дизайнер — луна «Не беспокоить» перенесена вверх справа, приглушается только заливка орба (widget.css §19, SPEC §14.7, mockup §18).
- 2026-12-09 — дизайнер — по просьбе пользователя: метка «готово» с зелёной обводкой, метки поверх кольца (widget.css §28, SPEC §14.8).
- 2026-12-09 — дизайнер — запасной путь уведомлений: звук «когда закончил», подсказка «выключены в системе», пункты «Готово» в меню трея, «Проверить» активна в DND (widget.css §29, mockup §11/§17, SPEC §14.9, i18n 196 ключей).
- 2026-12-09 — дизайнер — ребрендинг Hive: 3 варианта иконки в design/rebrand/ (hive-a/b/c.svg, index.html), основной дизайн не менялся, ждём выбора пользователя.
- 2026-12-09 — менеджер — РЕШЕНИЕ пользователя: публикация на GitHub как Hive (Agent Hive, `agent-hive`, «desktop companion for Claude Code (unofficial)»), с кнопкой доната; иконка — вариант B (соты), янтарь, вопрос фиолетовый; ребрендинг входит в 0.2.0. D-20 и DEV-44 в работе. Написаны README.md/README.ru.md, CONTRIBUTING, CHANGELOG, ROADMAP, шаблоны issue, FUNDING.yml (заглушка), release.yml (не проверен). PLAN §13, вопросы 26–29.
- 2026-12-09 — дизайнер — ребрендинг Hive применён: токены (янтарь #F2A93B, вопрос #8B7CF6, текст на янтаре #3B2410), глифы (logo.svg, logo-small.svg), icon/ и tray/ пересобраны, имя Hive в i18n и SPEC §15, mockup обновлён.
- 2026-12-09 — дизайнер — правки орба v3.1: белый глиф и цифры с тенью, «готово» зелёный кружок без кольца, кольцо статуса вплотную (SPEC §15.5).
- 2026-12-09 — менеджер — РЕШЕНИЕ пользователя: Linux — 0.3.0 после публикации. PLAN §14 (AC-22, R37–R41, вопросы 30–31), задачи D-21, DEV-45…DEV-48 (todo), `docs/LINUX-CHECK.md`, ROADMAP/CHANGELOG/README обновлены.
- 2026-12-09 — дизайнер — «О программе» и подэкран «Поддержать проект»: макет §19, строки перенесены из EXTRA в design/i18n (209 ключей), SPEC §15.6.
- 2026-12-10 — PO — запрос пользователя: агенты, навыки и оркестратор. Менеджер разбил на TEAM-01…12 ([FEAT-TEAM](tasks/FEAT-TEAM-agents-orchestrator.md)), дизайнер описал вкладку «Команда», разработчик реализовал и покрыл тестами (TEAM-01…09 done). TEAM-10…11 — backlog, TEAM-12 — дизайнеру.
