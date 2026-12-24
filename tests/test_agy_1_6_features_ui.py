"""UI regression tests for agy 1.6.x enhancements:
1. Agent-View drawer grouping (Needs you -> Working -> Pinned -> Ready -> Recent)
2. Native Voice Notes (MediaRecorder -> ACP audio block + fallback + cancel)
3. Auto-review mode description + CSP media-src for audio playback preview
5. Settings storage breakdown, keep-recent safeguard, and dry-run preview
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP_JS = ROOT / "antigravity-mobile" / "app" / "static" / "app.js"
VOICE_JS = ROOT / "antigravity-mobile" / "app" / "static" / "js" / "voice.js"
SETTINGS_JS = ROOT / "antigravity-mobile" / "app" / "static" / "js" / "settings.js"
SERVER_PY = ROOT / "antigravity-mobile" / "app" / "server.py"


NODE_VOICE_AND_DRAWER_SCRIPT = r"""
const fs = require('fs');

// 1. Test groupSessionsForDrawer extracted cleanly from app.js
const appSrc = fs.readFileSync(__APP_JS__, 'utf8');
const fnMatch = appSrc.match(/function groupSessionsForDrawer\([\s\S]*?\n  \}/);
if (!fnMatch) throw new Error('groupSessionsForDrawer not found in app.js');
const groupSessionsForDrawer = eval('(' + fnMatch[0] + ')');

const sessions = [
  { sessionId: 's-recent', title: 'Old chat', pinned: false },
  { sessionId: 's-pinned', title: 'Pinned chat', pinned: true },
  { sessionId: 's-ready', title: 'Unread reply', pinned: false },
  { sessionId: 's-working', title: 'Running turn', pinned: false },
  { sessionId: 's-waiting', title: 'Needs approval', pinned: true },
];

const grouped = groupSessionsForDrawer(sessions, {
  waitingIds: ['s-waiting'],
  runningIds: ['s-working', 's-waiting'],
  unreadIds: ['s-ready'],
  query: '',
});

const onlyRecent = groupSessionsForDrawer(
  [{ sessionId: 'a', title: 'A' }, { sessionId: 'b', title: 'B' }],
  {}
);

const searched = groupSessionsForDrawer(sessions, {
  waitingIds: ['s-waiting'],
  query: 'pinned',
});

// 2. Test voice.js Voice Note recording (no SpeechRecognition, only MediaRecorder)
const storage = {};
global.localStorage = {
  getItem: (k) => (Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null),
  setItem: (k, v) => { storage[k] = String(v); },
  removeItem: (k) => { delete storage[k]; },
};

let tracksStopped = 0;
const fakeStream = {
  getTracks: () => [{ stop: () => { tracksStopped += 1; } }],
};
let lastRecorder = null;
class FakeMediaRecorder {
  constructor(stream, opts) {
    this.stream = stream;
    this.mimeType = (opts && opts.mimeType) || 'audio/webm;codecs=opus';
    this.state = 'inactive';
    lastRecorder = this;
  }
  static isTypeSupported(m) { return m === 'audio/webm;codecs=opus'; }
  start() {
    this.state = 'recording';
    if (this.ondataavailable) {
      this.ondataavailable({ data: { size: 12, type: this.mimeType } });
    }
  }
  stop() {
    this.state = 'inactive';
    if (this.onstop) this.onstop();
  }
}
class FakeBlob {
  constructor(chunks, opts) {
    this.chunks = chunks;
    this.type = (opts && opts.type) || '';
    this.size = chunks.reduce((acc, c) => acc + (c.size || 0), 0);
  }
}
class FakeFileReader {
  readAsDataURL(blob) {
    this.result = `data:${blob.type};base64,ZmFrZWF1ZGlv`;
    if (this.onload) this.onload();
  }
}

global.window = { isSecureContext: true };
global.navigator = {
  language: 'en-US',
  mediaDevices: {
    getUserMedia: async () => fakeStream,
  },
};
global.MediaRecorder = FakeMediaRecorder;
global.Blob = FakeBlob;
global.FileReader = FakeFileReader;
global.URL = { createObjectURL: () => 'blob:fake-voice-note' };
global.document = {
  hidden: false,
  addEventListener() {},
  createElement: () => ({
    className: '',
    textContent: '',
    attributes: {},
    classList: { toggle() {}, add() {}, remove() {} },
    setAttribute(k, v) { this.attributes[k] = v; },
    addEventListener() {},
    append() {},
    closest: () => null,
  }),
  createDocumentFragment: () => ({ appendChild() {} }),
};

