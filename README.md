<div align="center">

# Hive

**Agent Hive — a desktop companion for Claude Code (unofficial)**

A small always-on-top icon that shows what your Claude Code sessions are doing, lets you answer permission questions without switching windows, and tells you when Claude is done.

English · [Русский](README.ru.md)

[Download](../../releases) · [Report a bug](../../issues/new?template=bug_report.yml) · [Roadmap](ROADMAP.md) · [Support the project](#support-the-project)

</div>

> **Not affiliated with Anthropic.** Hive is an independent, community project. "Claude" and "Claude Code" are trademarks of Anthropic, PBC.

<p align="center">
  <img src="docs/screenshots/icon-idle.png" alt="Idle" width="68"> <img src="docs/screenshots/icon-working.png" alt="Working" width="68"> <img src="docs/screenshots/icon-question.png" alt="Question" width="68"> <img src="docs/screenshots/icon-done.png" alt="Done" width="68"><br><br>
  <img src="docs/screenshots/panel-status.png" alt="Status tab: a permission question, sessions and agents" width="360">
  <img src="docs/screenshots/session-details.png" alt="Session details: last prompt, current action, recent actions" width="360">
  <img src="docs/screenshots/agents.png" alt="Agents list" width="360">
  <br><br>
  <img src="docs/screenshots/onboarding-connect.png" alt="First-run wizard: connect Hive to Claude Code" width="360">
  <img src="docs/screenshots/onboarding-done.png" alt="First-run wizard: all set" width="360">
  <img src="docs/screenshots/team-tab.png" alt="Team tab: ready team, work mode" width="360">
  <img src="docs/screenshots/team-agents.png" alt="Team tab: agents and skills" width="360">
</p>

**Platforms:** macOS (x64 dmg), Windows (exe) and Linux (AppImage, .deb — see [Install](#linux-from-030)).

## What it is

If you run Claude Code in several terminals, you keep alt-tabbing to check "is it still working? is it waiting for me?". Hive sits in the corner of your screen and answers that at a glance:

- **Icon** with a status ring — idle, working, waiting for your answer, or done — and the number of active sessions inside it.
- **Panel** (hover or click the icon) with every session, what tool it is using right now, its sub-agents, and a short history of the latest actions.
- **Permission questions** appear as cards: **Yes**, **No**, or **Open terminal** — answer without leaving what you are doing.
- **Team tab** to build a team of Claude Code agents and skills (19 ready-made templates) and choose a work mode — Hive writes real `.claude/agents`, `.claude/skills` and a block in `CLAUDE.md`.
- **Terminal tab** to start `claude "…"` in a chosen folder with your terminal of choice.

Hive talks to Claude Code through its official [hooks](https://docs.claude.com/en/docs/claude-code/hooks). It does not read your conversations, does not need an API key and works with the Claude Code you already have.

## Features

| | |
|---|---|
| Live status | Every running session, current tool, sub-agents, "Claude finished" mark that stays until you look |
| Answer from the panel | Yes / No / Open terminal for permission requests, questions and plan approvals |
| Session details | Click a session: folder, start time, last request, the latest 5 actions with status, sub-agents, **Open window** |
| Layout | Icon stays where you put it; the panel opens beside it. Three icon sizes, three panel sizes, pin the panel, set open/close delays |
| Open mode | Open on hover or on click |
| Languages | English, Русский, Español, 简体中文, 日本語 (follows the system language by default) |
| Safe to leave on | If Hive is closed, Claude Code behaves exactly as without it |

Coming in 0.2: tray icon and Do Not Disturb, system notification when Claude finishes, "Yes, and don't ask again" (if Claude Code allows it), global hotkeys, first-run guide. See the [roadmap](ROADMAP.md).


## Install

Download the latest build from the [Releases](../../releases) page. Builds are **not code-signed** yet, so your system will warn you the first time. This is expected.

### macOS

1. Download `Hive-<version>.dmg` (an Intel x64 build; it also runs on Apple Silicon via Rosetta).
2. Open the `.dmg` and drag **Hive** to **Applications**.
3. First launch: in Finder, **right-click Hive → Open → Open**.
   If macOS still refuses, open **System Settings → Privacy & Security**, scroll down and click **Open Anyway** next to the Hive message.
4. Terminal alternative: `xattr -dr com.apple.quarantine /Applications/Hive.app`

Hive has no Dock icon; look for the round icon on your screen.

### Windows

> Windows support is **experimental**: the build is made but has had limited testing. Please report what you find.

1. Download `Hive-Setup-<version>.exe` and run it.
2. If Windows shows **"Windows protected your PC"** (SmartScreen), click **More info → Run anyway**.
3. The installer finishes quickly (per-user, no admin rights needed) and starts Hive.

Hooks on Windows are run by Claude Code through Git Bash, which is installed together with Claude Code.

### Linux (from 0.3.0)

Download `Hive-<version>-x64.AppImage` (`chmod +x`, then run) or `Hive-<version>-amd64.deb` (`sudo dpkg -i`) from Releases. Builds are not signed.

- **Terminals:** GNOME Terminal, Konsole, kitty, Alacritty, xterm — only installed ones are offered.
- **"Open window" on X11** needs `wmctrl` or `xdotool` (`sudo apt install wmctrl`). On **Wayland** apps cannot raise other windows, so Hive shows a hint instead.
- **Transparency** needs a compositing window manager. If the icon has a black square behind it, turn compositing on.
- **Tray on GNOME** needs the AppIndicator extension; Hive works without the tray.
- **Global hotkey** may not register on Wayland; shortcuts inside the panel still work.
- **AppImage on Ubuntu 24.04+:** if it fails to start because of the AppArmor user-namespace restriction, use the `.deb` or run it with `--no-sandbox`.
- Start at login writes `~/.config/autostart/hive.desktop`.

### From source

```bash
git clone https://github.com/bekuzba/agent-hive.git
cd agent-hive/app
npm install
npm start        # run
npm test         # unit tests
npm run dist:mac # or dist:win — build an installer into app/dist
```

Requires Node.js 24 LTS.

## Connect Claude Code (hooks)

Hive needs hooks to see your sessions. It never edits your settings silently:

1. Click the icon, open **Settings** (gear), then **Connect** next to "Claude Code hooks" (or use the banner on the Status tab).
2. Start (or restart) your Claude Code sessions — hooks are read at session start.

**What Hive changes.** It adds one entry for each of nine events (`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `Notification`, `Stop`, `SubagentStop`, `SessionEnd`, `PermissionRequest`) to `~/.claude/settings.json`. Entries are tagged so they can be found again; yours are not touched, file formatting is preserved and the write is atomic. Before the first change a backup is saved to `~/.claude/widget/settings.backup-<date>.json`.

**To disconnect**, press **Disconnect** in Settings. Hive removes only its own entries, and the file returns byte-for-byte to the original (if the file did not exist before, it is deleted).

## Security and privacy

- Hive listens **only on `127.0.0.1`** (your computer, not the network), on a random port chosen at first start.
- Every request needs a **secret token**. The address and token live in `~/.claude/widget/` (file mode `0600`), not in `settings.json`.
- Hive **does not send data anywhere**: no telemetry, no accounts, no network access except the local hook server.
- Hook commands are a single `curl` call. If Hive is not running, `curl` fails instantly and Claude Code carries on as usual; permission questions then simply appear in the terminal as always.
- You can see exactly what is installed: open `~/.claude/settings.json` and search for `claude-widget`.

- **The widget window is sandboxed**: no Node.js in the UI, a strict Content-Security-Policy, all text from Claude Code (session names, prompts, commands) is HTML-escaped, navigation and pop-up windows are blocked, external links open only over `https`.
- **Launching a terminal is injection-safe**: your prompt and folder path are passed with proper shell / PowerShell / cmd quoting, and processes are started directly, without an intermediate shell.

### What Hive can do on your behalf

- **Hive can approve actions for Claude.** That is its main job: “Yes” and “Yes, don’t ask again” in the widget have exactly the same effect as answering in the terminal. “Don’t ask again” adds a permission rule to your Claude Code settings; you can remove it there at any time.
- **Debug mode.** Starting Hive manually with `CLAUDE_WIDGET_DEBUG=1` enables a developer endpoint that can control the widget window and run code inside it (still only on `127.0.0.1` and only with the token). Regular installs never enable it — don’t set this variable unless you are developing Hive.

### Verify your download

Installers are **not code-signed** (no paid Apple/Microsoft certificate yet), so macOS Gatekeeper and Windows SmartScreen will warn you. Every release includes `SHA256SUMS.txt` — compare it with your file:

```bash
# macOS / Linux
shasum -a 256 Hive-0.5.4.dmg
```

```powershell
# Windows (PowerShell)
Get-FileHash .\Hive-Setup-0.5.4.exe -Algorithm SHA256
```

The hash must match the line for that file in `SHA256SUMS.txt`. Download installers only from this repository’s **Releases** page. Releases are built by GitHub Actions from the tagged source ([workflow](.github/workflows/release.yml)).

Found a security problem? Please follow [SECURITY](CONTRIBUTING.md#reporting-security-issues).

## FAQ

**Does it work with Claude Desktop or the IDE extensions?**
Hive follows sessions that use Claude Code hooks. Sessions without hooks appear with a basic busy/idle state and a hint to connect hooks.

**I answered "Yes" but the terminal still asks.**
You have to answer once — if Hive is closed, slow, or the wait time in Settings expires, the question goes back to the terminal. Nothing is lost.

**Will it break my Claude Code?**
No. See "Security". Disconnect restores your settings file exactly.

**The icon disappeared / is off-screen.**
Settings → Widget → **Reset position**.

**Why is the app not signed?**
Code signing needs paid developer accounts (Apple Developer ID, Windows certificate). Releases are unsigned for now; see the install steps above.

**Is it free?**
Yes. If it is useful to you, you can [support the project](#support-the-project).

## Support the project

Hive is developed in spare time. If it saves you clicks, you can chip in:

- **GitHub Sponsors:** [github.com/sponsors/bekuzba](https://github.com/sponsors/bekuzba)
- **USDT (TRC20, Tron network only):**

  ```
  TLc7S1qkrs8E547BxYrbhHQUuY1fsKEwLo
  ```

  > ⚠️ Send **only USDT on the Tron (TRC20) network** to this address. Tokens sent over other networks (ERC20, BEP20, …) or NFTs will be lost.

Stars, bug reports and translations help just as much.

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Release history: [CHANGELOG.md](CHANGELOG.md).

## License

<!-- TODO: choose a license before publishing (e.g. MIT) and add a LICENSE file. package.json currently says UNLICENSED. -->
License: to be decided.

---

*Hive is an unofficial project. Not affiliated with, endorsed by or sponsored by Anthropic. Claude is a trademark of Anthropic, PBC.*
