# DEV-14 — Обнаружение терминалов и запуск `claude "…"` в папке

**Кто:** разработчик · **Этап:** M4 · **Оценка:** 2–3 ч · **Зависит от:** DEV-01 · (от дизайна не зависит) · **Блокирует:** DEV-15
**AC:** AC-7, AC-8

## Цель
`listTerminals()` и `launch(terminal, cwd, prompt)` для обеих ОС.

## Что сделать
- Обнаружение установленных:
  - macOS: Terminal (всегда), iTerm2, Warp, Ghostty — по наличию `.app` в `/Applications`, `~/Applications` (или `mdfind kMDItemCFBundleIdentifier`).
  - Windows: Windows Terminal (`wt.exe` в PATH / WindowsApps), PowerShell (`pwsh` или `powershell`), cmd (всегда).
- Запуск в папке с командой `claude "<текст>"`:
  - Terminal — `osascript` `do script "cd <cwd> && claude <arg>"`; iTerm2 — AppleScript; Warp/Ghostty — их CLI/URL-схема или `open -a … --args`, задокументировать ограничения.
  - Windows — `wt -d <cwd> <shell> -c …`, `start powershell -NoExit -Command …`, `start cmd /k …`.
- **Экранирование** текста пользователя для каждого шелла (кавычки, `$`, `` ` ``, `%`, `^`, `!`, переводы строк) — главная ловушка, покрыть тестами.
- Если `claude` не найден в PATH — показать понятную ошибку (см. PLAN, вопрос №1).

## Входные материалы
- BRIEF «Вкладка Терминал»; PLAN риск R10.

## Результат (файлы)
- `app/src/platform/terminals-darwin.ts`, `app/src/platform/terminals-win32.ts`, `app/test/escape.test.ts`.

## Критерии готовности
- [ ] macOS: Terminal открывается в выбранной папке с правильной командой.
- [ ] Тесты экранирования для каждого поддерживаемого шелла, включая текст с кавычками и `$(rm -rf ~)` (не должен выполниться).
- [ ] Список показывает только установленные терминалы.
