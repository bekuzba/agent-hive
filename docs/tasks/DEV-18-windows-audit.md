# DEV-18 — Аудит Windows-совместимости

**Кто:** разработчик · **Этап:** M5 · **Оценка:** 2 ч · **Зависит от:** DEV-13, DEV-14, DEV-16 · **Блокирует:** DEV-19
**AC:** AC-8

## Цель
Убедиться, что на Windows код запускается и нет macOS-only API без запасного варианта.

## Что сделать
- Пройтись по коду: `grep` на `osascript`, `open -a`, `ps `, `/Users`, `~/`, `'/'` в путях, `process.platform`, `app.dock`, `setVisibleOnAllWorkspaces`, `type:'panel'`, `vibrancy` и т.п. Каждое использование — за проверкой платформы или в `platform/darwin.ts`.
- Пути — только `path.join`/`os.homedir()`; переводы строк; регистр имён файлов.
- Команда хука для Windows (DEV-09) — сверить с выводами DEV-02.
- Прозрачное окно, always-on-top, фокус — сверить с рисками R2.
- Если у PO есть Windows/VM — дать инструкцию для запуска (PLAN, вопрос №5).

## Входные материалы
- Весь `app/src`; PLAN риски R2, R5, R9, R11.

## Результат (файлы)
- `app/docs/windows-audit.md` — таблица «место в коде → как решено на Windows».

## Критерии готовности
- [ ] Ни одного macOS-only вызова без ветки для Windows.
- [ ] Модули `platform/win32*` загружаются (`require`) на macOS без ошибок (unit-тест с подменой `process.platform`).
