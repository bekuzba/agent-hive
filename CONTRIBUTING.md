# Contributing to Hive

Thanks for helping! Hive is a small Electron app (plain JavaScript, no build step) that shows Claude Code sessions in an always-on-top overlay. Bug reports, translations, design feedback and pull requests are all welcome.

> Hive is an unofficial project, not affiliated with Anthropic.

## Ways to help

- **Report a bug** or **suggest a feature** with the issue templates.
- **Test on Windows.** Windows support is experimental; reports with your Windows version are very valuable.
- **Translate.** Strings live in `design/i18n/<lang>.json` (en, ru, es, zh-CN, ja). To add a language, copy `en.json`, translate the values, keep the keys and `_one/_few/_many/_other` plural suffixes.
- **Fix something** — see issues labelled `good first issue`.

## Project layout

| Folder | What is in it |
|---|---|
| `app/` | the application: `src/main` (windows, server, state, hooks installer), `src/renderer` (UI), `test/` |
| `design/` | design source of truth: `SPEC.md`, `tokens.css`, `widget.css`, `mockup.html`, icons, `i18n/` |
| `docs/` | requirements, plan and task notes |

UI styles come from `design/`; after changing them run `npm run sync-design` in `app/` to copy them into the app.

## Development setup

Requires Node.js 24 LTS.

```bash
cd app
npm install
npm start          # run the widget
npm test           # unit tests (node:test)
```

Debug helper: `CLAUDE_WIDGET_DEBUG=1 npm start` enables a local `/debug` endpoint (same token as hooks) for taking screenshots and expanding/collapsing the panel.

To try hook events without a real Claude Code session, send a request to the local server using the address and token from `~/.claude/widget/config.json`.

## Pull requests

1. Open an issue first for anything larger than a small fix, so we can agree on the approach.
2. Keep a PR focused on one thing.
3. `npm test` must pass. Add or update tests for logic you change (state model, geometry, hooks installer, text utilities).
4. No hard-coded user-visible strings in the renderer: use `t('key')` and add the key to **all five** `design/i18n/*.json` files.
5. Platform code goes under `app/src/main/platform/{darwin,win32}.js`; don't call macOS-only or Windows-only APIs from shared code without a platform check.
6. Changes to the hooks installer must keep this guarantee: *connect, then disconnect restores `settings.json` byte-for-byte*. Tests cover it.
7. UI changes: attach a screenshot, check all three panel sizes and at least English plus one longer language (e.g. Russian).
8. Update `CHANGELOG.md` under "Unreleased".

## Commit style

Short imperative subject (`Fix panel position near screen edge`), details in the body if needed.

## Reporting security issues

Please **do not open a public issue** for vulnerabilities (for example anything that lets another program or website reach the local hook server, or leaks the token). Use GitHub's private vulnerability reporting on the repository's **Security** tab; if that is unavailable, contact the maintainer through the contact method on the maintainer's profile. We aim to reply within a week.

Hive's security model in short: the server listens on `127.0.0.1` only, every request needs a token stored with file mode `0600`, and `settings.json` changes are backed up and reversible.

## Code of conduct

Be kind and constructive. Harassment or personal attacks are not tolerated.
