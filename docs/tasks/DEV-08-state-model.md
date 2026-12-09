# DEV-08 — Модель состояния: сессии, инструменты, агенты, вопросы

**Кто:** разработчик · **Этап:** M2 · **Оценка:** 2–3 ч · **Зависит от:** DEV-06, DEV-07 · **Блокирует:** DEV-11, DEV-12
**AC:** AC-3, AC-4, AC-5

## Цель
Один объект состояния, который renderer просто отображает.

## Что сделать
- Слить данные DEV-06 (файлы) и событий хуков по `session_id`.
- **Текущее действие** сессии: `PreToolUse` → `{tool, summary, startedAt}`; `PostToolUse`/`Stop` → сброс. `summary`: Bash → `command`, Edit/Write/Read → путь, WebFetch → URL, иначе — имя инструмента.
- **Агенты**: `PreToolUse` с `tool_name` ∈ {`Task`,`Agent`} → добавить по `tool_use_id` (`description`, `subagent_type`, сессия, время старта); `PostToolUse` с тем же `tool_use_id` → удалить. Плюс сброс агентов сессии на `SessionEnd`.
- **Вопросы**: разрешения (из `/permission`) и вопросы без разрешения — `PreToolUse` для `AskUserQuestion`/`ExitPlanMode` и `Notification` кроме `idle_prompt`. Снимать вопрос, когда сессия пошла дальше (следующий `PreToolUse`/`PostToolUse`/`UserPromptSubmit`/`Stop`).
- Производные: состояние индикатора (серый / зелёный + число busy-сессий / «?»), флаг «хуки подключены».
- Рассылка в renderer по IPC (с троттлингом, ≤ 10 раз/с).

## Входные материалы
- BRIEF «Источники данных» п.3–4, «Вкладка Статус»; фикстуры DEV-02.

## Результат (файлы)
- `app/src/main/state.ts`, `app/test/state.test.ts` (сценарии из фикстур).

## Критерии готовности
- [ ] Тест: запуск и завершение субагента → появляется и исчезает.
- [ ] Тест: Bash `npm test` → `Bash · npm test`, после `PostToolUse` действие сброшено.
- [ ] Тест: Notification `idle_prompt` не создаёт вопрос, другие — создают.
- [ ] Индикатор считается по правилам BRIEF.