eval(fs.readFileSync(__VOICE_JS__, 'utf8'));
const AgVoice = global.window.AgVoice;

const attached = [];
const toasts = [];
const makeEl = () => ({
  className: '',
  textContent: '',
  innerHTML: '',
  value: '',
  classes: new Set(),
  attributes: {},
  classList: {
    add(c) { this._set.add(c); },
    remove(c) { this._set.delete(c); },
    toggle(c, on) { if (on) this._set.add(c); else this._set.delete(c); },
  },
  setAttribute(k, v) { this.attributes[k] = v; },
  addEventListener() {},
  closest: () => null,
});
function mk() {
  const e = makeEl();
  e.classList._set = e.classes;
  return e;
}

const els = {
  btnMic: mk(),
  micLangBadge: mk(),
  voiceStatusBar: mk(),
  voiceStatusLabel: mk(),
  voiceStatusLang: mk(),
  btnVoiceCancel: mk(),
  btnVoicePause: mk(),
  voiceLangPopover: mk(),
  promptInput: mk(),
};

const ctrl = AgVoice.createVoiceController({
  els,
  onAttachAudio: (att) => attached.push(att),
  showToast: (t) => toasts.push(t),
  autoResizeInput() {},
  updateSendEnabled() {},
});

(async () => {
  const modeWithoutSpeech = AgVoice.getEffectiveVoiceMode();
  ctrl.setEnabled(true);
  ctrl.start();
  await new Promise((r) => setTimeout(r, 15));
  const recordingDuring = ctrl.isRecording();
  const labelDuring = els.voiceStatusLabel.textContent;
  const pauseTextDuring = els.btnVoicePause.textContent;
  ctrl.stop({ reason: 'manual', attach: true });
  await new Promise((r) => setTimeout(r, 15));

  // Second recording cancelled — must discard and still stop tracks
  ctrl.start();
  await new Promise((r) => setTimeout(r, 15));
  ctrl.stop({ reason: 'cancel', attach: false });
  await new Promise((r) => setTimeout(r, 15));

  console.log(JSON.stringify({
    groupOrder: grouped.map((g) => [g.key, g.items.map((i) => i.sessionId), g.showHeader]),
    onlyRecentHeader: onlyRecent[0].showHeader,
    searchGroup: searched.map((g) => [g.key, g.items.map((i) => i.sessionId), g.showHeader]),
    modeWithoutSpeech,
    voiceSupported: AgVoice.isVoiceInputSupported(),
    voiceNoteSupported: AgVoice.isVoiceNoteSupported(),
    speechSupported: AgVoice.isSpeechDictationSupported(),
    recordingDuring,
    labelDuring,
    pauseTextDuring,
    attachedCount: attached.length,
    attachedFirst: attached[0] || null,
    tracksStopped,
    badgeText: els.micLangBadge.textContent,
  }));
})();
"""


NODE_SETTINGS_STORAGE_SCRIPT = r"""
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
  authRequired: false,
  workingDir: '/homeassistant',
  settings: {
    page: 'account',
    busy: {},
    cleanPreview: { ok: true, text: 'Preview: Would delete 4 conversation(s) freeing 12.3 MB' },
    data: {
      addon: { available: true, notify_services: [] },
      notify_services: [],
      agy: {},
      remote: {},
      conversations: {
        count: 12,
        size: '55.0 MB',
        summaryDbBytes: 20480,
        summaryDbSize: '20.0 KB',
        artifactsBytes: 4096,
        artifactsSize: '4.0 KB',
      },
      errors: {},
    },
  },
};

const els = new Proxy({ settingsBody, settingsTitle }, {
  get(t, p) { return p in t ? t[p] : new FakeElement('div'); },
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
  getSessionControls: () => ({ modeOptions: [], effectiveMode: 'auto', isTurboActive: false }),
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
    VOICE_LANG_OPTIONS: [['', 'Browser default']],
    VOICE_MODE_OPTIONS: [['dictation', 'Dictation'], ['note', 'Voice Note']],
    isVoiceInputSupported: () => true,
    isSpeechDictationSupported: () => true,
    isVoiceNoteSupported: () => true,
    getVoiceInputEnabled: () => true,
    getVoiceLangPreference: () => '',
    getEffectiveVoiceLang: () => 'en-US',
    getEffectiveVoiceMode: () => 'note',
  },
});

ctrl.renderSettings();

