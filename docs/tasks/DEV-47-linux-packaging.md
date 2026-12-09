# DEV-47 — Сборка AppImage и .deb (опционально .rpm) в GitHub Actions

**Кто:** разработчик · **Этап:** 0.3.0 (Linux) · **Оценка:** 1–1,5 ч · **Зависит от:** DEV-44, DEV-45 · **Блокирует:** DEV-48
**AC:** AC-22

## Что сделать
- `app/package.json`: скрипт `dist:linux`, секция `linux` (`target: [AppImage, deb]`, `category: Development`, иконка `build/icon.png`), `artifactName`; `.rpm` — только если без лишних зависимостей.
- `.github/workflows/release.yml`: ветка `ubuntu-latest` уже вписана менеджером — проверить и поправить (имена файлов, зависимости `fpm`/`rpm`).
- Сборка на ubuntu-runner, артефакты `*.AppImage`, `*.deb` в Releases. Без подписи.

## Критерии готовности
- [ ] Workflow собирает оба пакета на тестовом теге; файлы открываются (AppImage — `chmod +x`, `.deb` — `dpkg -i` в DEV-48).
