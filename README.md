<p align="center">
  <img src="./antigravity-mobile/logo.png" alt="Antigravity Mobile for Home Assistant" width="520" />
</p>

<h1 align="center">Antigravity Mobile for Home Assistant</h1>

<p align="center">
  A mobile-first native chat Web UI for <strong>Google Antigravity (<code>agy</code>)</strong> inside Home Assistant Ingress, powered by the <strong>Agent Client Protocol (<code>agy acp</code>)</strong>.
</p>

<p align="center">
  <a href="https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2FBarYamin%2Fantigravity-mobile-addon" target="_blank">
    <img src="https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg" alt="Open your Home Assistant instance and show the add add-on repository dialog with a specific repository URL pre-filled." />
  </a>
</p>

---

## Overview

**Antigravity Mobile** brings Google's autonomous AI coding and smart-home agent directly into the **Home Assistant sidebar** and **iOS / Android Companion App** — without squinting at a tiny mobile terminal.

Instead of wrapping a terminal emulator as the primary interface, it connects directly to `agy acp` over JSON-RPC stdio and streams everything to a fast, zero-dependency Ingress Web UI (with an optional fallback Terminal tab when you want raw shell access).

- **Prebuilt multi-arch images (`amd64` & `aarch64`)**: Published via GitHub Container Registry (GHCR) so installation and updates complete in seconds on x86-64, Raspberry Pi, and Home Assistant Green/Yellow without local Docker builds.
- **Safe defaults & transparent permissions**: Starts in interactive approval mode (`allow_turbo_mode: false`), serves strictly through Home Assistant Ingress with no exposed host ports, and backs up YAML files before edits.

---

## Screenshots

<table>
  <tr>
    <td align="center" width="33%">
      <img src="./docs/images/chat-stream.png" alt="Mobile Chat View with Steps, Grouped Operations, and File Badges" width="240" /><br />
      <sub><strong>Live Chat &amp; Steps</strong><br />Steps progress card, grouped ops, file badges &amp; YAML blocks</sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/images/drawer-sessions.png" alt="Conversations Drawer with Pin, Rename, Status Badges, and Collapsible Panels" width="240" /><br />
      <sub><strong>Conversations Drawer</strong><br />Pin, rename, delete, live status badges &amp; collapsible panels</sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/images/slash-usage.png" alt="Live Quota and Usage Modal via /usage" width="240" /><br />
      <sub><strong>Native <code>/usage</code> Quota</strong><br />Real-time Gemini &amp; Claude/GPT limits with zero LLM tokens</sub>
    </td>
  </tr>
</table>

---

## What's Supported

### Mobile-First Chat & Rich Streaming
- **Native Ingress Web UI**: `100dvh` mobile viewport layout, iOS/Android safe-area insets, zero external CDN dependencies, automatic dark/light color scheme, selectable UI themes (`Default` and optional `Minimal` with bundled local IBM Plex fonts), and automatic `?v=<hash>` static asset cache-busting.
- **Opt-in browser voice dictation (STT)**: Enable per-device under **Settings → Voice dictation** (off by default) to dictate prompts with live listening indicator, manual pause + 4-second silence auto-stop, and selectable expected language — populates the input box without auto-sending.
- **Full Markdown rendering**: Headings, tables, blockquotes, horizontal rules, copyable code blocks, and tap-to-copy **`file://` path badges** (`📄 config.yaml`).
- **Structured agent timeline**:
  - **Live Steps checklist cards**: `update_steps` calls render as an in-place **Steps** card per turn with progress count (`3/3 ✓`) and progress bar.
  - **Grouped multi-step operations**: Consecutive tool calls (including interspersed reasoning thoughts) collapse into a single expandable **`.tool-group`** box with aggregate status and live ops counter.
  - **Live background activity pills**: Shows dedicated `⏱️` timer countdowns, `🤖` subagent pills, and `⚙️` background command indicators while waiting on async tasks.
  - **Tappable `ask_question` quick replies**: Unanswered multiple-choice prompts render one-tap option buttons right in chat.
  - **Inline file diffs & collapsible reasoning**: Clean `+`/`-` diff blocks and expandable reasoning cards.
- **Mid-turn follow-up queueing**: Type and queue follow-up messages (with optional images) while the agent is still processing — shown in a compact `⏳ Queued` bar with `×` cancel and auto-dispatched as soon as the current turn finishes.
- **Photo & screenshot attachments**: Upload up to 4 images directly from your phone camera/gallery.

