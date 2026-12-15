"""Tests for Ingress non-admin access control in server.py."""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from aiohttp import WSMsgType, web
from aiohttp.test_utils import TestClient, TestServer

APP_DIR = Path(__file__).resolve().parents[1] / "antigravity-mobile" / "app"
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

import server  # noqa: E402
from settings_manager import SettingsManager  # noqa: E402


class FakeACPClient:
    def __init__(self) -> None:
        self.cwd = "/homeassistant"
        self.connected = True
        self.agent_info = {"name": "agy"}
        self.active_session_id = "s-1"

    def subscribe(self, _cb):
        return lambda: None

    async def start(self) -> None:
        return None

    async def stop(self) -> None:
        return None

    async def new_session(self, **_kwargs) -> dict:
        return {}

    def snapshot(self) -> dict:
        return {
            "connected": True,
            "workingDir": self.cwd,
            "activeSessionId": self.active_session_id,
            "sessions": [],
            "messages": [],
        }


class FakeRunner:
    async def run(self, _argv, _env):
        return 0, "", ""


class FakePoster:
    def __init__(self) -> None:
        self.calls: list[tuple[str, dict | None]] = []

    async def __call__(self, path: str, payload: dict | None):
        self.calls.append((path, payload))
        return 200, {"result": "ok"}


class IngressAccessControlTests(unittest.IsolatedAsyncioTestCase):
    async def _make_client(self, options: dict, supervisor_token: str = "tok-sup") -> tuple[TestClient, SettingsManager]:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        options_path = Path(tmp.name) / "options.json"
        import json

        options_path.write_text(json.dumps(options), encoding="utf-8")
        mgr = SettingsManager(
            home=tmp.name,
            options_path=options_path,
            supervisor_token=supervisor_token,
            runner=FakeRunner(),
            http_post=FakePoster(),
        )
        app = server.create_app(acp=FakeACPClient(), ttyd_url="", settings=mgr)
        client = TestClient(TestServer(app))
        await client.start_server()
        self.addAsyncCleanup(client.close)
        return client, mgr

    async def test_non_admin_blocked_by_default_in_ha(self) -> None:
        client, _ = await self._make_client({})
        resp = await client.get("/", headers={"X-Remote-User-Groups": "system-users"})
        self.assertEqual(resp.status, 403)
        admin_resp = await client.get("/", headers={"X-Remote-User-Groups": "system-admin"})
        self.assertEqual(admin_resp.status, 200)
        health = await client.get("/api/health")
        self.assertEqual(health.status, 200)

    async def test_non_admin_allowed_when_enabled(self) -> None:
        client, _ = await self._make_client({"allow_non_admin_users": True})
        resp = await client.get("/", headers={"X-Remote-User-Groups": "system-users"})
        self.assertEqual(resp.status, 200)
        health = await client.get("/api/health")
        self.assertEqual(health.status, 200)

    async def test_non_admin_blocked_when_disabled(self) -> None:
        client, _ = await self._make_client({"allow_non_admin_users": False})

        # Health endpoint stays open for container/Supervisor health checks
        health = await client.get("/api/health")
        self.assertEqual(health.status, 200)

        # Non-admin user is blocked on UI, static assets, terminal, and WS
        for path in ("/", "/static/style.css", "/terminal"):
            resp = await client.get(
                path,
                headers={"X-Remote-User-Id": "u-user", "X-Remote-User-Groups": "system-users"},
            )
            self.assertEqual(resp.status, 403, f"Expected 403 on {path}")

        ws_resp = await client.get(
            "/ws",
            headers={
                "X-Remote-User-Id": "u-user",
                "X-Remote-User-Groups": "system-users",
                "Accept": "application/json",
            },
        )
        self.assertEqual(ws_resp.status, 403)
        self.assertIn("Administrator", (await ws_resp.json())["error"])

        # Missing headers also fail closed
        anon_resp = await client.get("/")
        self.assertEqual(anon_resp.status, 403)

        # Admin user is allowed
        admin_resp = await client.get(
            "/",
            headers={"X-Remote-User-Id": "u-admin", "X-Remote-User-Groups": "system-admin,system-users"},
        )
        self.assertEqual(admin_resp.status, 200)

    async def test_fallback_to_ha_core_ws_when_groups_header_absent(self) -> None:
        users = [
            {"id": "u-owner", "is_owner": True, "is_active": True, "group_ids": []},
            {"id": "u-std", "is_owner": False, "is_active": True, "group_ids": ["system-users"]},
        ]

        async def ws_handler(request: web.Request) -> web.WebSocketResponse:
            ws = web.WebSocketResponse()
            await ws.prepare(request)
            await ws.send_json({"type": "auth_required"})
            auth_msg = await ws.receive_json()
            if auth_msg.get("access_token") != "tok-sup":
                await ws.send_json({"type": "auth_invalid"})
                return ws
            await ws.send_json({"type": "auth_ok"})
            cmd = await ws.receive_json()
            if cmd.get("type") == "config/auth/list":
                await ws.send_json({"id": cmd["id"], "type": "result", "success": True, "result": users})
            return ws

        core_app = web.Application()
        core_app.router.add_get("/core/websocket", ws_handler)
        core_srv = TestServer(core_app)
        await core_srv.start_server()
        self.addAsyncCleanup(core_srv.close)

        ws_url = str(core_srv.make_url("/core/websocket")).replace("http://", "ws://", 1)
        with patch.object(server, "_HA_CORE_WS_URL", ws_url):
            client, _ = await self._make_client({"allow_non_admin_users": False})
            r_std = await client.get("/", headers={"X-Remote-User-Id": "u-std"})
            self.assertEqual(r_std.status, 403)
            r_owner = await client.get("/", headers={"X-Remote-User-Id": "u-owner"})
            self.assertEqual(r_owner.status, 200)

    async def test_disabling_live_blocks_subsequent_requests_and_closes_non_admin_ws(self) -> None:
        client, _ = await self._make_client({"allow_non_admin_users": True})

        non_admin_ws = await client.ws_connect("/ws", headers={"X-Remote-User-Groups": "system-users"})
        sync_msg = await non_admin_ws.receive_json()
        self.assertEqual(sync_msg["type"], "state_sync")

        admin_ws = await client.ws_connect("/ws", headers={"X-Remote-User-Groups": "system-admin"})
        await admin_ws.receive_json()  # state_sync
        await admin_ws.send_json(
            {"type": "settings_update", "scope": "addon", "patch": {"allow_non_admin_users": False}}
        )
        res_msg = await admin_ws.receive_json()
        self.assertEqual(res_msg["type"], "settings_result")
        self.assertTrue(res_msg["ok"])
        await admin_ws.receive_json()  # settings_state

        closed_msg = await non_admin_ws.receive()
        self.assertEqual(closed_msg.type, WSMsgType.CLOSE)
        self.assertEqual(closed_msg.data, 4003)

        r_non_admin = await client.get("/", headers={"X-Remote-User-Groups": "system-users"})
        self.assertEqual(r_non_admin.status, 403)
        await admin_ws.close()


if __name__ == "__main__":
    unittest.main()
