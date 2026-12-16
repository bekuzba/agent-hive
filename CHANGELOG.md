# Changelog

All notable changes are listed here. Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [SemVer](https://semver.org/).

## [Unreleased]

## [0.5.6] — 2026-12-16

### Changed
- Session card: one "Progress" timeline replaces the separate "Now", "Recent actions" and "Agents" blocks. Running helpers and the current tool sit at the top, followed by recent actions. The folder path is shortened (full path on hover). Not yet reviewed in a live window.

## [0.5.5] — 2026-12-16

### Fixed
- Windows: the icon could get stuck in drag mode when a mouse button release was lost, freezing the window. The drag now ends reliably. Not yet verified on a live machine; if it still freezes, send `~/.claude/widget/crash.log` and `diag.json`.

## [0.5.4] — 2026-12-15

### Fixed
- Background agents (helpers started in the background) no longer disappear from the session right after launch. Claude reports the launch as finished immediately, so Hive now keeps showing the helper until it really ends. Not yet verified on a live session.

## [0.5.3] — 2026-12-15

### Fixed
- Linux: the app runs through X11 (also under Wayland), so the window no longer closes right after opening and dragging works. The tray menu opens on right click, and the app icon is added in all sizes so it shows in the installed-apps menu. Not yet verified on a live Linux desktop.

## [0.5.2] — 2026-12-15

### Fixed
- Sessions started in a JetBrains IDE terminal (IntelliJ IDEA, PhpStorm, Rider, Android Studio and others) are now labelled "JetBrains" instead of being mistaken for PowerShell.

## [0.5.1] — 2026-12-15

Mascot thought bubbles, helpers inside sessions, plan usage bars, a manual update check, and groundwork for Codex.

### Added
- Plan usage above the sessions: how much of the 5-hour and weekly limit is used, with reset time. Opt-in (button in the panel or Settings): Hive adds a small `statusLine` to `~/.claude/settings.json` that forwards Claude Code's `rate_limits` to the local server and keeps your existing status line working. Pro/Max plans only; disconnecting restores the file.
- **Check now** button in Settings to look for a new version on demand.
- Codex support (early): a provider layer with a Codex adapter (hooks installer, event normalizer, permission replies), a Connect button for Codex, and an agent tag on sessions and permission cards.

### Changed
- Orb status indicators: the session count, "?" and the done check now appear in a thought-bubble cloud above the mascot's head instead of a corner badge. The icon window is 16 px larger so the cloud is never clipped.
- The mascot yawns after 10 minutes of idle (no sessions, not in Do Not Disturb).
- New mascot faces: long wait (a working session with no news for 5+ minutes, shown with a dots cloud), error and "always allow" glasses. Error and glasses are in the design and CSS but not wired to data yet.
- Session helpers (subagents) now show inside their own session: a count chip on the row and a short list under it (3 newest + "+N more"). The bottom "Agents" bar only appears for helpers whose session isn't in the list.

## [0.5.0] — 2026-12-14

New mascot, a friendlier first run, and lighter rendering.

### Changed
- New logo: a bee mascot head replaces the honeycomb glyph in the orb, panel header, app icon and tray icons. The orb shows the state with a face (idle, working, question, done, sleep).
- Beginner-friendly UX: step-by-step onboarding wizard (checks Claude Code, connects hooks, verifies the connection), plain-language texts, permission cards that explain what Claude wants to do and offer "Allow in this session", and a safer Team tab (intro, advanced section, delete confirmation).
- Team tab: all 19 agent templates now have detailed English instructions, and 19 new skill templates were added (30 in total).

### Fixed
- Lower CPU use: identical state updates are no longer sent to the windows, and the "working" pulse no longer animates box-shadow.

## [0.4.0] — 2026-12-10

New **Team** tab, resizable panel, session replies in the card, and Windows freeze fixes. After updating, press **Connect** once in Settings if hooks look outdated.

### Added
- The panel can be resized by dragging its edges or corners with the mouse (Windows, macOS, Linux). The size is remembered; picking a preset size in Settings resets it.
- **Team tab** — build a team of Claude Code agents without editing files by hand. Add agents (name, when to use, model, tools, instructions), create skills and attach them to agents, pick a work mode (Solo, Orchestrator, Pipeline, Build + review) and a recommended main model. Hive writes real Claude Code files: `.claude/agents/*.md`, `.claude/skills/*/SKILL.md` and a managed block in `CLAUDE.md`, for one project or for all projects. Ready-made templates: 19 agents (analyst, architect, code-reviewer, code-simplifier, critic, debugger, designer, document-specialist, executor, explore, git-master, planner, qa-tester, scientist, security-reviewer, test-engineer, tracer, verifier, writer) with 11 base skills already attached. Files not created by Hive are never overwritten or deleted, and `settings.json` is not touched. The provider layer is ready for other CLIs (Codex, Gemini CLI) later.
- When a session finishes, Claude's final reply is shown in the session card, and the card opens by itself (unless you already have another one open). The text comes from the Stop hook, with a fallback to the session transcript.

### Fixed
- Hive could freeze on Windows until restarted: session files and folder checks no longer block the main process, a crashed or unresponsive panel/icon page is reloaded automatically, and uncaught errors are logged to `~/.claude/widget/crash.log` instead of stopping the app. `diag.json` now reports the longest main-loop stall.
- A session interrupted with Esc no longer stays on "working"/"waiting" in the panel.

## [0.3.0] — 2026-12-09

**Linux support is new** (AppImage and .deb). Auto-update starts working from this version. **After updating, press «Подключить» (Connect) once in Settings** so the hooks are refreshed.


### Added
- When Claude Code isn't installed, the Terminal tab shows a "Claude Code not found" card with an **Install Claude Code** button (opens a terminal with the official install command and waits for Enter; nothing is installed silently), a docs link and a re-check. Strings in all 5 languages.


### Fixed
- Windows: the Terminal prompt could stop accepting input after a launch (the field was disabled during launch and lost focus). It is now read-only while launching and refocused afterwards.
### Added (Linux)
- `platform/linux`: terminal detection and launch, X11 session-window activation (`wmctrl`/`xdotool`, `WINDOWID`), Wayland fallback, XDG autostart, absolute `claude` path.
- Dismissible Linux hints in Settings (Wayland, missing `wmctrl`/`xdotool`, GNOME tray, compositing).
- `dist:linux` script and AppImage + `.deb` job in the release workflow.

### Added (auto-update)
- Update checks against GitHub Releases (`electron-updater`), on start and every 6 hours, with a «Check for updates» switch in Settings (5 languages).
- Windows (NSIS) and Linux (AppImage): the update downloads in the background and a notice asks to restart; otherwise it installs on quit.
- macOS and Linux `.deb`: builds are unsigned or not self-installable, so Hive only shows «Version X is available» with a Download button that opens the release page.
- Release workflow now uploads `latest*.yml` and `.blockmap` files next to the installers.

## [0.2.1] — 2026-12-09

Bug-fix release. **After updating, press «Подключить» (Connect) once in Settings and restart your running Claude Code sessions** so they pick up the new hooks.

### Fixed
- Terminal launch: the app now resolves the absolute path to `claude` (macOS and Windows), so sessions start even when `claude` is not on the GUI app's PATH.
- Question state: the tray/overlay icon keeps a visible purple ring (B-07).
- Session and agent tracking: fresh hook events win over stale session files; sub-agents are tracked via `SubagentStart`/`SubagentStop`; `PostToolUseFailure` hook is installed; `AskUserQuestion` is no longer auto-answered; added `diag.json` for diagnostics.
- Release workflow: macOS build is x64 only so the `.dmg` name does not collide.

## [0.2.0] — planned

Second release: new features plus the rebrand from "Claude Widget" to **Hive** (Agent Hive).

### Added
- Tray icon with four states and a menu: open panel, Do Not Disturb, hide icon (1 hour / until tomorrow / until turned on), settings, quit.
- Do Not Disturb: the panel never opens by itself and there are no notifications; the question badge stays visible.
- System notification when Claude finishes a task that ran for 30 seconds or more (can be turned off).
- "Yes, and don't ask again" on permission cards — only if Claude Code provides the suggested rules.
- Global hotkey to open the panel and keyboard shortcuts for Yes / No / Open terminal.
- First-run guide with a one-click "Connect hooks".
- Optional sound on a new question (off by default).
- Windows installer (`.exe`), unsigned, experimental.
- Release automation: tagging `v*` builds the macOS `.dmg` and Windows `.exe` and attaches them to a GitHub Release.

### Changed
- New name, icon (honeycomb, amber; violet for a question) and app identity.
- README, contributing guide and issue templates for the public repository.

## [0.1.0] — first version

### Added
- Always-on-top overlay icon that stays where you put it; panel opens beside it on hover or click (setting), pinning, open/close delays, three icon and panel sizes.
- Status tab: sessions with status and current tool, sub-agents, "Claude finished" mark, session count inside the icon.
- Session details: folder, start time, last request, latest five actions with status, sub-agents, **Open window**.
- Permission cards: Yes / No / Open terminal, with a configurable wait time; unanswered questions fall back to the terminal.
- Terminal tab: start `claude "…"` in a chosen folder in Terminal, iTerm2, Warp or Ghostty (macOS) or Windows Terminal, PowerShell, cmd (Windows).
- Settings: connect/disconnect Claude Code hooks (backup of `settings.json`, byte-exact restore), language, autostart, reset position.
- Five languages: English, Русский, Español, 简体中文, 日本語.
- Local hook server on `127.0.0.1` with a secret token.
- macOS `.dmg` build (unsigned).

### Fixed during development
- Bash tool description no longer shows leading variable assignments.
- "Last request" no longer shows service markup.
- No square shadow around the icon; the panel background is fully opaque.

[Unreleased]: ../../compare/v0.2.1...HEAD
[0.2.1]: ../../releases/tag/v0.2.1
[0.3.0]: ../../releases/tag/v0.3.0
[0.2.0]: ../../releases/tag/v0.2.0
[0.1.0]: ../../releases/tag/v0.1.0
