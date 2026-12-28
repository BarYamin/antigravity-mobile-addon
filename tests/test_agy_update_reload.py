"""Tests for background agy update idle-reload and Settings version-mismatch UI."""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock

ROOT = Path(__file__).resolve().parents[1]
APP_DIR = ROOT / "antigravity-mobile" / "app"
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

import server
from settings_manager import SettingsManager

SETTINGS_JS = APP_DIR / "static" / "js" / "settings.js"
SETUP_SH = ROOT / "antigravity-mobile" / "rootfs" / "etc" / "cont-init.d" / "00-setup-antigravity.sh"


class _FakeACP:
    def __init__(
        self,
        *,
        version: str = "1.6.1",
        connected: bool = True,
        running: bool = False,
        active_sid: str | None = "sess-1",
    ) -> None:
        self.connected = connected
        self.agent_info = {"name": "Antigravity ACP Server", "version": version}
        self.has_any_running = running
        self.active_session_id = active_sid
        self.session_title = "Living Room Lights"
        self.restart = AsyncMock()
        self.load_session = AsyncMock()
        self.new_session = AsyncMock()


class AgyUpdateReloadTests(unittest.IsolatedAsyncioTestCase):
    async def test_marker_absent_is_noop(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            marker = Path(td) / "agy_updated_version"
            client = _FakeACP()
            res = await server.check_and_apply_agy_update_marker(client, marker)
            self.assertEqual(res, "absent")
            client.restart.assert_not_awaited()

    async def test_marker_matching_running_version_skips_restart(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            marker = Path(td) / "agy_updated_version"
            marker.write_text("1.6.4\n", encoding="utf-8")
            client = _FakeACP(version="1.6.4")
            res = await server.check_and_apply_agy_update_marker(client, marker)
            self.assertEqual(res, "already_running")
            self.assertFalse(marker.exists())
            client.restart.assert_not_awaited()

    async def test_marker_defers_when_turn_is_running(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            marker = Path(td) / "agy_updated_version"
            marker.write_text("1.6.4\n", encoding="utf-8")
            client = _FakeACP(version="1.6.1", running=True)
            res = await server.check_and_apply_agy_update_marker(client, marker)
            self.assertEqual(res, "busy")
            self.assertFalse(marker.exists())
            client.restart.assert_not_awaited()

    async def test_marker_restarts_idle_acp_and_restores_session(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            marker = Path(td) / "agy_updated_version"
            marker.write_text("agy 1.6.4\n", encoding="utf-8")
            client = _FakeACP(version="1.6.1", running=False, active_sid="sess-42")
            res = await server.check_and_apply_agy_update_marker(client, marker, per_user_active=False)
            self.assertEqual(res, "restarted")
            self.assertFalse(marker.exists())
            client.restart.assert_awaited_once()
            client.load_session.assert_awaited_once_with("sess-42", title="Living Room Lights")
            client.new_session.assert_not_awaited()

    async def test_cli_update_reports_restart_when_version_changes(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            versions = iter(["1.6.1\n", "1.6.4\n"])

            async def runner(cmd: list[str], _timeout: float) -> tuple[int, str, str]:
                if cmd[-1] == "--version":
                    return (0, next(versions), "")
                if cmd[-1] == "update":
                    return (0, "Downloaded 1.6.4\n", "")
                return (0, "", "")

            mgr = SettingsManager(
                home=td,
                options_path=Path(td) / "options.json",
                supervisor_token="",
                runner=runner,
            )
            msg = await mgr.run_action("cli_update")
            self.assertEqual(msg, "Updated agy to 1.6.4. Restart agy to apply.")

    def test_startup_script_writes_update_marker_atomically(self) -> None:
        src = SETUP_SH.read_text(encoding="utf-8")
        self.assertIn("/tmp/agy_updated_version.tmp", src)
        self.assertIn("mv -f /tmp/agy_updated_version.tmp /tmp/agy_updated_version", src)


NODE_UI_SCRIPT = r"""
const fs = require('fs');

class FakeNode {}
class FakeElement extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = String(tag || '').toUpperCase();
    this.children = [];
    this.attributes = {};
    this.listeners = {};
    this.className = '';
    this.textContent = '';
    this.innerHTML = '';
    this.value = '';
    this.disabled = false;
    this.classList = { add() {}, remove() {}, toggle() {} };
  }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  getAttribute(k) { return this.attributes[k]; }
  addEventListener(evt, fn) {
    if (!this.listeners[evt]) this.listeners[evt] = [];
    this.listeners[evt].push(fn);
  }
  trigger(evt, extra = {}) {
    for (const fn of (this.listeners[evt] || [])) {
      fn({ target: this, preventDefault() {}, ...extra });
    }
  }
  append(...nodes) {
    for (const n of nodes) {
      if (n !== null && n !== undefined && n !== false) this.children.push(n);
    }
  }
  replaceChildren(...nodes) {
    this.children = [];
    this.append(...nodes);
  }
  appendChild(n) { this.children.push(n); return n; }
  querySelectorAll() { return []; }
}

function findAll(root, pred, out = []) {
  if (!root || typeof root !== 'object') return out;
  if (pred(root)) out.push(root);
  for (const c of (root.children || [])) findAll(c, pred, out);
  return out;
}

global.Node = FakeNode;
global.window = {};
global.navigator = { language: 'en-US' };
global.document = {
  createElement: (tag) => new FakeElement(tag),
  createDocumentFragment: () => new FakeElement('#fragment'),
  createTextNode: (text) => ({ textContent: String(text) }),
};

eval(fs.readFileSync(__SETTINGS_JS__, 'utf8'));

const sent = [];
const settingsBody = new FakeElement('div');
const settingsTitle = new FakeElement('h1');
const state = {
  isAdmin: true,
  acpConnected: true,
  agentVersion: '1.6.1',
  authRequired: false,
  workingDir: '/homeassistant',
  settings: {
    page: 'account',
    busy: {},
    data: {
      version: '1.6.4',
      addon: { available: true, notify_services: [] },
      notify_services: [],
      agy: {},
      remote: {},
      conversations: {},
      errors: {},
    },
  },
};

const els = new Proxy({ settingsBody, settingsTitle }, {
  get(t, p) {
    if (!t[p]) t[p] = new FakeElement('div');
    return t[p];
  },
});

const ctrl = window.AgSettings.createSettingsController({
  els,
  state,
  sendWS: (msg) => { sent.push(msg); return true; },
  showToast() {},
  closeDrawer() {},
  openTerminalView() {},
  renderHelpModal() {},
  runLocalSlashCommand() {},
  startGoogleLogin() {},
  formatResetTime: () => '',
  contextPercent: () => null,
  getSessionControls: () => ({ modeOptions: [], effectiveMode: 'default', isTurboActive: false }),
  setSessionModel() {},
  setSessionEffort() {},
  setSessionMode() {},
  themes: {
    UI_THEMES: [{ id: 'default', name: 'Default' }],
    getThemePreference: () => 'auto',
    getUiThemeId: () => 'default',
    setThemePreference() {},
    activeUiTheme: () => ({ id: 'default', name: 'Default' }),
  },
  onSelectUiTheme() {},
  voice: { setEnabled() {}, setLang() {}, setMode() {} },
  voiceApi: {
    VOICE_LANG_OPTIONS: [],
    isVoiceInputSupported: () => false,
    getVoiceInputEnabled: () => false,
    getVoiceLangPreference: () => '',
    getEffectiveVoiceLang: () => 'en-US',
  },
});

ctrl.renderSettings();
const allText = findAll(settingsBody, (n) => Boolean(n.textContent)).map((n) => n.textContent);
const restartBtn = findAll(settingsBody, (n) => n.tagName === 'BUTTON' && n.textContent === 'Restart agy')[0];
if (!restartBtn) throw new Error('Expected Restart agy button');
restartBtn.trigger('click');

console.log(JSON.stringify({
  mismatchDiff: window.AgSettings.getCliVersionMismatch('1.6.4', '1.6.1'),
  mismatchSame: window.AgSettings.getCliVersionMismatch('agy 1.6.4', '1.6.4'),
  hasBannerText: allText.some((t) => t.includes('1.6.4 is installed on disk (running 1.6.1)')),
  hasVersionRowText: allText.some((t) => t.includes('Installed 1.6.4') && t.includes('Running 1.6.1')),
  sent,
}));
"""


class AgyUpdateSettingsUiTests(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node is not installed in this environment")
    def test_settings_shows_restart_banner_on_version_mismatch(self) -> None:
        script = NODE_UI_SCRIPT.replace("__SETTINGS_JS__", json.dumps(str(SETTINGS_JS)))
        proc = subprocess.run(["node", "-e", script], capture_output=True, text=True)
        self.assertEqual(proc.returncode, 0, f"Node test failed:\n{proc.stderr}")
        res = json.loads(proc.stdout.strip())
        self.assertEqual(res["mismatchDiff"], {"installed": "1.6.4", "running": "1.6.1"})
        self.assertIsNone(res["mismatchSame"])
        self.assertTrue(res["hasBannerText"])
        self.assertTrue(res["hasVersionRowText"])
        self.assertEqual(res["sent"], [{"type": "restart_acp"}])


if __name__ == "__main__":
    unittest.main()
