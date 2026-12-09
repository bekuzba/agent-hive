# DOC-01 — Документы для публикации на GitHub

**Кто:** менеджер · **Этап:** публикация · **Зависит от:** D-20, DEV-44 (скриншоты, имена файлов)
**AC:** публикация на GitHub

## Сделано (09.12, без git init и push)
Корень проекта: `README.md` (EN), `README.ru.md`, `CONTRIBUTING.md`, `CHANGELOG.md` (0.1.0 = v1, 0.2.0 = v2 + ребрендинг), `ROADMAP.md`; `.github/ISSUE_TEMPLATE/{bug_report,feature_request,config}.yml`, `.github/FUNDING.yml` (заглушка), `.github/workflows/release.yml` (сборка `.dmg` и `.exe` по тегу `v*`, выгрузка в Releases; не запускался). `docs/screenshots/` — пустая папка под скриншоты.

## Что осталось до публикации (кому)
- [ ] Скриншоты: `icon-states.png`, `panel-status.png` (+ `panel-question`, `session-details`, `settings`, `languages`) — дизайнер/разработчик после ребрендинга.
- [ ] Ссылка на пожертвования в `README*.md` и `FUNDING.yml` — пользователь.
- [ ] Лицензия и файл `LICENSE`; в `package.json` сейчас `UNLICENSED` — решение пользователя.
- [ ] Имя пользователя/организации GitHub в `git clone …/<you>/agent-hive.git`.
- [ ] Сверка README с кодом: папка данных, маркер хука, имена артефактов, «никаких данных не отправляется» — разработчик (DEV-44).
- [ ] Пробный запуск `release.yml` на тестовом теге в репозитории (нельзя проверить без GitHub).
- [ ] Решить, что публиковать из `docs/` (BRIEF, PLAN, STATUS, tasks — внутренние рабочие материалы), `design/` и `.DS_Store` — `.gitignore` (`node_modules`, `app/dist`, `app/.tools`, `.DS_Store`).
