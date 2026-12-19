"""UI regression tests for saving notify_service in Settings -> Account & system."""

from __future__ import annotations

import json
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SETTINGS_JS = ROOT / "antigravity-mobile" / "app" / "static" / "js" / "settings.js"

NODE_SCRIPT = r"""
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
    this.classList = {
      add() {},
      remove() {},
      toggle() {},
    };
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
  querySelectorAll(sel) { return []; }
}

function findAll(root, pred, out = []) {
  if (!root || typeof root !== 'object') return out;
  if (pred(root)) out.push(root);
  for (const c of (root.children || [])) findAll(c, pred, out);
  return out;
}

global.Node = FakeNode;
global.window = {};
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
  authRequired: false,
  workingDir: '/homeassistant',
  settings: {
    page: 'account',
    busy: {},
    data: {
      addon: {
        available: true,
        notify_service: 'notify.mobile_app_pixel',
      },
      agy: {},
      remote: {},
      conversations: {},
      errors: {},
    },
  },
};

const els = new Proxy(
  { settingsBody, settingsTitle },
  {
    get(target, prop) {
      if (!target[prop]) target[prop] = new FakeElement('div');
      return target[prop];
    },
  }
);

const ctrl = window.AgSettings.createSettingsController({
  els,
  state,
  sendWS: (msg) => sent.push(msg),
  closeDrawer: () => {},
  openTerminalView: () => {},
  renderHelpModal: () => {},
  runLocalSlashCommand: () => {},
  startGoogleLogin: () => {},
  formatResetTime: () => '',
  contextPercent: () => 0,
  getSessionControls: () => ({}),
  setSessionModel: () => {},
  setSessionEffort: () => {},
  setSessionMode: () => {},
  themes: {
    UI_THEMES: [],
    activeUiTheme: () => ({ id: 'default', name: 'Default' }),
    getThemePreference: () => 'auto',
    getUiThemeId: () => 'default',
    setThemePreference: () => {},
  },
  onSelectUiTheme: () => {},
  voice: { setEnabled() {}, setLang() {} },
  voiceApi: {
    VOICE_LANG_OPTIONS: [],
    isVoiceInputSupported: () => false,
    getVoiceInputEnabled: () => false,
    getVoiceLangPreference: () => 'auto',
    getEffectiveVoiceLang: () => 'en-US',
  },
});

function findNotifyRow() {
  const input = findAll(settingsBody, (el) => el.attributes && el.attributes.id === 'set-notify-service')[0];
  const row = findAll(settingsBody, (el) => el.className === 'set-inline' && findAll(el, (x) => x === input).length > 0)[0];
  const saveBtn = findAll(row, (el) => el.tagName === 'BUTTON' && el.textContent === 'Save')[0];
  return { input, saveBtn };
}

ctrl.renderSettings();

// 1. Clicking Save without touching the input preserves the existing notify_service
let { input, saveBtn } = findNotifyRow();
saveBtn.trigger('click');

// 2. Editing to a new value and saving sends the new value
ctrl.renderSettings();
({ input, saveBtn } = findNotifyRow());
input.value = 'notify.mobile_app_iphone';
input.trigger('input');
saveBtn.trigger('click');

// 3. Clearing the input to empty and saving sends "" to disable notifications
ctrl.renderSettings();
({ input, saveBtn } = findNotifyRow());
input.value = '';
input.trigger('input');
saveBtn.trigger('click');

console.log(JSON.stringify(sent.map((m) => m.patch)));
"""


class SettingsNotifyUiTests(unittest.TestCase):
    def test_save_notify_preserves_untouched_value_and_allows_clearing(self) -> None:
        script = NODE_SCRIPT.replace("__SETTINGS_JS__", json.dumps(str(SETTINGS_JS)))
        patches = json.loads(subprocess.check_output(["node", "-e", script], text=True, timeout=20))
        self.assertEqual(
            patches,
            [
                {"notify_service": "notify.mobile_app_pixel"},
                {"notify_service": "notify.mobile_app_iphone"},
                {"notify_service": ""},
            ],
        )


if __name__ == "__main__":
    unittest.main()
