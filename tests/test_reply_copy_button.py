"""Guardrails for the per-reply Copy button in the shared assistant bubble helper."""

from __future__ import annotations

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ADDON = ROOT / "antigravity-mobile"
APP_JS = ADDON / "app" / "static" / "app.js"
STYLE_CSS = ADDON / "app" / "static" / "style.css"


class ReplyCopyButtonTests(unittest.TestCase):
    def test_populate_assistant_bubble_renders_copy_action_and_fork_footer(self) -> None:
        js = APP_JS.read_text(encoding="utf-8")
        m = re.search(r"function populateAssistantBubble\(div, item\) \{(.*?)\n  \}\n", js, re.S)
        self.assertIsNotNone(m, "populateAssistantBubble missing")
        block = m.group(1)
        self.assertIn('footer.className = "msg-assistant-footer"', block)
        self.assertIn('copyBtn.className = "msg-copy-btn"', block)
        self.assertIn('copyBtn.setAttribute("aria-label", "Copy reply")', block)
        self.assertIn("await copyTextFallback(item.text)", block)
        self.assertIn('copyBtn.textContent = "Copied"', block)
        self.assertIn("createMessageTimeEl(item.timestamp)", block)
        self.assertIn("if (item.text)", block)
        # Keep the upstream per-message Fork action in the same footer.
        self.assertIn('fBtn.className = "msg-fork-btn"', block)
        self.assertIn("footer.appendChild(fBtn)", block)

        # History renders and streaming updates both use the shared helper.
        start = js.index('} else if (item.type === "assistant") {')
        end = js.index("frag.appendChild(div);", start)
        self.assertIn("populateAssistantBubble(div, item);", js[start:end])

    def test_copy_button_has_styles_and_footer_selector_is_fixed(self) -> None:
        css = STYLE_CSS.read_text(encoding="utf-8")
        self.assertIn(".msg-copy-btn {", css)
        self.assertIn(".msg-copy-btn:hover,", css)
        self.assertIn(".msg-assistant-footer .msg-time {", css)
        self.assertNotIn(".msg-user .msg-assistant-footer", css)
        # Keep Copy and Fork grouped on the left even when a bubble has no timestamp
        footer_blocks = re.findall(r"\.msg-assistant-footer\s*\{([^}]*)\}", css)
        self.assertTrue(footer_blocks)
        for blk in footer_blocks:
            self.assertIn("justify-content: flex-start;", blk)
            self.assertNotIn("justify-content: space-between;", blk)


if __name__ == "__main__":
    unittest.main()
