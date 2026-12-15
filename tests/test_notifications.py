"""Tests for optional completion notifications (notifier, ACP hooks, visibility wiring)."""

from __future__ import annotations

import asyncio
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from aiohttp.test_utils import TestClient, TestServer

ROOT = Path(__file__).resolve().parents[1]
APP_DIR = ROOT / "antigravity-mobile" / "app"
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

import server  # noqa: E402
from acp_client import ACPClient  # noqa: E402
from notifier import HANotifier, normalize_notify_service  # noqa: E402
from settings_manager import SettingsError, SettingsManager  # noqa: E402

FAKE_ACP = r"""
import json, sys

pending = {}

def send(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()

for raw in sys.stdin:
    raw = raw.strip()
    if not raw:
        continue
    msg = json.loads(raw)
    mid = msg.get("id")
    method = msg.get("method")
    params = msg.get("params") or {}
    if method == "initialize":
        send({"jsonrpc": "2.0", "id": mid, "result": {
            "protocolVersion": 1,
            "agentInfo": {"name": "Fake ACP", "version": "0.1.0"},
            "agentCapabilities": {"loadSession": True},
        }})
    elif method == "session/new":
        send({"jsonrpc": "2.0", "id": mid, "result": {
            "sessionId": "sess-1",
            "modes": {"currentModeId": "default", "availableModes": [{"id": "default", "name": "Default"}]},
        }})
    elif method == "session/prompt":
        sid = params.get("sessionId")
        text = "".join(i.get("text", "") for i in (params.get("prompt") or []) if isinstance(i, dict))
        if text == "ASK_PERM":
            pending["perm_mid"] = mid
            pending["sid"] = sid
            send({"jsonrpc": "2.0", "id": 9001, "method": "session/request_permission", "params": {
                "sessionId": sid,
                "toolCall": {"title": "Run tool", "kind": "edit"},
                "options": [{"optionId": "allow_once", "name": "Allow once", "kind": "allow_once"}],
            }})
        elif text == "ASK_Q":
            send({"jsonrpc": "2.0", "method": "session/update", "params": {
                "sessionId": sid,
                "update": {"sessionUpdate": "tool_call", "toolCallId": "q1", "name": "ask_question",
                           "status": "in_progress", "title": "Ask",
                           "args": {"questions": [{"question": "Which?", "options": ["A", "B"]}]}},
            }})
            send({"jsonrpc": "2.0", "id": mid, "result": {"stopReason": "end_turn"}})
        elif text == "FAIL":
            send({"jsonrpc": "2.0", "id": mid, "error": {"code": -32000, "message": "boom"}})
        else:
            send({"jsonrpc": "2.0", "method": "session/update", "params": {
                "sessionId": sid,
                "update": {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "Done"}},
            }})
            send({"jsonrpc": "2.0", "id": mid, "result": {"stopReason": "end_turn"}})
    elif "result" in msg and mid == 9001:
        send({"jsonrpc": "2.0", "method": "session/update", "params": {
            "sessionId": pending["sid"],
            "update": {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "Permitted"}},
        }})
        send({"jsonrpc": "2.0", "id": pending["perm_mid"], "result": {"stopReason": "end_turn"}})
"""


class FakeNotifier:
    def __init__(self) -> None:
        self.calls: list[tuple[str, str]] = []

    async def notify(self, title: str, message: str) -> bool:
        self.calls.append((title, message))
        return True


class FakeRunner:
    async def __call__(self, _args, _timeout):
        return 0, "", ""


class FakePoster:
    def __init__(self, status: int = 200, body: dict | None = None) -> None:
        self.status = status
        self.body = body if body is not None else {"result": "ok"}
        self.calls: list[tuple[str, dict | None]] = []

    async def __call__(self, path: str, payload: dict | None):
        self.calls.append((path, payload))
        return self.status, self.body


class NotifierUnitTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.options = Path(self.tmp.name) / "options.json"

    def _write_options(self, data: dict) -> None:
        self.options.write_text(json.dumps(data), encoding="utf-8")

    def test_normalize_notify_service(self) -> None:
        self.assertEqual(normalize_notify_service("notify.mobile_app_pixel"), "mobile_app_pixel")
        self.assertEqual(normalize_notify_service(" Mobile_App_Pixel "), "mobile_app_pixel")
        self.assertEqual(normalize_notify_service(""), "")
        self.assertEqual(normalize_notify_service("notify.bad-name!"), "")
        self.assertEqual(normalize_notify_service("notify."), "")

    async def test_disabled_when_unset_or_missing_token(self) -> None:
        self._write_options({})
        poster = FakePoster()
        notifier = HANotifier(options_path=self.options, supervisor_token="tok", http_post=poster)
        self.assertFalse(await notifier.notify("Antigravity", "Finished: Chat"))
        self.assertEqual(poster.calls, [])

        self._write_options({"notify_service": "notify.mobile_app_pixel"})
        no_token = HANotifier(options_path=self.options, supervisor_token="", http_post=poster)
        self.assertFalse(await no_token.notify("Antigravity", "Finished: Chat"))
        self.assertEqual(poster.calls, [])

    async def test_posts_to_notify_service_and_handles_errors(self) -> None:
        self._write_options({"notify_service": "notify.mobile_app_pixel"})
        poster = FakePoster()
        notifier = HANotifier(options_path=self.options, supervisor_token="tok", http_post=poster)
        self.assertTrue(await notifier.notify("Antigravity", "Finished: Kitchen lights"))
        self.assertEqual(
            poster.calls,
            [
                (
                    "/core/api/services/notify/mobile_app_pixel",
                    {"title": "Antigravity", "message": "Finished: Kitchen lights"},
                )
            ],
        )

        poster.status = 400
        self.assertFalse(await notifier.notify("Antigravity", "Finished: Chat"))

        async def boom(_path, _payload):
            raise RuntimeError("offline")

        failing = HANotifier(options_path=self.options, supervisor_token="tok", http_post=boom)
        self.assertFalse(await failing.notify("Antigravity", "Finished: Chat"))

    async def test_settings_normalizes_and_validates_notify_service(self) -> None:
        self._write_options({})
        poster = FakePoster()
        mgr = SettingsManager(
            home=self.tmp.name,
            options_path=self.options,
            supervisor_token="tok",
            runner=FakeRunner(),
            http_post=poster,
        )
        res = await mgr.update_addon_options({"notify_service": "mobile_app_pixel"})
        self.assertEqual(res["notify_service"], "notify.mobile_app_pixel")
        self.assertEqual(poster.calls[-1][0], "/addons/self/options")
        self.assertEqual(poster.calls[-1][1]["options"]["notify_service"], "notify.mobile_app_pixel")

        with self.assertRaises(SettingsError):
            await mgr.update_addon_options({"notify_service": "notify.bad-name!"})

        res = await mgr.update_addon_options({"notify_service": ""})
        self.assertEqual(res["notify_service"], "")


