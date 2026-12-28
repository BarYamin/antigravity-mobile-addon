"""UI & formatting regression tests for the structured ask_question card."""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP_JS = ROOT / "antigravity-mobile" / "app" / "static" / "app.js"
STYLE_CSS = ROOT / "antigravity-mobile" / "app" / "static" / "style.css"


NODE_TEST_SCRIPT = r"""
const fs = require('fs');
const src = fs.readFileSync(__APP_JS__, 'utf8');

function extractFn(name) {
  const re = new RegExp(`function ${name}\\([\\s\\S]*?\\n  \\}`);
  const m = src.match(re);
  if (!m) throw new Error(`Function ${name} not found in app.js`);
  return m[0];
}

const helpers = eval(
  '(() => {\n' +
    extractFn('cleanAskOptionLabel') + '\n' +
    extractFn('getAskQuestionAnswers') + '\n' +
    extractFn('formatAskQuestionAnswers') + '\n' +
    'return { cleanAskOptionLabel, getAskQuestionAnswers, formatAskQuestionAnswers };\n' +
  '})()'
);

const { cleanAskOptionLabel, formatAskQuestionAnswers } = helpers;

// 1. Single single-select question strips (Recommended) and omits Q1: prefix
const qSingle = [{ question: 'Branch?', options: ['(Recommended) Beta channel', 'Main'], is_multi_select: false }];
const singleOut = formatAskQuestionAnswers(qSingle, {
  0: { selected: ['(Recommended) Beta channel'], otherActive: false, otherText: '' },
});

// 2. Single multi-select question formats as clean bullet list (including Other text)
const qSingleMulti = [{ question: 'Features?', options: ['Drawer grouping', 'Voice Notes'], is_multi_select: true }];
const singleMultiOut = formatAskQuestionAnswers(qSingleMulti, {
  0: { selected: ['Drawer grouping', 'Voice Notes'], otherActive: true, otherText: 'Keep dark mode' },
});

// 3. Multi-question with mixed single-select, multi-select, and custom Other answer
const qMulti = [
  { question: 'Very long question one about target release channels?', options: ['(Recommended) Beta channel', 'Stable'], is_multi_select: false },
  { question: 'Very long question two about multiple optional features?', options: ['Drawer grouping', 'Native Voice Notes'], is_multi_select: true },
  { question: 'Very long question three about defaults?', options: ['Keep defaults', 'Reset'], is_multi_select: false },
];
const multiOut = formatAskQuestionAnswers(qMulti, {
  0: { selected: ['(Recommended) Beta channel'], otherActive: false, otherText: '' },
  1: { selected: ['Drawer grouping', 'Native Voice Notes'], otherActive: false, otherText: '' },
  2: { selected: [], otherActive: true, otherText: 'Keep existing defaults' },
});

// 4. Skipped middle question preserves exact Q1 / Q3 numbering without ambiguity
const skippedOut = formatAskQuestionAnswers(qMulti, {
  0: { selected: ['Stable'], otherActive: false, otherText: '' },
  1: { selected: [], otherActive: false, otherText: '' },
  2: { selected: ['Keep defaults'], otherActive: false, otherText: '' },
});

// 5. Empty draft returns empty string
const emptyOut = formatAskQuestionAnswers(qMulti, {
  0: { selected: [], otherActive: true, otherText: '   ' },
});

console.log(JSON.stringify({
  cleanRec: cleanAskOptionLabel('(Recommended) Beta channel'),
  cleanOnlyRec: cleanAskOptionLabel('(Recommended)'),
  singleOut,
  singleMultiOut,
  multiOut,
  skippedOut,
  emptyOut,
}));
"""


class AskQuestionCardUiTests(unittest.TestCase):
    def test_app_and_css_include_structured_ask_question_controls(self) -> None:
        app_src = APP_JS.read_text(encoding="utf-8")
        css_src = STYLE_CSS.read_text(encoding="utf-8")
        self.assertIn("askDrafts: {}", app_src)
        self.assertIn("function formatAskQuestionAnswers(", app_src)
        self.assertIn("function submitStructuredAskAnswer(", app_src)
        self.assertIn("Other…", app_src)
        self.assertIn(".ask-option-btn.selected", css_src)
        self.assertIn(".ask-other-input", css_src)
        self.assertIn(".ask-submit-btn", css_src)

    @unittest.skipUnless(shutil.which("node"), "node is not installed in this environment")
    def test_format_ask_question_answers_cases(self) -> None:
        script = NODE_TEST_SCRIPT.replace("__APP_JS__", json.dumps(str(APP_JS)))
        proc = subprocess.run(
            ["node", "-e", script],
            capture_output=True,
            text=True,
        )
        self.assertEqual(proc.returncode, 0, f"Node test failed:\n{proc.stderr}")
        res = json.loads(proc.stdout.strip())

        self.assertEqual(res["cleanRec"], "Beta channel")
        self.assertEqual(res["cleanOnlyRec"], "(Recommended)")
        self.assertEqual(res["singleOut"], "Beta channel")
        self.assertEqual(
            res["singleMultiOut"],
            "- Drawer grouping\n- Voice Notes\n- Keep dark mode",
        )
        self.assertEqual(
            res["multiOut"],
            "Q1: Beta channel\nQ2:\n- Drawer grouping\n- Native Voice Notes\nQ3: Keep existing defaults",
        )
        self.assertEqual(
            res["skippedOut"],
            "Q1: Stable\nQ3: Keep defaults",
        )
        self.assertEqual(res["emptyOut"], "")


if __name__ == "__main__":
    unittest.main()