### Session Management & Controls
- **Full conversation drawer**: Search, resume, **📌 Pin / Unpin**, **✏️ Rename** (inline, persisted in `/data/session_meta.json`), and **Delete** (2-tap inline confirmation via `agy conversations clean --yes <id>`), plus direct **Settings** and **Terminal** links in the drawer footer.
- **Dedicated Settings screen & default-off permission presets**: Manage default model/effort, session controls, default-off Home Assistant allow-rule presets (`permissions.allow`), MCP servers, plugins, conversation compaction/cleanup, and add-on options — while keeping `allow_turbo_mode` and `enable_terminal_tab` gated in Home Assistant's App Configuration.
- **Non-blocking background sessions & live badges**: Switching away from and back to a running conversation keeps it working uninterrupted in the background without cancellation, displaying **`● Needs input`** (amber), **`● Working`** (cyan), and **`● Ready`** (green) badges in the drawer and on the **☰** button.
- **Large-conversation safe loading**: Automatically truncates oversized historical tool outputs (8 KB/field), caps initial `state_sync` frames safely under HA Ingress's ~4 MiB WebSocket limit, and provides on-demand **"Load earlier messages"** pagination while keeping the full session loaded in Antigravity's model context.
- **Live session controls**: Switch **Model**, **Thinking Level**, and **Execution Mode** (`Default`, `Accept Edits`, `Plan`, plus opt-in **`⚡ Turbo`**), and monitor context window usage.
- **Interactive approval cards**: One-tap **Allow Once / Always Allow / Deny** permission cards that survive phone sleep and WebSocket reconnects.

### Slash Menus & Keyboard Navigation
- **Full `/` command menu** combining built-in client menus, native `agy` CLI commands, all ACP skills/workflows (`/compact`, `/plan`, `/goal`, `/grill-me`, `/boost`, `/swarm`, `/ha-*`), and HA shortcuts (`/status`, `/debug`, `/reload`, `/toggle`).
- **Zero-token local menus**:
  - **`/artifact`** — Browse and preview Markdown, text, and image artifacts produced in the current conversation (tapping artifact `file://` badges in chat also opens them directly).
  - **`/usage`** — Live Quota & Usage modal with progress bars and reset countdowns for Gemini + Claude/GPT limits (`agy usage --json`).
  - **`/settings`** — Full settings view for `agy` defaults, permission presets, integrations, and add-on options.
  - **`/mcp`**, **`/plugins`**, **`/changelog`**, **`/help`** — Instant scrollable info sheets.
  - **`/model`**, **`/mode`**, **`/conversations`**, **`/new`**, **`/clear`**, **`/terminal`**, **`/restart`** — Direct UI actions.
- **Full keyboard support**: `↑`/`↓` to navigate the `/` menu, `Enter` to run/insert, `Tab` to autocomplete, and `Esc` to close popovers, modals, or the drawer.

### Built-In Home Assistant Smart-Home Harness
- **Auto-wired Home Assistant MCP Server (`enable_ha_mcp: true`)**: Automatically probes Home Assistant's built-in *Model Context Protocol Server* integration (`/api/mcp`) on startup and registers it with `agy` using Supervisor authentication (zero manual tokens; cleanly skipped if not installed).
- Pre-installed **`ha`** Supervisor CLI, optimized **`ha-api`** REST helper, **`yq`**, **`jq`**, **`yamllint`**, and **`ripgrep`**.
- Automatic live entity cache (`/tmp/ha_entity_cache.tsv`) to minimize token burn.
- Pre-loaded HA skills (automations, Lovelace dashboards, device control, diagnostics, helpers, notifications) and YAML pre-edit backup hooks (`/data/backups/`).
- Built-in **Google OAuth sign-in modal** (or `GEMINI_API_KEY`) persisted in `/data/.gemini`, plus an optional toggleable `ttyd` **Terminal** tab.

---

## Security & Permissions (At a Glance)

Because an AI agent inside Home Assistant deserves clear boundaries upfront:

- **Interactive approvals by default**: Ships in `execution_mode: default` with **`allow_turbo_mode: false`**. Every command and file edit prompts for approval until you explicitly switch modes or opt in to Turbo mode (`--dangerously-skip-permissions`) in the app's Configuration tab.
- **Ingress-only, zero exposed ports**: Both the chat UI and optional `ttyd` terminal run exclusively behind Home Assistant Ingress (`ingress: true`) using Home Assistant's own authentication — no LAN ports are opened.
- **Automatic backups & YAML guardrails**: Pre-edit YAML backups are saved to `/data/backups/` (`auto_backup_before_edit: true`) with safety validation hooks enabled by default (`enable_safety_hooks: true`). Built-in rules forbid printing `secrets.yaml` values or directly modifying `.storage/` or the SQLite recorder database.
- **Transparent Home Assistant permissions**: Requests `homeassistant_api: true`, `hassio_api: true` (`hassio_role: manager`), and `/homeassistant` (`rw`), `/share` (`rw`), `/backup` (`rw`), `/addon_config` (`rw`), and `/ssl` (`ro`) so `ha` and `ha-api` can query entities, validate configs, create backups, and hot-reload automations.
- **Nested `sbox` note**: Home Assistant OS's Docker AppArmor/seccomp profile blocks nested Linux user namespaces used by `agy`'s internal `sbox` helper, so Antigravity Mobile sets `"enableTerminalSandbox": false` on startup. Container-level isolation remains enforced by Home Assistant Supervisor.

