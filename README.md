# Antigravity Mobile for Home Assistant

A standalone Home Assistant add-on that provides a **mobile-first native chat Web UI** inside Home Assistant Ingress (Companion App & browser) powered directly by Google Antigravity's **Agent Client Protocol (`agy acp`)**, with a hidden/toggleable **Terminal tab** for Google OAuth sign-in and raw shell access.

## Features
- **Mobile-first Ingress UI** (`100dvh` layout, iOS/Android safe-area insets, zero external CDN dependencies, auto dark/light theme matching HA)
- **Native ACP streaming**: rendered Markdown with copyable code blocks, collapsible Reasoning pills, compact Tool Call cards & inline file diffs
- **Interactive Permission Cards**: one-tap **Allow Once / Always Allow / Deny** approvals that survive phone sleep/reconnects
- **Conversation Switcher & Controls**: resume any saved conversation (`session/list` + `session/load`), switch Model, Thinking Level, and Execution Mode (`Default`, `Accept Edits`, `Auto`, `Plan`), and monitor context window usage
- **Photo Attachments & Slash Commands**: attach screenshots/photos from your phone and browse live `/` commands + HA quick-action chips
- **Toggleable Terminal Tab**: internal `ttyd` proxied under `./terminal/` for first-time `agy` Google OAuth login or raw shell debugging
- **Home Assistant Harness included**: `ha` CLI, `ha-api`, YAML safety backups, and HA skills/rules

## Installation

### Option A — Local Add-on (Fastest, no GitHub needed)
From your **Advanced SSH & Web Terminal** add-on (which has access to `/addons`):
```bash
cp -r /share/antigravity-mobile-addon/antigravity-mobile /addons/antigravity-mobile
```
Then in Home Assistant:
1. Go to **Settings → Add-ons → Add-on Store**
2. Tap **⋮ (top right) → Check for updates** (or reload)
3. Find **Antigravity Mobile** under **Local add-ons**, install, and start it
4. Enable **Show in sidebar** and open it from the HA Companion App!

### Option B — Custom GitHub Add-on Repository
Push `/share/antigravity-mobile-addon` to a new GitHub repository, then add that repo URL under **Settings → Add-ons → Add-on Store → ⋮ → Repositories**.

## First-Time Sign-In
1. Open **Antigravity** in Home Assistant
2. Tap **Sign in with Google** on the top banner (or open the menu ☰ → **Sign In**)
3. Tap **Open Google Sign-In ↗** (or **Copy Sign-In Link** to open it in Safari/Chrome)
4. After authorizing, copy the authorization code (or full callback URL), paste it into Step 2, and tap **Complete Sign-In** — your credentials persist in `/data/.gemini` and the chat reconnects automatically!

## Development & Tests
```bash
python3 -m unittest discover -s tests -v
```
