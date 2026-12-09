# DEV-13 — Активация окна сессии по дереву процессов (macOS + Windows)

**Кто:** разработчик · **Этап:** M4 · **Оценка:** 2–3 ч · **Зависит от:** DEV-06 · (от дизайна не зависит — можно делать раньше) · **Блокирует:** DEV-12 (кнопка), DEV-11 (клик)
**AC:** AC-5, AC-8

## Цель
`focusSession(pid)`: вывести вперёд окно, в котором идёт сессия.

## Что сделать
- Подняться по родителям от pid до первого GUI-приложения.
  - macOS: `ps -o ppid=,comm= -p <pid>` в цикле; GUI — путь внутри `*.app/Contents/MacOS/`; активация `open -a <app>` / `osascript -e 'tell application id "<bundle>" to activate'`. Для Terminal/iTerm2 — по возможности конкретное окно/вкладку по tty (бонус).
  - Windows: PowerShell `Get-CimInstance Win32_Process` (ParentProcessId), первый процесс с `MainWindowHandle ≠ 0`; активация через `AppActivate`/`SetForegroundWindow` (через PowerShell + `Add-Type`), запасной вариант — мигание в панели задач.
- Особые случаи: Claude Desktop (`entrypoint: claude-desktop`), VS Code (интегрированный терминал → активировать VS Code).
- Без нативных модулей (PLAN §4.2). Ошибки — в лог, UI не падает.
- Учесть разрешения macOS (Automation) — описать в README, что пользователь увидит.

## Входные материалы
- BRIEF «Открыть терминал / клик по сессии»; PLAN риск R9.

## Результат (файлы)
- `app/src/platform/darwin.ts`, `app/src/platform/win32.ts` (функции `findGuiAncestor`, `activate`), тест разбора вывода `ps`/PowerShell на фикстурах.

## Критерии готовности
- [ ] macOS: сессия в Terminal.app → окно Terminal выходит вперёд; сессия в Claude Desktop → Claude.app выходит вперёд.
- [ ] Windows-ветка написана, разбор вывода покрыт тестом на фикстуре.
- [ ] При ошибке — тихий лог, без исключения в UI.
