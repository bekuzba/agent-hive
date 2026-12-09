# Roadmap

Plans can change. Priorities follow what makes the daily use of several Claude Code sessions smoother. Want something? Open a [feature request](../../issues/new?template=feature_request.yml) or vote with a 👍 on an existing one.

## Done — 0.1.0
Overlay icon and panel, live status, sub-agents, permission cards, session details, terminal launcher, hooks installer with backup, five languages, macOS build.

## Next — 0.2.0 (in progress)
- [ ] Tray icon, **Do Not Disturb**, hide the icon for a while
- [ ] Notification when Claude finishes a long task
- [ ] **"Yes, and don't ask again"** — depends on what Claude Code sends in the permission hook; we check first and ship only if it is supported
- [ ] Global hotkey and keyboard shortcuts for answering
- [ ] First-run guide
- [ ] Optional sound on a new question
- [ ] Windows `.exe`, tested on a real machine
- [ ] Rename to Hive, new icon, public repository, automated releases

## Then — 0.3.0: Linux (approved, after the public release)
- [ ] `platform/linux`: terminals (gnome-terminal, konsole, kitty, alacritty, xterm — only installed ones are offered)
- [ ] Focusing a session's window: `wmctrl`/`xdotool` on X11; on Wayland a fallback (open a terminal), because Wayland does not let apps raise other windows
- [ ] Clear hints where Linux differs: transparency needs a compositing window manager, the GNOME tray needs the AppIndicator extension, global hotkeys are limited on Wayland
- [ ] `AppImage` and `.deb` builds (optionally `.rpm`) in the release workflow
- [ ] Tested on Ubuntu (X11 and Wayland) and KDE Plasma

## Later — ideas, not committed
- Highlight actions that run suspiciously long (amber time after 5 minutes)
- Show recently finished sub-agents greyed out for a couple of minutes
- "Continue session" button (`claude --continue`) on the Terminal tab
- Code-signed and notarized builds (needs paid developer accounts)
- Native blur behind the panel (macOS vibrancy / Windows Mica) — currently the panel is opaque on purpose, because blur on transparent frameless windows is unreliable

## Not planned
- Reading or storing conversation content
- Any cloud service, account or telemetry
