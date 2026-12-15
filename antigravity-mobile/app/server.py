"""Mobile-first Home Assistant Ingress web server & ACP WebSocket bridge."""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import os
import re
import time
from pathlib import Path
from typing import Any

import aiohttp
from aiohttp import WSMsgType, web

from acp_client import ACPClient
from login_manager import LoginManager
from settings_manager import SettingsError, SettingsManager

logging.basicConfig(
    level=os.environ.get("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("antigravity.server")

APP_DIR = Path(__file__).resolve().parent
STATIC_DIR = APP_DIR / "static"
ADMIN_GROUP_ID = "system-admin"
_ADMIN_CACHE_TTL_S = 60.0
_HA_CORE_WS_URL = os.environ.get("HA_CORE_WS_URL", "ws://supervisor/core/websocket")


_STATIC_ASSET_ATTR_RE = re.compile(r'((?:href|src)="\./static/[^"?]+\.(?:css|js))(")')


def _compute_asset_version() -> str:
    h = hashlib.sha256()
    paths = sorted(
        p for p in STATIC_DIR.rglob("*")
        if p.is_file() and p.suffix in (".js", ".css")
    )
    for p in paths:
        h.update(str(p.relative_to(STATIC_DIR)).encode("utf-8"))
        h.update(p.read_bytes())
    return h.hexdigest()[:10]


_INGRESS_ALLOWED_PEERS = frozenset({
    "172.30.32.2",
    "::ffff:172.30.32.2",
    "127.0.0.1",
    "::1",
    "::ffff:127.0.0.1",
})

_INDEX_CSP = (
    "default-src 'self'; "
    "script-src 'self'; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob:; "
    "connect-src 'self' blob: ws: wss:; "
    "frame-src 'self'; "
    "object-src 'none'; "
    "base-uri 'self'"
)


def _is_non_admin_allowed(settings_mgr: SettingsManager) -> bool:
    """Return whether non-admin Home Assistant users may access the Ingress UI."""
    addon_opts = settings_mgr.addon_options()
    if "allow_non_admin_users" in addon_opts:
        return bool(addon_opts["allow_non_admin_users"])
    env_val = os.environ.get("AGY_ALLOW_NON_ADMIN")
    if env_val is not None:
        return env_val.strip().lower() == "true"
    # Fail closed inside Home Assistant if the option is omitted; allow standalone local runs without Supervisor.
    return not bool(settings_mgr.supervisor_token)


def _groups_include_admin(groups_header: str) -> bool:
    return ADMIN_GROUP_ID in {g.strip() for g in groups_header.split(",") if g.strip()}


def _user_dict_is_admin(user: dict[str, Any]) -> bool:
    return bool(user.get("is_owner")) or (
        bool(user.get("is_active", True)) and ADMIN_GROUP_ID in (user.get("group_ids") or [])
    )


async def _query_ha_user_is_admin(
    http_client: aiohttp.ClientSession,
    user_id: str,
    supervisor_token: str,
    ws_url: str,
) -> bool | None:
    """Fallback for older Supervisors that omit X-Remote-User-Groups: query HA Core config/auth/list."""
    try:
        async with asyncio.timeout(5):
            async with http_client.ws_connect(ws_url) as ws:
                msg = await ws.receive_json()
                if msg.get("type") != "auth_required":
                    return None
                await ws.send_json({"type": "auth", "access_token": supervisor_token})
                auth_res = await ws.receive_json()
                if auth_res.get("type") != "auth_ok":
                    return None
                await ws.send_json({"id": 1, "type": "config/auth/list"})
                list_res = await ws.receive_json()
                if not list_res.get("success") or not isinstance(list_res.get("result"), list):
                    return None
                for user in list_res["result"]:
                    if isinstance(user, dict) and user.get("id") == user_id:
                        return _user_dict_is_admin(user)
                return False
    except Exception as exc:
        logger.debug("Could not verify admin status for %s via HA Core WS: %s", user_id, exc)
        return None


async def _request_is_admin(request: web.Request, app: web.Application) -> bool:
    """Verify whether the Ingress request belongs to a Home Assistant administrator."""
    groups_hdr = request.headers.get("X-Remote-User-Groups")
    if groups_hdr is not None:
        return _groups_include_admin(groups_hdr)

    user_id = (request.headers.get("X-Remote-User-Id") or "").strip()
    if not user_id:
        return False

    cache: dict[str, tuple[bool, float]] = app.setdefault("admin_user_cache", {})
    now = time.monotonic()
    cached = cache.get(user_id)
    if cached is not None and cached[1] > now:
        return cached[0]

    settings_mgr: SettingsManager = app["settings_mgr"]
    http_client: aiohttp.ClientSession | None = app.get("http_client")
    token = settings_mgr.supervisor_token or os.environ.get("SUPERVISOR_TOKEN", "").strip()
    if http_client and not http_client.closed and token:
        result = await _query_ha_user_is_admin(http_client, user_id, token, app["ha_core_ws_url"])
        if result is not None:
            cache[user_id] = (result, now + _ADMIN_CACHE_TTL_S)
            return result

    return False


def _forbidden_response(request: web.Request) -> web.Response:
    if (
        request.path == "/ws"
        or request.headers.get("Upgrade", "").lower() == "websocket"
        or "application/json" in request.headers.get("Accept", "")
    ):
        return web.json_response(
            {"error": "Administrator access is required to use Antigravity Mobile."},
            status=403,
        )
    return web.Response(
        status=403,
        content_type="text/html",
        text=(
            "<html><body style='font-family:system-ui;background:#0f1419;color:#e6edf3;padding:24px'>"
            "<h3>Administrator access required</h3>"
            "<p>Non-admin access is currently disabled in Antigravity Mobile "
            "(<code>allow_non_admin_users: false</code>).</p>"
            "<p>Ask a Home Assistant administrator to enable <strong>Allow Non-Admin Users</strong> "
            "in the app configuration if you need access.</p></body></html>"
        ),
    )


@web.middleware
async def _ingress_access_middleware(
    request: web.Request,
    handler: Any,
) -> web.StreamResponse:
    if request.path == "/api/health":
        return await handler(request)
    app = request.app
    if _is_non_admin_allowed(app["settings_mgr"]):
        return await handler(request)
    if await _request_is_admin(request, app):
        return await handler(request)
    user_label = (
        request.headers.get("X-Remote-User-Name")
        or request.headers.get("X-Remote-User-Id")
        or "unknown"
    )
    logger.warning("Blocked non-admin Ingress request %s %s for user=%s", request.method, request.path, user_label)
    return _forbidden_response(request)


@web.middleware
async def _security_and_cache_middleware(
    request: web.Request,
    handler: Any,
) -> web.StreamResponse:
    if (
        os.environ.get("SUPERVISOR_TOKEN", "").strip()
        and os.environ.get("AGY_ALLOW_NON_INGRESS", "").strip().lower() != "true"
    ):
        remote = (request.remote or "").strip()
        if remote and remote not in _INGRESS_ALLOWED_PEERS:
            logger.warning("Blocked non-Ingress request from %s to %s", remote, request.path)
            raise web.HTTPForbidden(text="Forbidden: Home Assistant Ingress only")

    resp = await handler(request)
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    if request.path.startswith("/static/"):
        resp.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
    return resp


def create_app(
    acp: ACPClient | None = None,
    ttyd_url: str | None = None,
    settings: SettingsManager | None = None,
) -> web.Application:
    work_dir = os.environ.get("AGY_WORK_DIR", "/homeassistant")
    default_mode = os.environ.get("AGY_DEFAULT_MODE", "default")
    allow_turbo = os.environ.get("AGY_ALLOW_TURBO", "false").strip().lower() == "true"
    client = acp or ACPClient(cwd=work_dir, default_mode=default_mode, allow_turbo=allow_turbo)
    login_mgr = LoginManager()
    settings_mgr = settings or SettingsManager(agy_command=[client._agy_binary()], env=client.env)
    if ttyd_url is None:
        ttyd_url = os.environ.get("TTYD_UPSTREAM", "http://127.0.0.1:7682")
    terminal_upstream = ttyd_url.rstrip("/")

    app = web.Application(
        client_max_size=20 * 1024 * 1024,
        middlewares=[_security_and_cache_middleware, _ingress_access_middleware],
    )
    asset_version = _compute_asset_version()
    app["acp"] = client
    app["login_mgr"] = login_mgr
    app["settings_mgr"] = settings_mgr
    app["ttyd_url"] = terminal_upstream
    app["ha_core_ws_url"] = _HA_CORE_WS_URL
    app["admin_user_cache"] = {}
    app["websockets"] = set()
    app["non_admin_websockets"] = set()
    app["http_client"] = None

    async def broadcast_all(payload: dict[str, Any]) -> None:
        for ws_conn in list(app["websockets"]):
            if not ws_conn.closed:
                try:
                    await ws_conn.send_json(payload)
                except Exception:
                    pass

    async def on_startup(app_inst: web.Application) -> None:
        app_inst["http_client"] = aiohttp.ClientSession(
            timeout=aiohttp.ClientTimeout(total=None, sock_connect=10)
        )
        # Try initial ACP connection in background so UI loads instantly even if agy is updating
        async def _boot_acp() -> None:
            try:
                await client.start()
                if not client.active_session_id:
                    await client.new_session()
            except Exception as exc:
                logger.warning("Initial ACP boot deferred: %s", exc)

        app_inst["boot_task"] = asyncio.create_task(_boot_acp(), name="acp-boot")

    async def on_cleanup(app_inst: web.Application) -> None:
        boot_task = app_inst.get("boot_task")
        if boot_task and not boot_task.done():
            boot_task.cancel()
        for ws in list(app_inst["websockets"]):
            await ws.close(code=1001, message=b"Server shutting down")
        await login_mgr.cancel()
        await client.stop()
        http_client: aiohttp.ClientSession | None = app_inst.get("http_client")
        if http_client and not http_client.closed:
            await http_client.close()

    app.on_startup.append(on_startup)
    app.on_cleanup.append(on_cleanup)

    # ------------------------------------------------------------------
    # Static UI & Health API
    # ------------------------------------------------------------------

    async def handle_index(_request: web.Request) -> web.StreamResponse:
        html = (STATIC_DIR / "index.html").read_text(encoding="utf-8")
        html = _STATIC_ASSET_ATTR_RE.sub(rf"\1?v={asset_version}\2", html)
        return web.Response(
            text=html,
            content_type="text/html",
            headers={
                "Cache-Control": "no-cache, no-store, must-revalidate",
                "Content-Security-Policy": _INDEX_CSP,
            },
        )

    async def handle_artifact_file(request: web.Request) -> web.StreamResponse:
        sid = (request.query.get("session") or client.active_session_id or "").strip()
        name = (request.query.get("name") or "").strip()
        as_download = (request.query.get("download") or "").strip().lower() in ("1", "true", "yes")
        if not sid or not name:
            raise web.HTTPBadRequest(text="Missing session or name")
        try:
            if as_download:
                file_path, download_name, mime = client.resolve_artifact_download(sid, name)
            else:
                file_path, mime = client.resolve_artifact_image(sid, name)
                download_name = ""
        except ValueError as exc:
            raise web.HTTPBadRequest(text=str(exc)) from exc
        except FileNotFoundError as exc:
            raise web.HTTPNotFound(text=str(exc)) from exc
        headers = {
            "Content-Type": mime,
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        }
        if as_download and download_name:
            headers["Content-Disposition"] = f'attachment; filename="{download_name}"'
        return web.FileResponse(path=file_path, headers=headers)

    async def handle_health(_request: web.Request) -> web.Response:
        return web.json_response(
            {
                "ok": True,
                "connected": client.connected,
                "agentInfo": client.agent_info,
                "workingDir": client.cwd,
                "sessionId": client.active_session_id,
                "terminalEnabled": bool(terminal_upstream),
            }
        )

    # ------------------------------------------------------------------
    # Chat WebSocket Endpoint (./ws)
    # ------------------------------------------------------------------

    async def handle_ws(request: web.Request) -> web.WebSocketResponse:
        is_admin = await _request_is_admin(request, app)
        ws = web.WebSocketResponse(heartbeat=25.0, max_msg_size=20 * 1024 * 1024)
        await ws.prepare(request)
        app["websockets"].add(ws)
        if not is_admin:
            app["non_admin_websockets"].add(ws)

        async def _enforce_access_policy() -> None:
            if not _is_non_admin_allowed(settings_mgr):
                for non_admin_ws in list(app["non_admin_websockets"]):
                    if not non_admin_ws.closed:
                        await non_admin_ws.close(code=4003, message=b"Admin access required")

        async def send_json(payload: dict[str, Any]) -> None:
            if not ws.closed:
                try:
                    await ws.send_json(payload)
                except (ConnectionResetError, ConnectionError, RuntimeError):
                    pass

        unsubscribe = client.subscribe(send_json)

        try:
            # Ensure ACP is connected and has an active session on first connect
            if not client.connected:
                try:
                    await client.start()
                except Exception as exc:
                    await send_json({"type": "error", "error": str(exc)})
            if client.connected and not client.active_session_id:
                try:
                    await client.new_session()
                except Exception as exc:
                    await send_json({"type": "error", "error": str(exc)})

            snap = client.snapshot()
            snap["login"] = login_mgr.snapshot()
            await send_json({"type": "state_sync", "state": snap})

            async for msg in ws:
                if msg.type == WSMsgType.TEXT:
                    try:
                        data = json.loads(msg.data)
                    except json.JSONDecodeError:
                        await send_json({"type": "error", "error": "Invalid JSON message"})
                        continue
                    if not isinstance(data, dict):
                        await send_json({"type": "error", "error": "WebSocket payload must be a JSON object"})
                        continue
                    await _dispatch_ws_command(
                        client,
                        login_mgr,
                        broadcast_all,
                        send_json,
                        data,
                        settings_mgr,
                        on_addon_updated=_enforce_access_policy,
                    )
                elif msg.type == WSMsgType.ERROR:
                    logger.warning("WebSocket closed with error: %s", ws.exception())
        finally:
            unsubscribe()
            app["websockets"].discard(ws)
            app["non_admin_websockets"].discard(ws)

        return ws

    # ------------------------------------------------------------------
    # Reverse Proxy for Optional Terminal Tab (./terminal -> 127.0.0.1:7682)
    # ------------------------------------------------------------------

    async def handle_terminal_proxy(request: web.Request) -> web.StreamResponse:
        if not terminal_upstream:
            return web.Response(
                status=404,
                content_type="text/html",
                text=(
                    "<html><body style='font-family:system-ui;background:#0f1419;color:#e6edf3;padding:24px'>"
                    "<h3>Terminal tab is disabled</h3>"
                    "<p>Enable <code>enable_terminal_tab</code> in the add-on configuration to use it.</p></body></html>"
                ),
            )
        http_client: aiohttp.ClientSession = app["http_client"]
        tail = request.match_info.get("tail", "")
        target_path = f"/{tail}" if tail else "/"
        if request.query_string:
            target_path = f"{target_path}?{request.query_string}"
        target_url = f"{terminal_upstream}{target_path}"

        # WebSocket upgrade (ttyd uses subprotocol "tty")
        if request.headers.get("Upgrade", "").lower() == "websocket":
            requested_protos = [
                p.strip()
                for p in request.headers.get("Sec-WebSocket-Protocol", "").split(",")
                if p.strip()
            ]
            protocols = tuple(requested_protos) if requested_protos else ("tty",)
            client_ws = web.WebSocketResponse(protocols=protocols, heartbeat=25.0)
            await client_ws.prepare(request)

            ws_url = target_url.replace("http://", "ws://", 1).replace("https://", "wss://", 1)
            try:
                async with http_client.ws_connect(ws_url, protocols=protocols) as upstream_ws:
                    async def _client_to_upstream() -> None:
                        async for m in client_ws:
                            if m.type == WSMsgType.BINARY:
                                await upstream_ws.send_bytes(m.data)
                            elif m.type == WSMsgType.TEXT:
                                await upstream_ws.send_str(m.data)
                            elif m.type == WSMsgType.CLOSE:
                                await upstream_ws.close()
                                break

                    async def _upstream_to_client() -> None:
                        async for m in upstream_ws:
                            if m.type == WSMsgType.BINARY:
                                await client_ws.send_bytes(m.data)
                            elif m.type == WSMsgType.TEXT:
                                await client_ws.send_str(m.data)
                            elif m.type == WSMsgType.CLOSE:
                                await client_ws.close()
                                break

                    t1 = asyncio.create_task(_client_to_upstream())
                    t2 = asyncio.create_task(_upstream_to_client())
                    _, pending = await asyncio.wait({t1, t2}, return_when=asyncio.FIRST_COMPLETED)
                    for task in pending:
                        task.cancel()
            except Exception as exc:
                logger.warning("Terminal WebSocket proxy failed: %s", exc)
                if not client_ws.closed:
                    await client_ws.close(code=1011, message=b"Terminal unavailable")
            return client_ws

        # Standard HTTP request to ttyd
        try:
            body = await request.read()
            fwd_headers = {
                k: v
                for k, v in request.headers.items()
                if k.lower() not in ("host", "connection", "accept-encoding", "content-length")
            }
            async with http_client.request(
                request.method,
                target_url,
                headers=fwd_headers,
                data=body or None,
                allow_redirects=False,
            ) as resp:
                raw = await resp.read()
                resp_headers = {
                    k: v
                    for k, v in resp.headers.items()
                    if k.lower() not in ("content-encoding", "transfer-encoding", "content-length", "connection")
                }
                return web.Response(status=resp.status, body=raw, headers=resp_headers)
        except Exception as exc:
            logger.warning("Terminal HTTP proxy error: %s", exc)
            return web.Response(
                status=503,
                content_type="text/html",
                text=(
                    "<html><body style='font-family:system-ui;background:#0f1419;color:#e6edf3;padding:24px'>"
                    "<h3>Terminal is starting up…</h3>"
                    "<p>Wait a moment and tap Reload Terminal.</p></body></html>"
                ),
            )

    app.router.add_get("/", handle_index)
    app.router.add_get("/api/health", handle_health)
    app.router.add_get("/api/artifact-file", handle_artifact_file)
    app.router.add_get("/ws", handle_ws)
    app.router.add_static("/static", STATIC_DIR, show_index=False)
    app.router.add_route("*", "/terminal", handle_terminal_proxy)
    app.router.add_route("*", "/terminal/{tail:.*}", handle_terminal_proxy)

    return app


async def _dispatch_ws_command(
    client: ACPClient,
    login_mgr: LoginManager,
    broadcast_all: Any,
    send_json: Any,
    data: dict[str, Any],
    settings_mgr: SettingsManager | None = None,
    on_addon_updated: Any = None,
) -> None:
    cmd = data.get("type")
    try:
        if cmd in ("settings_get", "settings_update", "settings_action"):
            if settings_mgr is None:
                await send_json({"type": "error", "error": "Settings are not available"})
                return
            await _handle_settings_command(
                settings_mgr, send_json, cmd, data, on_addon_updated=on_addon_updated
            )
            return
        if cmd == "sync":
            snap = client.snapshot()
            snap["login"] = login_mgr.snapshot()
            await send_json({"type": "state_sync", "state": snap})
        elif cmd == "start_login":
            asyncio.create_task(login_mgr.start(broadcast_all), name="ws-start-login")
        elif cmd == "submit_login_code":
            async def _on_login_success() -> None:
                client.auth_required = False
                await client.restart()
                await client.new_session()

            asyncio.create_task(
                login_mgr.submit_code(
                    str(data.get("code") or ""),
                    broadcast_all,
                    on_success=_on_login_success,
                ),
                name="ws-submit-login-code",
            )
        elif cmd == "cancel_login":
            await login_mgr.cancel(broadcast_all)
        elif cmd == "list_sessions":
            sessions = await client.list_sessions()
            await send_json({"type": "sessions_list", "sessions": sessions})
        elif cmd == "new_session":
            await client.new_session(mode_id=data.get("modeId"))
        elif cmd == "load_session":
            sid = data.get("sessionId")
            if not sid:
                await send_json({"type": "error", "error": "Missing sessionId"})
                return
            await client.load_session(sid, title=data.get("title"))
        elif cmd == "delete_session":
            sid = str(data.get("sessionId") or "").strip()
            if not sid:
                await send_json({"type": "error", "error": "Missing sessionId"})
                return
            sessions = await client.delete_session(sid)
            await send_json({"type": "session_deleted", "sessionId": sid, "sessions": sessions})
        elif cmd == "pin_session":
            sid = str(data.get("sessionId") or "").strip()
            if not sid:
                await send_json({"type": "error", "error": "Missing sessionId"})
                return
            pinned = bool(data.get("pinned", True))
            sessions = await client.pin_session(sid, pinned=pinned)
            await send_json({"type": "session_pinned", "sessionId": sid, "pinned": pinned, "sessions": sessions})
        elif cmd == "rename_session":
            sid = str(data.get("sessionId") or "").strip()
            if not sid:
                await send_json({"type": "error", "error": "Missing sessionId"})
                return
            new_title = str(data.get("title") or "")
            sessions = await client.rename_session(sid, title=new_title)
            await send_json({"type": "session_renamed", "sessionId": sid, "title": new_title.strip(), "sessions": sessions})
        elif cmd == "load_older_history":
            before_offset = int(data.get("beforeOffset") or 0)
            page = client.get_older_history(before_offset)
            await send_json({"type": "older_history", **page})
        elif cmd == "run_local_command":
            sub = str(data.get("command") or "").strip().lower()
            if not sub:
                await send_json({"type": "error", "error": "Missing command"})
                return
            result = await client.run_cli_info(sub)
            await send_json({"type": "local_command_result", **result})
        elif cmd == "list_artifacts":
            sid = str(data.get("sessionId") or "").strip() or None
            result = client.list_artifacts(session_id=sid)
            await send_json({"type": "artifacts_list", **result})
        elif cmd == "get_artifact":
            name = str(data.get("name") or "").strip()
            if not name:
                await send_json({"type": "error", "error": "Missing artifact name"})
                return
            sid = str(data.get("sessionId") or "").strip() or None
            result = client.read_artifact(name=name, session_id=sid)
            await send_json({"type": "artifact_content", "artifact": result})
        elif cmd == "prompt":
            res = await client.send_prompt(
                text=str(data.get("text") or ""),
                images=data.get("images") or [],
            )
            if res.get("queued"):
                await send_json({"type": "prompt_queued", "id": res.get("id")})
        elif cmd == "remove_queued_prompt":
            await client.remove_queued_prompt(item_id=data.get("id"))
        elif cmd == "cancel":
            await client.cancel_turn()
        elif cmd == "permission_response":
            ok = await client.respond_permission(
                request_id=str(data.get("requestId") or ""),
                option_id=data.get("optionId"),
                cancelled=bool(data.get("cancelled", False)),
            )
            if not ok:
                await send_json({"type": "error", "error": "Permission request already resolved or expired"})
        elif cmd == "set_mode":
            await client.set_mode(str(data.get("modeId") or "default"))
        elif cmd == "set_config":
            await client.set_config_option(
                config_id=str(data.get("configId") or ""),
                value=str(data.get("value") or ""),
            )
        elif cmd == "restart_acp":
            await client.restart()
            await client.new_session()
        else:
            await send_json({"type": "error", "error": f"Unknown command: {cmd}"})
    except Exception as exc:
        logger.warning("WS command %s error: %s", cmd, exc)
        await send_json({"type": "error", "error": str(exc)})


async def _handle_settings_command(
    mgr: SettingsManager,
    send_json: Any,
    cmd: str,
    data: dict[str, Any],
    on_addon_updated: Any = None,
) -> None:
    """Settings screen commands. Results always end with a fresh `settings_state`."""
    message = ""
    ok = True
    try:
        if cmd == "settings_update":
            scope = data.get("scope")
            patch = data.get("patch") or {}
            if scope == "agy":
                mgr.update_agy_settings(patch)
                if list(patch.keys()) == ["model"]:
                    message = "Saved default model. New chats will use it automatically."
                else:
                    message = "Saved to settings.json. Restart agy to apply."
            elif scope == "addon":
                await mgr.update_addon_options(patch)
                if on_addon_updated is not None:
                    await on_addon_updated()
                if list(patch.keys()) == ["allow_non_admin_users"]:
                    message = "Saved and applied."
                else:
                    message = "Saved. Restart the add-on to apply."
            else:
                raise SettingsError(f"Unknown settings scope: {scope}")
        elif cmd == "settings_action":
            message = await mgr.run_action(str(data.get("action") or ""), data.get("args") or {})
    except SettingsError as exc:
        ok = False
        message = str(exc)
    if cmd != "settings_get":
        await send_json(
            {
                "type": "settings_result",
                "ok": ok,
                "message": message,
                "requestId": data.get("requestId"),
                "action": data.get("action") or data.get("scope"),
            }
        )
    await send_json({"type": "settings_state", "settings": await mgr.snapshot()})


def main() -> None:
    port = int(os.environ.get("PORT", "7681"))
    host = os.environ.get("HOST", "0.0.0.0")
    logger.info("Starting Antigravity Mobile web server on %s:%s", host, port)
    web.run_app(create_app(), host=host, port=port, access_log=None)


if __name__ == "__main__":
    main()
