# Hive — приложение (для разработчика)

Electron-приложение, чистый JS без сборки. Описание проекта, установка и скриншоты — в [корневом README](../README.md); требования — [../docs/BRIEF.md](../docs/BRIEF.md), макеты и токены — [../design/](../design/). Как участвовать — [../CONTRIBUTING.md](../CONTRIBUTING.md).

## Запуск

Нужны Node.js 22+ и npm. Из папки `app/`:

```bash
npm ci
```

```bash
npm start
```

```bash
npm test
```

- `npm ci` сам докачивает бинарник Electron (скрипт `postinstall`).
- Сборка: `npm run dist:mac` (`Hive-<версия>.dmg` в `dist/`), `npm run dist:win` (`Hive-Setup-<версия>.exe`, NSIS). Сборки не подписаны.
- После обновления макетов дизайнером: `npm run sync-design` (копирует токены, стили, спрайт, i18n, значки трея и приложения из `../design/`).

## Подключение хуков

Виджет → шестерёнка → «Хуки Claude Code» → **Подключить** (или кнопка «Подключить» в баннере на вкладке «Статус»).

Что происходит:
1. Перед первой записью `~/.claude/settings.json` копируется в `~/.claude/widget/settings.backup-<дата>.json`.
2. В `hooks` добавляется по одной записи на 9 событий (`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `Notification`, `Stop`, `SubagentStop`, `SessionEnd`, `PermissionRequest`). Чужие записи не трогаются, формат файла (отступы, перевод строки) сохраняется, запись атомарная.
3. Команда хука — однострочный `curl`, например:
   ```
   curl -s -o /dev/null -K "/Users/me/.claude/widget/claude-widget-event.curlrc" --data-binary @- || true
   ```
   Адрес, порт и токен лежат в `.curlrc` (права 0600), а не в `settings.json`. Поэтому смена порта не требует переустановки хуков. Маркер `claude-widget` в пути позволяет найти и удалить только свои записи.

**Отключить** удаляет только наши записи и пустые контейнеры, которые создали мы: файл возвращается байт в байт. Если файла не было до подключения, он удаляется.

Если виджет не запущен, `curl` сразу получает «connection refused», `|| true` даёт код 0 и пустой вывод: Claude Code работает как обычно. Таймауты: события — `max-time 2` с (хук 5 с); `PermissionRequest` — хук 600 с, виджет сам отпускает запрос по настройке «Ждать ответа» (10–590 с, по умолчанию 120).

## Как устроено

| Файл | Что делает |
|---|---|
| `src/main/main.js` | окно (прозрачное, без рамки, поверх всех, на всех рабочих столах, без кражи фокуса), hover-опрос курсора, раскрытие к центру экрана, перетаскивание, IPC |
| `src/main/server.js` | HTTP `127.0.0.1:<порт>`: `POST /event`, долгий `POST /permission`, токен, лимит тела, таймаут |
| `src/main/sessions.js` | `~/.claude/sessions/<pid>.json` + проверка жив ли pid |
| `src/main/state.js` | модель: сессии, текущий инструмент, субагенты (`Task`/`Agent`), вопросы (`PermissionRequest`, `AskUserQuestion`, `ExitPlanMode`, `Notification`) |
| `src/main/hooks-installer.js` | установка/удаление хуков, бэкап, статус |
| `src/main/config.js` | `~/.claude/widget/`: `config.json` (порт, токен), `prefs.json`, `.curlrc` |
| `src/main/platform/{darwin,win32}.js` | терминалы (поиск и запуск `claude "<текст>"`), дерево процессов, активация окна сессии |
| `src/main/preload.js` | мост IPC (`contextIsolation`, `sandbox`) |
| `src/renderer/` | UI по `design/` |

Файлы виджета: `~/.claude/widget/` (`config.json`, `prefs.json`, `install-state.json`, `*.curlrc`, резервные копии).

### Платформы
- **macOS.** Терминалы: Terminal, iTerm2, Warp, Ghostty (показываются только установленные в `/Applications` или `~/Applications`). Terminal и iTerm2 запускаются через временный `.command`-файл (`open -a`), прав Automation не нужно. Ghostty: `open -na Ghostty --args --working-directory= -e`. Warp: launch configuration в `~/.warp/launch_configurations/claude-widget.yaml` + `warp://launch/…`. Активация окна: `ps` → первый `.app` выше процесса сессии → для Terminal/iTerm2 выбор вкладки по tty через AppleScript (при первом использовании macOS спросит разрешение Automation); иначе или при отказе `open -a <app>`.
- **Windows.** Терминалы: Windows Terminal (если есть `wt.exe`), PowerShell, cmd. Запуск через временный `.ps1`/`.bat` в новом окне. Дерево процессов и активация — PowerShell (`Win32_Process`, `user32!SetForegroundWindow` с обходом блокировки фокуса, в крайнем случае мигание в панели задач). Окно виджета не фокусируемое, фокус берётся только при клике в поле ввода. Хуки выполняются Claude Code через Git Bash, поэтому команда та же, путь к `.curlrc` пишется с прямыми слэшами.

### Отладка
`CLAUDE_WIDGET_DEBUG=1 npm start` включает `POST /debug` (с тем же токеном): `{"action":"expand"|"collapse"|"shot","file":"…png"|"js","code":"…"}`. Используется для проверки UI без доступа к экрану.
