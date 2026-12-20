"""Tests for the clipboard fallback used by Copy buttons on plain-HTTP installs."""

from __future__ import annotations

import json
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MARKDOWN_JS = ROOT / "antigravity-mobile" / "app" / "static" / "js" / "markdown.js"

NODE_SCRIPT = r"""
const fs = require('fs');
global.window = {};
let execCalls = [];
let execResult = true;
let appended = 0;
let removed = 0;
global.document = {
  createElement() {
    return { value: '', style: {}, setAttribute() {}, focus() {}, select() {} };
  },
  body: {
    appendChild() { appended += 1; },
    removeChild() { removed += 1; },
  },
  execCommand(cmd) { execCalls.push(cmd); return execResult; },
};
const setNavigator = (value) => Object.defineProperty(globalThis, 'navigator', { value, configurable: true, writable: true });
setNavigator({});
eval(fs.readFileSync(__MARKDOWN_JS__, 'utf8'));
const md = window.AgMarkdown;

(async () => {
  const out = {};

  // 1. No clipboard API (plain HTTP): execCommand fallback is used
  setNavigator({});
  execCalls = []; appended = 0; removed = 0; execResult = true;
  out.fallbackOk = await md.copyText('hello');
  out.fallback = { execCalls: execCalls.slice(), appended, removed };

  // 2. HTTPS clipboard succeeds: no fallback
  let written = [];
  setNavigator({ clipboard: { writeText: async (t) => { written.push(t); } } });
  execCalls = []; appended = 0; removed = 0;
  out.clipboardOk = await md.copyText('from clipboard');
  out.clipboard = { written, execCalls: execCalls.slice() };

  // 3. Clipboard rejects: falls back to execCommand
  setNavigator({ clipboard: { writeText: async () => { throw new Error('denied'); } } });
  execCalls = []; appended = 0; removed = 0; execResult = true;
  out.rejectedOk = await md.copyText('fallback please');
  out.rejected = { execCalls: execCalls.slice(), appended, removed };

  // 4. Empty text and failing execCommand both return false
  setNavigator({});
  execCalls = []; appended = 0; removed = 0;
  out.emptyOk = await md.copyText('');
  execResult = false;
  out.execFailedOk = await md.copyText('nope');
  out.empty = { execCalls: execCalls.slice() };

  // 5. Code-block Copy button uses the fallback and updates its label
  setNavigator({});
  execCalls = []; appended = 0; removed = 0; execResult = true;
  let clickHandler = null;
  const btn = {
    textContent: 'Copy',
    addEventListener(evt, fn) { if (evt === 'click') clickHandler = fn; },
    closest() { return { querySelector() { return { textContent: 'echo hi' }; } }; },
  };
  const root = {
    querySelectorAll(sel) { return sel === '.copy-code-btn' ? [btn] : []; },
  };
  md.wireCopyButtons(root, { showToast() {} });
  await clickHandler();
  out.button = { label: btn.textContent, execCalls: execCalls.slice(), appended, removed };

  // 6. Unreachable container file:// links render as neutral chips; artifacts remain clickable buttons
  out.rendered = {
    nonArtifact: md.renderInline('[README.md](file:///share/antigravity-mobile-addon/README.md)'),
    configFile: md.renderInline('[automations.yaml](file:///homeassistant/automations.yaml#L1-L10)'),
    artifact: md.renderInline('[report.md](file:///root/.gemini/antigravity-cli/brain/sess-1/report.md)'),
    scratch: md.renderInline('[out.csv](file:///root/.gemini/antigravity-cli/brain/sess-1/scratch/out.csv)'),
    metadata: md.renderInline('[meta](file:///root/.gemini/antigravity-cli/brain/sess-1/report.md.metadata.json)'),
    webLink: md.renderInline('[GitHub](https://github.com/BarYamin/antigravity-mobile-addon)'),
  };

  console.log(JSON.stringify(out));
})().catch((err) => { console.error(err); process.exit(1); });
"""


class MarkdownCopyTests(unittest.TestCase):
    def test_copy_text_falls_back_when_clipboard_is_unavailable(self) -> None:
        script = NODE_SCRIPT.replace("__MARKDOWN_JS__", json.dumps(str(MARKDOWN_JS)))
        out = json.loads(subprocess.check_output(["node", "-e", script], text=True, timeout=20))

        self.assertTrue(out["fallbackOk"])
        self.assertEqual(out["fallback"], {"execCalls": ["copy"], "appended": 1, "removed": 1})

        self.assertTrue(out["clipboardOk"])
        self.assertEqual(out["clipboard"], {"written": ["from clipboard"], "execCalls": []})

        self.assertTrue(out["rejectedOk"])
        self.assertEqual(out["rejected"], {"execCalls": ["copy"], "appended": 1, "removed": 1})

        self.assertFalse(out["emptyOk"])
        self.assertFalse(out["execFailedOk"])
        self.assertEqual(out["empty"]["execCalls"], ["copy"])

        self.assertEqual(out["button"]["label"], "Copied")
        self.assertEqual(out["button"]["execCalls"], ["copy"])
        self.assertEqual(out["button"]["appended"], 1)
        self.assertEqual(out["button"]["removed"], 1)

        rendered = out["rendered"]
        self.assertIn('class="md-file-chip"', rendered["nonArtifact"])
        self.assertNotIn("<button", rendered["nonArtifact"])
        self.assertIn(">README.md</span>", rendered["nonArtifact"])

        self.assertIn('class="md-file-chip"', rendered["configFile"])
        self.assertNotIn("<button", rendered["configFile"])

        self.assertIn('class="md-file-link"', rendered["artifact"])
        self.assertIn("<button", rendered["artifact"])

        self.assertIn('class="md-file-link"', rendered["scratch"])
        self.assertIn("<button", rendered["scratch"])

        # .metadata.json is never an openable artifact
        self.assertIn('class="md-file-chip"', rendered["metadata"])
        self.assertNotIn("<button", rendered["metadata"])

        self.assertIn('<a href="https://github.com/BarYamin/antigravity-mobile-addon"', rendered["webLink"])

    def test_file_chip_styles_present(self) -> None:
        css = (ROOT / "antigravity-mobile" / "app" / "static" / "style.css").read_text(encoding="utf-8")
        self.assertIn(".md-file-chip {", css)
        self.assertIn(".md-file-chip::before {", css)


if __name__ == "__main__":
    unittest.main()