---

## Installation

### One-Click Add Repository (Recommended)
Prebuilt container images for **`amd64`** and **`aarch64`** are published to **GitHub Container Registry (GHCR)**, so installation and updates take seconds without building locally.

Click the **Add Repository** badge at the top of this README, or manually add this repository in Home Assistant:
1. Go to **Settings → Apps (Add-ons) → App Store → ⋮ → Repositories**.
2. Add:
   ```text
   https://github.com/BarYamin/antigravity-mobile-addon
   ```
3. Install **Antigravity Mobile**, enable **Show in sidebar**, and click **Start**.

### Beta Channel (Early Access)
New features and fixes are published to the **`beta`** branch first before being promoted to stable (`main`). To test upcoming releases early, add the `#beta` repository URL in Home Assistant:

<p>
  <a href="https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2FBarYamin%2Fantigravity-mobile-addon%23beta" target="_blank">
    <img src="https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg" alt="Add the Antigravity Mobile Beta repository to Home Assistant" />
  </a>
</p>

```text
https://github.com/BarYamin/antigravity-mobile-addon#beta
```

- Installs as **Antigravity Mobile (Beta)** (`stage: experimental`) with its own separate `/data` directory, so you can run it side-by-side alongside Stable without affecting your stable setup.
- Pulls prebuilt `amd64` and `aarch64` prerelease images from GHCR (`:x.y.z-beta.N` / `:beta`).

### First-Time Sign-In
1. Open **Antigravity** from your Home Assistant sidebar.
2. Tap **Sign in with Google** (or open **☰ → Sign In**).
3. Tap **Open Google Sign-In ↗** (or **Copy Sign-In Link**), sign in with your Google account, paste the returned authorization code (or full callback URL) into Step 2, and tap **Complete Sign-In**.
4. Alternatively, configure `gemini_api_key` in the app's **Configuration** tab and restart.

---

## Configuration

| Option | Default | Description |
| --- | --- | --- |
| `agy_auto_update` | `true` | Background check for `agy` CLI updates on startup |
| `working_directory` | `/homeassistant` | Default agent workspace directory |
| `execution_mode` | `default` | `default`, `accept-edits`, `auto`, `turbo` (requires `allow_turbo_mode: true`), or `plan` |
| `allow_turbo_mode` | `false` | Opt-in toggle to enable **`⚡ Turbo`** (`--dangerously-skip-permissions`) in the UI Mode menu and config |
| `enable_safety_hooks` | `true` | Enables pre-edit YAML backup and post-edit validation hooks |
| `auto_backup_before_edit` | `true` | Saves timestamped YAML backups under `/data/backups/` |
| `enable_ha_mcp` | `true` | Auto-wires Home Assistant's built-in MCP Server (`/api/mcp`) into `agy` when enabled in HA |
| `enable_terminal_tab` | `true` | Enables the internal fallback `ttyd` terminal tab |
| `gemini_api_key` | `""` | Optional Gemini API key (leave empty for Google OAuth) |

---

## Known Limitations

- **Google account / API key required**: Requires a Google account with Google Antigravity access or a `GEMINI_API_KEY`. The `agy` CLI is bundled in the prebuilt image and optionally checked for updates on startup (`agy_auto_update`).
- **Supported architectures**: Prebuilt GHCR images are provided for `amd64` and `aarch64` (`armv7`/`armhf`/`i386` are not supported by upstream `agy`).
- **Conversation deletion only (no archiving)**: `agy acp` and `agy` CLI do not expose a native archive command; removing a conversation in the drawer permanently deletes it via `agy conversations clean --yes <id>`.
- **Large conversation windowing**: Initial load windows timelines to ≤80 items / ~900 KB (with 8 KB field truncation) to stay safely below HA Ingress's ~4 MiB WebSocket frame limit. Use **"Load earlier messages"** at the top of the chat to page backward; Antigravity's model context still holds the full conversation.

---

## Development & Tests

```bash
python3 -m unittest discover -s tests -v
```

---

## License & Disclaimer

Released under the [MIT License](./LICENSE).

> *Antigravity Mobile for Home Assistant is an unofficial, independent community project and is not affiliated with, endorsed by, or sponsored by Google or Home Assistant / Nabu Casa.*