class AcpNotificationTests(unittest.IsolatedAsyncioTestCase):
    async def _make_client(self, notifier: FakeNotifier) -> ACPClient:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        client = ACPClient(
            cwd=tmp.name,
            command=[sys.executable, "-u", "-c", FAKE_ACP],
            clean_command=[sys.executable, "-u", "-c", "pass"],
            meta_path=Path(tmp.name) / "meta.json",
            env=dict(os.environ),
            notifier=notifier,
        )
        await client.start()
        self.addAsyncCleanup(client.stop)
        await client.new_session()
        return client

    async def _recv(self, queue: asyncio.Queue, predicate, timeout: float = 4.0) -> dict:
        async def loop():
            while True:
                ev = await queue.get()
                if predicate(ev):
                    return ev

        return await asyncio.wait_for(loop(), timeout)

    async def _flush(self, client: ACPClient) -> None:
        for _ in range(50):
            tasks = list(client._notify_tasks)
            if tasks:
                await asyncio.gather(*tasks, return_exceptions=True)
            await asyncio.sleep(0.01)
            if not client._notify_tasks:
                return

    async def test_notifies_finished_and_failed_only_when_not_viewed(self) -> None:
        notifier = FakeNotifier()
        client = await self._make_client(notifier)
        queue: asyncio.Queue = asyncio.Queue()

        async def on_event(ev: dict) -> None:
            await queue.put(ev)

        client.subscribe(on_event)

        # Default: active session counts as viewed -> no notification
        await client.send_prompt("hello")
        await self._recv(queue, lambda e: e.get("type") == "turn_end")
        await self._flush(client)
        self.assertEqual(notifier.calls, [])

        # Hidden / unwatched client -> finished notification
        client.set_view_checker(lambda sid: False)
        await client.send_prompt("hello again")
        await self._recv(queue, lambda e: e.get("type") == "turn_end")
        await self._flush(client)
        self.assertEqual(notifier.calls, [("Antigravity", "Finished: New Chat")])

        # Viewing again -> no new notification
        client.set_view_checker(lambda sid: True)
        await client.send_prompt("hello once more")
        await self._recv(queue, lambda e: e.get("type") == "turn_end")
        await self._flush(client)
        self.assertEqual(len(notifier.calls), 1)

        # Failure path also notifies when unwatched
        client.set_view_checker(lambda sid: False)
        await client.send_prompt("FAIL")
        await self._recv(queue, lambda e: e.get("type") == "turn_error")
        await self._flush(client)
        self.assertEqual(notifier.calls[-1], ("Antigravity", "Failed: New Chat"))

    async def test_notifies_permission_request_and_ask_question(self) -> None:
        notifier = FakeNotifier()
        client = await self._make_client(notifier)
        client.set_view_checker(lambda sid: False)
        queue: asyncio.Queue = asyncio.Queue()

        async def on_event(ev: dict) -> None:
            await queue.put(ev)

        client.subscribe(on_event)

        await client.send_prompt("ASK_PERM")
        perm_ev = await self._recv(queue, lambda e: e.get("type") == "permission_request")
        await self._flush(client)
        self.assertEqual(notifier.calls, [("Antigravity", "Needs approval: New Chat")])

        await client.respond_permission(perm_ev["permission"]["requestId"], "allow_once")
        await self._recv(queue, lambda e: e.get("type") == "turn_end")
        await self._flush(client)
        self.assertIn(("Antigravity", "Finished: New Chat"), notifier.calls)

        notifier.calls.clear()
        await client.send_prompt("ASK_Q")
        await self._recv(queue, lambda e: e.get("type") == "turn_end")
        await self._flush(client)
        messages = [m for _, m in notifier.calls]
        self.assertIn("Needs your answer: New Chat", messages)
        self.assertNotIn("Finished: New Chat", messages)


class VisibilityWiringTests(unittest.IsolatedAsyncioTestCase):
    async def test_set_visible_updates_view_checker(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        options = root / "options.json"
        options.write_text(json.dumps({"notify_service": ""}), encoding="utf-8")
        notifier = FakeNotifier()
        acp = ACPClient(
            cwd=str(root),
            command=[sys.executable, "-u", "-c", FAKE_ACP],
            clean_command=[sys.executable, "-u", "-c", "pass"],
            meta_path=root / "meta.json",
            env=dict(os.environ),
            notifier=notifier,
        )
        mgr = SettingsManager(
            home=str(root),
            options_path=options,
            supervisor_token="",
            runner=FakeRunner(),
            http_post=FakePoster(),
        )
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("SUPERVISOR_TOKEN", None)
            app = server.create_app(acp=acp, ttyd_url="", settings=mgr)

        client = TestClient(TestServer(app))
        await client.start_server()
        self.addAsyncCleanup(client.close)

        async def wait_until(predicate) -> bool:
            for _ in range(100):
                if predicate():
                    return True
                await asyncio.sleep(0.02)
            return predicate()

        ws = await client.ws_connect("/ws")
        self.assertEqual((await ws.receive_json()).get("type") in ("status", "state_sync"), True)
        self.assertTrue(await wait_until(lambda: bool(acp.active_session_id)))
        sid = acp.active_session_id
        self.assertTrue(await wait_until(lambda: acp._view_checker(sid)))

        # Hidden screen -> not viewed
        await ws.send_json({"type": "set_visible", "visible": False})
        self.assertTrue(await wait_until(lambda: not acp._view_checker(sid)))

        # Visible again -> viewed
        await ws.send_json({"type": "set_visible", "visible": True})
        self.assertTrue(await wait_until(lambda: acp._view_checker(sid)))

        await ws.close()


if __name__ == "__main__":
    unittest.main()
