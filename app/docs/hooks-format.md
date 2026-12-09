# Формат хуков Claude Code — что используем

> Источник: официальная документация https://code.claude.com/docs/en/hooks (прочитана 09.12.2026) и сверка со строками установленного CLI 2.1.340 (`~/.local/share/claude/versions/2.1.340`). Настоящие payload на живой сессии сняты не были (CLI не залогинен, см. DEV-42).

## PermissionRequest — предложенные правила (DEV-22): решение **GO**

**Вход (stdin).** Как у PreToolUse (`session_id`, `transcript_path`, `cwd`, `permission_mode`, `hook_event_name`, `tool_name`, `tool_input`), но без `tool_use_id`, плюс необязательное поле `permission_suggestions` — «permission updates, которые Claude Code предлагает для этого запроса». Пример из документации:

```json
{
  "hook_event_name": "PermissionRequest",
  "tool_name": "Bash",
  "tool_input": { "command": "rm -rf node_modules", "description": "Remove node_modules directory" },
  "permission_suggestions": [
    { "type": "addRules", "rules": [{ "toolName": "Bash", "ruleContent": "rm -rf node_modules" }], "behavior": "allow", "destination": "localSettings" }
  ]
}
```

Документация предупреждает, что массив — не точный список пунктов диалога Claude Code; поле может отсутствовать.

**Ответ.** `hookSpecificOutput.hookEventName = "PermissionRequest"`, `decision`: `behavior` (`allow` / `deny`), для allow — `updatedInput` и `updatedPermissions`, для deny — `message`, `interrupt`. Хук «может вернуть одну из присланных `permission_suggestions` как свой `updatedPermissions`». Виджет возвращает выбранную запись **как есть**:

```json
{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow","updatedPermissions":[ <запись из permission_suggestions> ]}}}
```

**Записи `updatedPermissions`:** `addRules` / `replaceRules` / `removeRules` (поля `rules[{toolName, ruleContent?}]`, `behavior` allow|deny|ask, `destination`), `setMode` (`mode`, `destination`), `addDirectories` / `removeDirectories` (`directories`, `destination`). `destination`: `session` (только память), `localSettings` (`.claude/settings.local.json`), `projectSettings` (`.claude/settings.json`), `userSettings` (`~/.claude/settings.json`). Для MCP-инструмента `ruleContent` в allow-правиле не указывают.

**Что показывает виджет** (только из присланного, ничего не выдумываем):
- `addRules` + `behavior: allow` → «Да, и не спрашивать снова» (подсказка: правило и место);
- `setMode` + `mode: acceptEdits` → «Разрешать все правки файлов до конца этой сессии»;
- остальное (`bypassPermissions`, `addDirectories`, deny-правила, неизвестные `destination`) не показывается;
- нет подходящих записей — обычная кнопка «Да» без стрелки.

**Оговорки из документации:** код выхода 2 решением не считается; хук не вызывается для сетевых запросов песочницы; без `--permission-prompt-tool` в `-p`-режиме непрошеный запрос отклоняется, если его никто не одобрил (PermissionRequest-хук может); «правило allow не может одобрить то, что запрещено deny-правилом». В бинарнике CLI 2.1.340 есть поле `permission_suggestions` и валидация `updatedPermissions` (до 4096 записей), так что установленная версия формат поддерживает.

**Ещё не проверено:** что повторный такой же запрос после выбора «не спрашивать снова» действительно не приходит. Нужна залогиненная сессия (DEV-42).
