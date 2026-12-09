# Hive — справка для Claude

Прочитай перед работой. Личное и текущий статус лежат в `CLAUDE.local.md` (не в git); если его нет, спроси пользователя. Здесь кратко: что за проект, как он устроен, кто чем занимается и какие правила соблюдать. Пользователь пишет по-русски, отвечай по-русски.

## Что это

**Hive** (раньше «Claude Widget») — неофициальный настольный компаньон для Claude Code. Это плавающая иконка поверх всех окон с индикатором состояния: простой, работает, вопрос, готово. По наведению или клику рядом открывается панель:
- **«Статус»**: сессии Claude Code, подробности сессии, агенты и карточки вопросов о разрешении (Да / Нет / Открыть терминал / «Да, и больше не спрашивать»);
- **«Терминал»**: запуск `claude` в выбранной папке;
- **«Настройки»**.

Ещё есть значок в трее, «Не беспокоить», глобальная горячая клавиша ⌃⇧Space, уведомление «Claude закончил» и пять языков: en, ru, es, zh-CN, ja.

- Репозиторий: https://github.com/bekuzba/agent-hive. Публичный.
- Лицензия MIT. Автор в git: `bekuzba <bekuzba@users.noreply.github.com>`.
- Текущая версия **0.3.0**. Платформы: macOS (dmg x64), Windows (NSIS exe) и Linux (AppImage, deb), без подписи.


## Устройство

```
/            README.md, README.ru.md, ROADMAP.md, CHANGELOG.md, CONTRIBUTING.md, LICENSE, .github/
docs/        менеджмент: BRIEF.md (ТЗ), PLAN.md, STATUS.md (таблица задач), tasks/*.md,
             WINDOWS-CHECK.md, LINUX-CHECK.md, screenshots/ (картинки для README)
design/      дизайн: SPEC.md, tokens.css, widget.css, mockup.html, i18n/*.json, icon/, tray/, rebrand/
app/         Electron-приложение
  src/main/      main.js (окна, IPC, /debug), server.js (HTTP-приёмник хуков), state.js (состояние сессий),
                 hooks-installer.js, config.js (prefs), paths.js, tray.js, notify.js, geometry.js,
                 links.js (ссылки и адрес для пожертвований), platform/ (mac, win)
  src/renderer/  app.js, app.css, i18n.js, hotkeys.js, design/ (копия из design/ — не править руками)
  test/          node --test
  scripts/sync-design.js — копирует токены, CSS, i18n и иконки из design/ в app/
```

### Как это работает

- Приложение состоит из двух окон, иконки и панели: оба прозрачные и без рамки. Панель открывается **рядом** с иконкой (AC-13). Фон панели непрозрачный: `#1E1C1A`.
- В `~/.claude/settings.json` добавляются хуки: `curl` отправляет события на `127.0.0.1:<port>`. Токен лежит в `~/.claude/widget/*.curlrc` с правами 0600.
  - `/event` — события сессий и инструментов.
  - `/permission` — долгий запрос. Ответ: `hookSpecificOutput.decision.behavior` и при необходимости `updatedPermissions`.
  - `/debug` — работает только при `CLAUDE_WIDGET_DEBUG=1`. Действия: `expand{pin}`, `collapse`, `shot{target,file,delay}`, `js{target,code}`, `drag`, `cursor` и другие (см. `main.js`).
- Безопасность:
  - токен сравнивается через timingSafeEqual, тело запроса не больше 2 МБ;
  - окна работают с contextIsolation и sandbox, CSP `script-src 'self'`, текст экранируется через `esc()`;
  - `openExternal` открывает только https;
  - терминал запускается через execFile/spawn с экранированием для shell и AppleScript.
- Каталог данных Claude можно подменить через `CLAUDE_WIDGET_CLAUDE_DIR`. Так удобно запускать изолированный демо-экземпляр, не трогая настоящий конфиг.
- Настройки пользователя: `~/.claude/widget/prefs.json`. Порт и токен: `~/.claude/widget/config.json`.

### Команды (в `app/`)

Нужен Node.js в PATH (локальные особенности машины — в `CLAUDE.local.md`).

```bash
npm start              # запустить
npm test               # тесты
npm run sync-design    # после изменений в design/
npm run dist:mac       # dmg → app/dist/
npm run dist:win       # exe → app/dist/
```

- Релиз: тег `v*` запускает `.github/workflows/release.yml`. Он собирает mac и win, добавляет `SHA256SUMS.txt` и создаёт черновик релиза. Linux-сборка в нём закомментирована до DEV-47.
- Скриншоты для README снимаются на демо-экземпляре: `CLAUDE_WIDGET_CLAUDE_DIR=<scratch>` + `CLAUDE_WIDGET_DEBUG=1`. Сессии подаются вымышленные (`/Users/me/projects/shop-api` и т.п.), снимки делаются через `/debug shot`. Личные пути и имена в картинки не попадают.


## Бренд

- Палитра: янтарь `#F2A93B` с белым глифом соты, цвет вопроса `#8B7CF6` (фиолетовый), фон панели `#1E1C1A`.
- Строки интерфейса живут в `design/i18n/*.json` . Временные ключи — в `EXTRA` в `app/src/renderer/i18n.js`, потом их нужно перенести дизайнеру.


## Как организована работа («IT-компания»)

Пользователь — заказчик. Работа идёт в отдельных сессиях Claude Code, у каждой своя зона:

| Роль | Зона |
|---|---|
| PO и тестировщик (главная сессия) | приёмка, README, git, связь с пользователем |
| Менеджер | `docs/` (PLAN, STATUS, tasks) |
| Дизайнер | `design/` |
| Разработчик | `app/` |

ID сессий — в `CLAUDE.local.md`.

- Задачи и статусы смотри в `docs/STATUS.md`, критерии приёмки (AC-…) — в `docs/BRIEF.md` и `app/ACCEPTANCE.md`.
- Коммиты делает PO. Пушит пользователь через GitHub Desktop кнопкой Push origin, если явно не попросил иначе.
- Если сессии отказали в действии (например, писать вне своей папки), сам его не выполняй: спроси пользователя.

## Правила, которые нельзя нарушать

- Настоящий `~/.claude/settings.json` не менять, кроме подключения хуков, которое запускает сам пользователь кнопкой в приложении.
- Ничего не скачивать и не устанавливать без «да» пользователя. Никаких глобальных установок и `sudo`.
- Не вводить пароли и не логиниться за пользователя.
- Email пользователя никуда не писать. В git используется только noreply-адрес.
- Адрес для пожертвований — только тот, что в `app/src/main/links.js` (его проверяет тест), сеть **TRC20**. Не менять и не дублировать в других файлах без просьбы пользователя.
- При отладке не убивать рабочий виджет пользователя без возврата: после перезапуска в debug-режиме снова запусти обычный экземпляр (`npm start`).
- Не публиковать (push, релиз) без явной просьбы пользователя.
- Не коммитить `CLAUDE.local.md`: он в `.gitignore`.
