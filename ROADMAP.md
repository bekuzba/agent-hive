# Roadmap

Plans can change. Priorities follow what makes the daily use of several Claude Code sessions smoother. Want something? Open a [feature request](../../issues/new?template=feature_request.yml) or vote with a 👍 on an existing one.

## Done — 0.1.0
Overlay icon and panel, live status, sub-agents, permission cards, session details, terminal launcher, hooks installer with backup, five languages, macOS build.

## Done — 0.2.0 / 0.2.1
0.2.1 is a bug-fix release (terminal launch, question ring, session/agent tracking).

- [x] Tray icon, **Do Not Disturb**, hide the icon for a while
- [x] Notification when Claude finishes a long task (on unsigned macOS builds system notifications may be blocked — a sound and the tray menu work as a fallback)
- [x] **"Yes, and don't ask again"** — supported by the permission hook; final check on a live Claude Code session pending
- [x] Global hotkey and keyboard shortcuts for answering
- [x] First-run guide
- [x] Optional sound on a new question
- [ ] Windows `.exe`, tested on a real machine — the build is ready, testing on a real PC pending
- [x] Rename to Hive, new icon, automated releases
- [ ] Public repository

## 0.3.0: Linux — released
- [x] `platform/linux`: terminals (gnome-terminal, konsole, kitty, alacritty, xterm — only installed ones are offered)
- [x] Focusing a session's window: `wmctrl`/`xdotool` on X11; on Wayland a fallback (open a terminal), because Wayland does not let apps raise other windows
- [x] Clear hints where Linux differs: transparency needs a compositing window manager, the GNOME tray needs the AppIndicator extension, global hotkeys are limited on Wayland
- [x] `AppImage` and `.deb` builds (optionally `.rpm`) in the release workflow
- [ ] Tested on Ubuntu (X11 and Wayland) and KDE Plasma — pending on real machines
- [x] Auto-update from GitHub Releases (Windows/AppImage download in background; macOS/.deb show a Download button)

## 0.4.0: Team tab — released
- [x] Agents, skills and work modes written as real Claude Code files
- [x] Resizable panel
- [x] Final reply shown in the session card
- [x] Windows freeze hardening
- [ ] Other agent CLIs (Codex, Gemini CLI) as providers

## 0.5.0: Mascot and first run — released
- [x] Bee mascot logo with state faces
- [x] Onboarding wizard and plain-language UI
- [x] Rendering performance fixes

## 0.5.1: Plan usage and Codex groundwork — released
- [x] Thought-bubble status on the mascot
- [x] Helpers shown inside their sessions, plan usage bars
- [x] Manual "Check now" for updates
- [ ] Codex support beyond the first adapter (tested on a real Codex CLI)

## Later — ideas, not committed
- Highlight actions that run suspiciously long (amber time after 5 minutes)
- Show recently finished sub-agents greyed out for a couple of minutes
- "Continue session" button (`claude --continue`) on the Terminal tab
- Code-signed and notarized builds (needs paid developer accounts)
- Native blur behind the panel (macOS vibrancy / Windows Mica) — currently the panel is opaque on purpose, because blur on transparent frameless windows is unreliable

## Not planned
- Reading or storing conversation content
- Any cloud service, account or telemetry
