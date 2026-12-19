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
from notifier import (  # noqa: E402
    HANotifier,
    build_notification_url,
    build_notify_payload,
    normalize_notify_service,
    parse_notify_services,
)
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

    def test_parse_notify_services_filters_and_labels_devices(self) -> None:
        parsed = parse_notify_services(
            [
                {"domain": "light", "services": {"turn_on": {}}},
                {
                    "domain": "notify",
                    "services": {
                        "persistent_notification": {"name": "Persistent Notification"},
                        "mobile_app_pixel_8": {
                            "name": "Send a notification to Pixel 8",
                            "description": "Send a notification to Pixel 8",
                        },
                        "mobile_app_kitchen_tablet": {},
                        "notify": {"name": "Notify"},
                    },
                },
            ]
        )
        self.assertEqual(
            [(s["service"], s["name"]) for s in parsed],
            [
                ("notify.mobile_app_kitchen_tablet", "Mobile app · Kitchen Tablet"),
                ("notify.mobile_app_pixel_8", "Mobile app · Pixel 8"),
                ("notify.notify", "All notify services"),
                ("notify.persistent_notification", "Home Assistant notifications"),
            ],
        )

        # Also tolerate a dict mapping domain -> services.
        parsed_dict = parse_notify_services({"notify": {"mobile_app_pixel": {"name": "Pixel"}}})
        self.assertEqual(
            parsed_dict,
            [
                {
                    "slug": "mobile_app_pixel",
                    "service": "notify.mobile_app_pixel",
                    "name": "Mobile app · Pixel",
                    "description": "",
                }
            ],
        )

    async def test_disabled_when_unset_or_missing_token(self) -> None:
        self._write_options({})
        poster = FakePoster()
        notifier = HANotifier(options_path=self.options, supervisor_token="tok", http_post=poster)
        self.assertFalse(await notifier.notify("Antigravity", "Finished: Chat"))
        self.assertEqual(poster.calls, [])

        self._write_options({"notify_services": ["notify.mobile_app_pixel"]})
        no_token = HANotifier(options_path=self.options, supervisor_token="", http_post=poster)
        self.assertFalse(await no_token.notify("Antigravity", "Finished: Chat"))
        self.assertEqual(poster.calls, [])

    async def test_posts_to_notify_service_and_handles_errors(self) -> None:
        self._write_options({"notify_services": ["notify.mobile_app_pixel"]})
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

    async def test_multi_device_custom_title_and_event_preferences(self) -> None:
        self._write_options(
            {
                "notify_services": ["notify.mobile_app_phone", "mobile_app_tablet", "notify.mobile_app_phone"],
                "notify_title": "Home Bot",
                "notify_on_finish": False,
                "notify_on_failure": True,
                "notify_only_when_away": False,
            }
        )
        poster = FakePoster()
        notifier = HANotifier(options_path=self.options, supervisor_token="tok", http_post=poster)
        self.assertEqual(notifier.service_slugs(), ["mobile_app_phone", "mobile_app_tablet"])
        self.assertEqual(notifier.title(), "Home Bot")
        self.assertFalse(notifier.should_notify("finish", False))
        self.assertTrue(notifier.should_notify("failure", True))
        self.assertTrue(notifier.should_notify("attention", True))
        self.assertTrue(await notifier.notify("Home Bot", "Done: Kitchen"))
        self.assertEqual(
            [call[0] for call in poster.calls],
            [
                "/core/api/services/notify/mobile_app_phone",
                "/core/api/services/notify/mobile_app_tablet",
            ],
        )
        self.assertEqual(poster.calls[0][1], {"title": "Home Bot", "message": "Done: Kitchen"})

    async def test_send_test_reports_success_and_failure(self) -> None:
        self._write_options({"notify_services": ["notify.mobile_app_phone", "notify.mobile_app_tablet"]})
        poster = FakePoster()
        notifier = HANotifier(options_path=self.options, supervisor_token="tok", http_post=poster)
        res = await notifier.send_test()
        self.assertTrue(res["ok"])
        self.assertEqual(res["sent"], ["mobile_app_phone", "mobile_app_tablet"])
        self.assertEqual(res["message"], "Test notification sent to 2 devices.")
        self.assertEqual(poster.calls[0][1]["message"], "Test notification from Antigravity Mobile.")

        poster.status = 400
        poster.body = {"message": "Service not found"}
        res = await notifier.send_test()
        self.assertFalse(res["ok"])
        self.assertIn("HTTP 400: Service not found", res["message"])

        self._write_options({})
        res = await HANotifier(options_path=self.options, supervisor_token="tok", http_post=poster).send_test()
        self.assertFalse(res["ok"])
        self.assertIn("Choose at least one", res["message"])

    async def test_settings_normalizes_and_validates_notify_preferences(self) -> None:
        self._write_options({})
        poster = FakePoster()
        mgr = SettingsManager(
            home=self.tmp.name,
            options_path=self.options,
            supervisor_token="tok",
            runner=FakeRunner(),
            http_post=poster,
        )
        res = await mgr.update_addon_options({"notify_services": ["mobile_app_pixel"]})
        self.assertEqual(res["notify_services"], ["notify.mobile_app_pixel"])
        self.assertEqual(poster.calls[-1][0], "/addons/self/options")
        self.assertEqual(poster.calls[-1][1]["options"]["notify_services"], ["notify.mobile_app_pixel"])

        res = await mgr.update_addon_options(
            {
                "notify_services": ["notify.mobile_app_a", "mobile_app_b", "notify.mobile_app_a"],
                "notify_on_finish": False,
                "notify_on_failure": False,
                "notify_on_attention": False,
                "notify_only_when_away": False,
                "notify_title": " Home Bot ",
            }
        )
        self.assertEqual(res["notify_services"], ["notify.mobile_app_a", "notify.mobile_app_b"])
        self.assertFalse(res["notify_on_finish"])
        self.assertFalse(res["notify_only_when_away"])
        self.assertEqual(res["notify_title"], "Home Bot")

        with self.assertRaises(SettingsError):
            await mgr.update_addon_options({"notify_services": ["notify.bad-name!"]})
        with self.assertRaises(SettingsError):
            await mgr.update_addon_options({"notify_title": "x" * 101})
        with self.assertRaises(SettingsError):
            await mgr.update_addon_options({"notify_on_finish": "yes"})

        poster.calls.clear()
        mgr.notifier = HANotifier(options_path=self.options, supervisor_token="tok", http_post=poster)
        message = await mgr.run_action("notify_test")
        self.assertEqual(message, "Test notification sent to 2 devices.")
        self.assertEqual(poster.calls[-1][0], "/core/api/services/notify/mobile_app_b")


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

        # Hidden / unwatched client -> finished notification with turn summary snippet
        client.set_view_checker(lambda sid: False)
        await client.send_prompt("hello again")
        await self._recv(queue, lambda e: e.get("type") == "turn_end")
        await self._flush(client)
        self.assertEqual(notifier.calls, [("Antigravity", "Finished: New Chat\nDone")])

        # Viewing again -> no new notification
        client.set_view_checker(lambda sid: True)
        await client.send_prompt("hello once more")
        await self._recv(queue, lambda e: e.get("type") == "turn_end")
        await self._flush(client)
        self.assertEqual(len(notifier.calls), 1)

        # Failure path also notifies with sanitized error detail when unwatched
        client.set_view_checker(lambda sid: False)
        await client.send_prompt("FAIL")
        await self._recv(queue, lambda e: e.get("type") == "turn_error")
        await self._flush(client)
        self.assertEqual(notifier.calls[-1], ("Antigravity", "Failed: New Chat\nboom"))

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
        self.assertEqual(notifier.calls, [("Antigravity", "Needs approval: New Chat\nRun tool")])

        await client.respond_permission(perm_ev["permission"]["requestId"], "allow_once")
        await self._recv(queue, lambda e: e.get("type") == "turn_end")
        await self._flush(client)
        self.assertIn(("Antigravity", "Finished: New Chat\nPermitted"), notifier.calls)

        notifier.calls.clear()
        await client.send_prompt("ASK_Q")
        await self._recv(queue, lambda e: e.get("type") == "turn_end")
        await self._flush(client)
        messages = [m for _, m in notifier.calls]
        self.assertIn("Needs your answer: New Chat\nWhich?", messages)
        self.assertFalse(any(m.startswith("Finished:") for m in messages))

    async def test_custom_event_toggles_title_and_always_notify(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        options = Path(tmp.name) / "options.json"
        options.write_text(
            json.dumps(
                {
                    "notify_services": ["notify.mobile_app_phone", "notify.mobile_app_tablet"],
                    "notify_title": "Home Bot",
                    "notify_on_finish": False,
                    "notify_on_failure": True,
                    "notify_on_attention": True,
                    "notify_only_when_away": False,
                }
            ),
            encoding="utf-8",
        )
        poster = FakePoster()
        notifier = HANotifier(options_path=options, supervisor_token="tok", http_post=poster)
        client = await self._make_client(notifier)
        queue: asyncio.Queue = asyncio.Queue()

        async def on_event(ev: dict) -> None:
            await queue.put(ev)

        client.subscribe(on_event)

        # Finish notifications are disabled, even though only_when_away is false
        await client.send_prompt("hello")
        await self._recv(queue, lambda e: e.get("type") == "turn_end")
        await self._flush(client)
        self.assertEqual(poster.calls, [])

        # Attention notifications fire to every selected device even while viewed
        await client.send_prompt("ASK_PERM")
        perm_ev = await self._recv(queue, lambda e: e.get("type") == "permission_request")
        await self._flush(client)
        self.assertEqual(
            [call[0] for call in poster.calls],
            [
                "/core/api/services/notify/mobile_app_phone",
                "/core/api/services/notify/mobile_app_tablet",
            ],
        )
        self.assertEqual(
            poster.calls[0][1],
            {"title": "Home Bot", "message": "Needs approval: New Chat\nRun tool"},
        )

        poster.calls.clear()
        await client.respond_permission(perm_ev["permission"]["requestId"], "allow_once")
        await self._recv(queue, lambda e: e.get("type") == "turn_end")
        await self._flush(client)
        self.assertEqual(poster.calls, [])

        await client.send_prompt("FAIL")
        await self._recv(queue, lambda e: e.get("type") == "turn_error")
        await self._flush(client)
        self.assertEqual(
            poster.calls[0][1],
            {"title": "Home Bot", "message": "Failed: New Chat\nboom"},
        )


class VisibilityWiringTests(unittest.IsolatedAsyncioTestCase):
    async def test_set_visible_updates_view_checker(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        options = root / "options.json"
        options.write_text(json.dumps({"notify_services": []}), encoding="utf-8")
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


class NotificationDeepLinkTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.options = Path(self.tmp.name) / "options.json"

    def test_build_notification_url_and_payload_rules(self) -> None:
        self.assertEqual(
            build_notification_url("/21fdd9cd_antigravity_mobile", "sess-42"),
            "/21fdd9cd_antigravity_mobile/chat/sess-42",
        )
        self.assertEqual(
            build_notification_url("/21fdd9cd_antigravity_mobile/", None),
            "/21fdd9cd_antigravity_mobile",
        )
        # Legacy ingress fallback does not append /chat/<id>
        self.assertEqual(
            build_notification_url("/hassio/ingress/21fdd9cd_antigravity_mobile", "sess-42"),
            "/hassio/ingress/21fdd9cd_antigravity_mobile",
        )
        # Unsafe URLs and traversal session IDs are rejected
        self.assertEqual(build_notification_url("https://evil.example/x", "sess-1"), "")
        self.assertEqual(build_notification_url("//evil.example/x", "sess-1"), "")
        self.assertEqual(
            build_notification_url("/21fdd9cd_antigravity_mobile", "../bad/id"),
            "/21fdd9cd_antigravity_mobile",
        )

        # Mobile app receives Android clickAction, iOS url, and per-chat tag
        mobile_payload = build_notify_payload(
            "mobile_app_pixel",
            "Antigravity",
            "Finished: Lights",
            panel_url="/21fdd9cd_antigravity_mobile",
            session_id="sess-42",
        )
        self.assertEqual(
            mobile_payload,
            {
                "title": "Antigravity",
                "message": "Finished: Lights",
                "data": {
                    "clickAction": "/21fdd9cd_antigravity_mobile/chat/sess-42",
                    "url": "/21fdd9cd_antigravity_mobile/chat/sess-42",
                    "tag": "antigravity-sess-42",
                },
            },
        )

        # Non-mobile services stay strictly {title, message} (no unknown data keys)
        non_mobile = build_notify_payload(
            "persistent_notification",
            "Antigravity",
            "Finished: Lights",
            panel_url="/21fdd9cd_antigravity_mobile",
            session_id="sess-42",
        )
        self.assertEqual(non_mobile, {"title": "Antigravity", "message": "Finished: Lights"})

    async def test_notifier_resolves_panel_url_from_supervisor_and_sends_deep_links(self) -> None:
        self.options.write_text(
            json.dumps({"notify_services": ["notify.mobile_app_pixel", "notify.persistent_notification"]}),
            encoding="utf-8",
        )
        poster = FakePoster()
        get_calls: list[str] = []

        async def fake_get(path: str):
            get_calls.append(path)
            return 200, {"data": {"slug": "21fdd9cd_antigravity_mobile", "ingress_panel": True}}

        notifier = HANotifier(
            options_path=self.options,
            supervisor_token="tok",
            http_post=poster,
            http_get=fake_get,
        )
        self.assertTrue(await notifier.notify("Antigravity", "Finished: Kitchen", session_id="sess-99"))
        self.assertEqual(get_calls, ["/addons/self/info"])
        self.assertEqual(
            poster.calls[0],
            (
                "/core/api/services/notify/mobile_app_pixel",
                {
                    "title": "Antigravity",
                    "message": "Finished: Kitchen",
                    "data": {
                        "clickAction": "/21fdd9cd_antigravity_mobile/chat/sess-99",
                        "url": "/21fdd9cd_antigravity_mobile/chat/sess-99",
                        "tag": "antigravity-sess-99",
                    },
                },
            ),
        )
        # Non-mobile target receives clean payload without data
        self.assertEqual(
            poster.calls[1],
            (
                "/core/api/services/notify/persistent_notification",
                {"title": "Antigravity", "message": "Finished: Kitchen"},
            ),
        )

        # Send test reuses cached panel URL and opens the Antigravity tab directly (no /chat/ suffix)
        poster.calls.clear()
        res = await notifier.send_test()
        self.assertTrue(res["ok"])
        self.assertEqual(get_calls, ["/addons/self/info"])
        self.assertEqual(
            poster.calls[0][1]["data"],
            {
                "clickAction": "/21fdd9cd_antigravity_mobile",
                "url": "/21fdd9cd_antigravity_mobile",
            },
        )

        # When Show in sidebar (ingress_panel) is false, fall back to /hassio/ingress/<slug>
        async def fake_get_no_panel(_path: str):
            return 200, {"data": {"slug": "abcd1234_antigravity_mobile", "ingress_panel": False}}

        no_panel = HANotifier(
            options_path=self.options,
            supervisor_token="tok",
            http_post=poster,
            http_get=fake_get_no_panel,
        )
        self.assertEqual(await no_panel.resolve_panel_url(), "/hassio/ingress/abcd1234_antigravity_mobile")

    async def test_acp_client_passes_session_id_into_deep_link_notification(self) -> None:
        self.options.write_text(
            json.dumps({"notify_services": ["notify.mobile_app_pixel"], "notify_only_when_away": False}),
            encoding="utf-8",
        )
        poster = FakePoster()
        notifier = HANotifier(
            options_path=self.options,
            supervisor_token="tok",
            http_post=poster,
            panel_url="/21fdd9cd_antigravity_mobile",
        )
        client = ACPClient(
            cwd=self.tmp.name,
            command=[sys.executable, "-u", "-c", FAKE_ACP],
            clean_command=[sys.executable, "-u", "-c", "pass"],
            meta_path=Path(self.tmp.name) / "meta.json",
            env=dict(os.environ),
            notifier=notifier,
        )
        await client.start()
        self.addAsyncCleanup(client.stop)
        await client.new_session()
        queue: asyncio.Queue = asyncio.Queue()

        async def on_event(ev: dict) -> None:
            await queue.put(ev)

        client.subscribe(on_event)
        await client.send_prompt("hello")
        while (await asyncio.wait_for(queue.get(), 4.0)).get("type") != "turn_end":
            pass
        for _ in range(50):
            tasks = list(client._notify_tasks)
            if tasks:
                await asyncio.gather(*tasks, return_exceptions=True)
            await asyncio.sleep(0.01)
            if not client._notify_tasks:
                break

        self.assertEqual(len(poster.calls), 1)
        self.assertEqual(
            poster.calls[0][1]["data"],
            {
                "clickAction": "/21fdd9cd_antigravity_mobile/chat/sess-1",
                "url": "/21fdd9cd_antigravity_mobile/chat/sess-1",
                "tag": "antigravity-sess-1",
            },
        )

    def test_frontend_app_js_subscribes_to_ha_route_bridge_safely(self) -> None:
        js = (APP_DIR / "static" / "app.js").read_text(encoding="utf-8")
        self.assertIn("home-assistant/subscribe-properties", js)
        self.assertIn("home-assistant/properties", js)
        self.assertIn("home-assistant/navigate", js)
        self.assertIn("event.source !== window.parent || event.origin !== window.location.origin", js)
        self.assertIn("initHaIngressBridge();", js)
        self.assertIn("applyPendingDeepLink();", js)

    def test_notification_snippet_strips_markdown_redacts_secrets_and_falls_back_to_tools(self) -> None:
        from acp_client import SessionState

        # Multi-sentence Markdown reply keeps only one concise sentence (preserving filenames & versions)
        multi = (
            "**`1.9.1-beta.2`** updated **[automations.yaml](file:///homeassistant/automations.yaml)** cleanly! "
            "Here is a second sentence with extra details that should not clutter the lock screen. "
            "And a third sentence."
        )
        self.assertEqual(
            ACPClient._clean_notification_snippet(multi),
            "1.9.1-beta.2 updated automations.yaml cleanly!",
        )

        # Short exclamation/heading (<25 chars) pulls the next sentence so the CTA stays informative
        short_head = (
            "### Done!\n"
            "- Updated **[automations.yaml](file:///homeassistant/automations.yaml)** with `porch_light`.\n"
            "```yaml\nalias: Porch\n```\n"
            "- Also checked logs and restarted nothing.\n"
        )
        self.assertEqual(
            ACPClient._clean_notification_snippet(short_head),
            "Done! Updated automations.yaml with porch_light.",
        )

        # Secrets are redacted inside the kept sentence
        secret_msg = "Reloaded cleanly using Bearer supersecrettoken12345 and AIzaSyDummyKey12345678901234567890."
        redacted = ACPClient._clean_notification_snippet(secret_msg)
        self.assertNotIn("supersecrettoken12345", redacted)
        self.assertNotIn("AIzaSyDummyKey", redacted)
        self.assertIn("Bearer [redacted]", redacted)
        self.assertIn("[redacted]", redacted)

        # Long single sentence caps cleanly at 120 chars on a word boundary
        long_text = " ".join(["automation"] * 40)
        short = ACPClient._clean_notification_snippet(long_text)
        self.assertLessEqual(len(short), 120)
        self.assertTrue(short.endswith("…"))

        # Turn summary picks only the latest turn's assistant text, or falls back to tools run
        st = SessionState(session_id="s1")
        st.timeline = [
            {"type": "user", "text": "old question"},
            {"type": "assistant", "text": "old reply"},
            {"type": "user", "text": "do work"},
            {"type": "tool_call", "name": "edit_file", "title": "Edit automations.yaml"},
            {"type": "tool_call", "name": "run_command", "title": "Reload automations"},
        ]
        self.assertEqual(
            ACPClient._extract_turn_summary(st),
            "Ran 2 actions: Edit automations.yaml, Reload automations",
        )
        st.timeline.append(
            {
                "type": "assistant",
                "text": "All set — **porch lights** updated! Tap to view the full diff and logs.",
            }
        )
        self.assertEqual(ACPClient._extract_turn_summary(st), "All set — porch lights updated!")


if __name__ == "__main__":
    unittest.main()