const allText = findAll(settingsBody, (n) => Boolean(n.textContent)).map((n) => n.textContent);
const previewBtn = findAll(settingsBody, (n) => n.tagName === 'BUTTON' && n.textContent === 'Preview')[0];
const keepSelect = findAll(settingsBody, (n) => n.tagName === 'SELECT' && n.attributes['aria-label'] === 'Keep latest conversations')[0];
if (!previewBtn || !keepSelect) throw new Error('Missing Preview button or Keep latest select');

keepSelect.value = '10';
keepSelect.trigger('change');
const previewClearedOnChange = state.settings.cleanPreview === null;

const previewBtn2 = findAll(settingsBody, (n) => n.tagName === 'BUTTON' && n.textContent === 'Preview')[0];
previewBtn2.trigger('click');

console.log(JSON.stringify({
  hasBreakdown: allText.some((t) => t.includes('Summary DB 20.0 KB') && t.includes('Artifacts 4.0 KB')),
  hasPreviewNote: allText.some((t) => t.includes('Would delete 4 conversation(s)')),
  previewClearedOnChange,
  previewAction: sent[sent.length - 1] || null,
}));
"""


class Agy16FeaturesUiTests(unittest.TestCase):
    def test_csp_allows_media_blob_and_data_for_voice_preview(self) -> None:
        src = SERVER_PY.read_text(encoding="utf-8")
        self.assertIn("media-src 'self' data: blob:;", src)

    @unittest.skipUnless(shutil.which("node"), "node is not installed in this environment")
    def test_drawer_grouping_and_native_voice_note_controller(self) -> None:
        script = (
            NODE_VOICE_AND_DRAWER_SCRIPT
            .replace("__APP_JS__", json.dumps(str(APP_JS)))
            .replace("__VOICE_JS__", json.dumps(str(VOICE_JS)))
        )
        proc = subprocess.run(
            ["node", "-e", script],
            capture_output=True,
            text=True,
        )
        self.assertEqual(proc.returncode, 0, f"Node test failed:\n{proc.stderr}")
        res = json.loads(proc.stdout.strip())
        self.assertEqual(
            res["groupOrder"],
            [
                ["waiting", ["s-waiting"], True],
                ["working", ["s-working"], True],
                ["pinned", ["s-pinned"], True],
                ["ready", ["s-ready"], True],
                ["recent", ["s-recent"], True],
            ],
        )
        self.assertFalse(res["onlyRecentHeader"])
        self.assertEqual(res["searchGroup"], [["search", ["s-pinned"], False]])

        self.assertEqual(res["modeWithoutSpeech"], "note")
        self.assertTrue(res["voiceSupported"])
        self.assertTrue(res["voiceNoteSupported"])
        self.assertFalse(res["speechSupported"])
        self.assertTrue(res["recordingDuring"])
        self.assertEqual(res["labelDuring"], "Recording voice note")
        self.assertEqual(res["pauseTextDuring"], "Attach")
        self.assertEqual(res["badgeText"], "REC")
        self.assertEqual(res["attachedCount"], 1)
        self.assertEqual(res["attachedFirst"]["kind"], "audio")
        self.assertEqual(res["attachedFirst"]["mimeType"], "audio/webm")
        self.assertEqual(res["attachedFirst"]["base64"], "ZmFrZWF1ZGlv")
        self.assertTrue(res["attachedFirst"]["isVoiceNote"])
        self.assertEqual(res["tracksStopped"], 2)

    @unittest.skipUnless(shutil.which("node"), "node is not installed in this environment")
    def test_settings_storage_breakdown_keep_recent_and_preview(self) -> None:
        script = NODE_SETTINGS_STORAGE_SCRIPT.replace("__SETTINGS_JS__", json.dumps(str(SETTINGS_JS)))
        proc = subprocess.run(
            ["node", "-e", script],
            capture_output=True,
            text=True,
        )
        self.assertEqual(proc.returncode, 0, f"Node test failed:\n{proc.stderr}")
        res = json.loads(proc.stdout.strip())
        self.assertTrue(res["hasBreakdown"])
        self.assertTrue(res["hasPreviewNote"])
        self.assertTrue(res["previewClearedOnChange"])
        self.assertEqual(res["previewAction"]["type"], "settings_action")
        self.assertEqual(res["previewAction"]["action"], "conversations_clean_preview")
        self.assertEqual(res["previewAction"]["args"], {"olderThan": "30d", "keepRecent": 10})


if __name__ == "__main__":
    unittest.main()
