"""Send Home Assistant notifications when the agent finishes or needs attention."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import time
from pathlib import Path
from typing import Any, Awaitable, Callable

logger = logging.getLogger("antigravity.notifier")

DEFAULT_TITLE = "Antigravity"
TEST_MESSAGE = "Test notification from Antigravity Mobile."
_SERVICE_RE = re.compile(r"^(?:notify\.)?([a-z0-9_]{1,128})$")
_SAFE_SEGMENT_RE = re.compile(r"^[A-Za-z0-9_-]{1,128}$")
_MOBILE_NOTIFICATION_NAME_RE = re.compile(r"(?i)^send (?:a )?notification to\s+")
_PANEL_URL_CACHE_TTL_SEC = 300.0
EVENT_OPTION_KEYS = {
    "finish": "notify_on_finish",
    "failure": "notify_on_failure",
    "attention": "notify_on_attention",
}

HttpPoster = Callable[[str, dict[str, Any]], Awaitable[tuple[int, Any]]]
HttpGetter = Callable[[str], Awaitable[tuple[int, Any]]]


def build_notification_url(panel_url: str, session_id: str | None = None) -> str:
    """Build a safe relative Home Assistant URL for opening the add-on (and optional chat)."""
    base = str(panel_url or "").strip().rstrip("/")
    if not base or not base.startswith("/") or base.startswith("//") or any(ch in base for ch in (" ", "\r", "\n", "\t")):
        return ""
    sid = str(session_id or "").strip()
    if sid and _SAFE_SEGMENT_RE.match(sid) and not base.startswith("/hassio/ingress/"):
        return f"{base}/chat/{sid}"
    return base


def build_notify_payload(
    slug: str,
    title: str,
    message: str,
    *,
    panel_url: str = "",
    session_id: str | None = None,
) -> dict[str, Any]:
    """Build the Home Assistant `notify.<slug>` request payload.

    Companion App deep-link metadata (`clickAction` for Android, `url` for iOS, and
    per-chat `tag`) is attached only for `mobile_app_*` services so strict third-party
    notify integrations never reject unknown `data` keys.
    """
    payload: dict[str, Any] = {"title": str(title)[:100], "message": str(message)[:500]}
    if slug.startswith("mobile_app_"):
        target_url = build_notification_url(panel_url, session_id)
        if target_url:
            data: dict[str, str] = {
                "clickAction": target_url,
                "url": target_url,
            }
            sid = str(session_id or "").strip()
            if sid and _SAFE_SEGMENT_RE.match(sid):
                data["tag"] = f"antigravity-{sid}"
            payload["data"] = data
    return payload


def normalize_notify_service(raw: Any) -> str:
    """Return the notify service slug (without `notify.`), or '' when disabled/invalid."""
    match = _SERVICE_RE.match(str(raw or "").strip().lower())
    return match.group(1) if match else ""


def normalize_notify_services(raw: Any) -> list[str]:
    """Return unique `notify.<slug>` service names from a list of raw values."""
    if not isinstance(raw, list):
        return []
    out: list[str] = []
    for item in raw:
        slug = normalize_notify_service(item)
        if not slug:
            continue
        service = f"notify.{slug}"
        if service not in out:
            out.append(service)
    return out


def _service_display(slug: str, info: Any) -> tuple[str, str]:
    info = info if isinstance(info, dict) else {}
    raw_name = " ".join(str(info.get("name") or "").split())
    description = " ".join(str(info.get("description") or "").split())[:200]
    if slug == "persistent_notification":
        name = "Home Assistant notifications"
    elif slug == "notify":
        name = "All notify services"
    elif slug.startswith("mobile_app_"):
        device_slug = slug[len("mobile_app_") :]
        device = device_slug.replace("_", " ").strip().title() or "Mobile app"
        cleaned = _MOBILE_NOTIFICATION_NAME_RE.sub("", raw_name).strip()
        if cleaned and cleaned.lower() not in {slug.lower(), device_slug.lower(), "notify"}:
            device = cleaned[:80]
        name = f"Mobile app · {device}"
    else:
        name = raw_name or slug.replace("_", " ").strip().title()
    return name[:80], description


def parse_notify_services(payload: Any) -> list[dict[str, str]]:
    """Parse Home Assistant's `/api/services` response into notify targets."""
    entries: dict[str, dict[str, str]] = {}
    if isinstance(payload, dict):
        if isinstance(payload.get("services"), dict):
            domains = [payload]
        else:
            domains = [{"domain": key, "services": value} for key, value in payload.items()]
    else:
        domains = payload if isinstance(payload, list) else []
    for domain in domains:
        if not isinstance(domain, dict) or str(domain.get("domain") or "").lower() != "notify":
            continue
        services = domain.get("services")
        if not isinstance(services, dict):
            continue
        for raw_slug, info in services.items():
            slug = normalize_notify_service(str(raw_slug))
            if not slug:
                continue
            name, description = _service_display(slug, info)
            entries[slug] = {
                "slug": slug,
                "service": f"notify.{slug}",
                "name": name,
                "description": description,
            }

    def sort_key(item: dict[str, str]) -> tuple[int, str, str]:
        slug = item["slug"]
        group = 0 if slug.startswith("mobile_app_") else 2 if slug == "persistent_notification" else 1
        return (group, item["name"].lower(), slug)

    return sorted(entries.values(), key=sort_key)


class HANotifier:
    """Best-effort calls to Home Assistant's ``notify.<service>`` via the Core REST API."""

    def __init__(
        self,
        *,
        options_path: str | Path = "/data/options.json",
        supervisor_url: str = "http://supervisor",
        supervisor_token: str | None = None,
        http_post: HttpPoster | None = None,
        http_get: HttpGetter | None = None,
        panel_url: str | None = None,
    ) -> None:
        self.options_path = Path(options_path)
        self.supervisor_url = supervisor_url.rstrip("/")
        self.supervisor_token = (
            supervisor_token
            if supervisor_token is not None
            else os.environ.get("SUPERVISOR_TOKEN", "").strip()
        )
        self._http_post = http_post or self._default_http_post
        if http_get is not None:
            self._http_get: HttpGetter | None = http_get
        elif http_post is None:
            self._http_get = self._default_http_get
        else:
            # Avoid unexpected live Supervisor lookups when a caller injects a mock http_post.
            self._http_get = None
        self._explicit_panel_url = panel_url
        self._cached_panel_url: str | None = None
        self._cached_panel_url_at: float = 0.0

    def _read_options(self) -> dict[str, Any]:
        try:
            data = json.loads(self.options_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}
        return data if isinstance(data, dict) else {}

    def service_slugs(self) -> list[str]:
        opts = self._read_options()
        slugs: list[str] = []
        for raw in normalize_notify_services(opts.get("notify_services")):
            slug = normalize_notify_service(raw)
            if slug and slug not in slugs:
                slugs.append(slug)
        return slugs

    def service_slug(self) -> str:
        slugs = self.service_slugs()
        return slugs[0] if slugs else ""

    def title(self) -> str:
        title = " ".join(str(self._read_options().get("notify_title") or "").split())
        return title[:100] or DEFAULT_TITLE

    def event_enabled(self, event: str) -> bool:
        key = EVENT_OPTION_KEYS.get(event)
        if not key:
            return True
        value = self._read_options().get(key, True)
        return value if isinstance(value, bool) else True

    def only_when_away(self) -> bool:
        value = self._read_options().get("notify_only_when_away", True)
        return value if isinstance(value, bool) else True

    def should_notify(self, event: str, viewed: bool) -> bool:
        if not self.event_enabled(event):
            return False
        if self.only_when_away() and viewed:
            return False
        return True

    async def resolve_panel_url(self) -> str:
        """Resolve this add-on's Home Assistant panel path via Supervisor `/addons/self/info`."""
        if self._explicit_panel_url is not None:
            return build_notification_url(self._explicit_panel_url)
        now = time.monotonic()
        if self._cached_panel_url is not None and (now - self._cached_panel_url_at) < _PANEL_URL_CACHE_TTL_SEC:
            return self._cached_panel_url
        if self._http_get is None or not self.supervisor_token:
            return ""
        try:
            status, body = await self._http_get("/addons/self/info")
        except Exception as exc:
            logger.debug("Could not resolve add-on panel URL: %s", exc)
            return self._cached_panel_url or ""
        if status != 200 or not isinstance(body, dict):
            return self._cached_panel_url or ""
        info = body.get("data") if isinstance(body.get("data"), dict) else body
        addon_slug = str(info.get("slug") or "").strip()
        if not addon_slug or not _SAFE_SEGMENT_RE.match(addon_slug):
            return ""
        url = f"/{addon_slug}" if info.get("ingress_panel") else f"/hassio/ingress/{addon_slug}"
        self._cached_panel_url = url
        self._cached_panel_url_at = now
        return url

    async def _post_to(
        self,
        slug: str,
        title: str,
        message: str,
        *,
        panel_url: str = "",
        session_id: str | None = None,
    ) -> tuple[bool, str]:
        if not self.supervisor_token:
            return False, "Home Assistant Supervisor token is unavailable"
        payload = build_notify_payload(
            slug,
            title,
            message,
            panel_url=panel_url,
            session_id=session_id,
        )
        try:
            status, body = await self._http_post(
                f"/core/api/services/notify/{slug}",
                payload,
            )
        except Exception as exc:
            logger.warning("Notification to notify.%s failed: %s", slug, exc)
            return False, str(exc)[:200] or "Connection failed"
        if status >= 400:
            detail = body.get("message") if isinstance(body, dict) else str(body or "")[:200]
            logger.warning("Home Assistant refused notification to notify.%s (HTTP %s): %s", slug, status, str(body)[:200])
            return False, f"HTTP {status}" + (f": {detail}" if detail else "")
        return True, ""

    async def notify(self, title: str, message: str, *, session_id: str | None = None) -> bool:
        slugs = self.service_slugs()
        if not slugs or not self.supervisor_token:
            return False
        panel_url = await self.resolve_panel_url() if any(s.startswith("mobile_app_") for s in slugs) else ""
        results = await asyncio.gather(
            *(self._post_to(slug, title, message, panel_url=panel_url, session_id=session_id) for slug in slugs),
            return_exceptions=True,
        )
        return any(isinstance(r, tuple) and r[0] for r in results)

    async def send_test(self) -> dict[str, Any]:
        slugs = self.service_slugs()
        if not slugs:
            return {"ok": False, "message": "Choose at least one notification device first.", "sent": [], "failed": []}
        if not self.supervisor_token:
            return {
                "ok": False,
                "message": "Home Assistant Supervisor token is unavailable; test notifications need the add-on runtime.",
                "sent": [],
                "failed": [],
            }
        title = self.title()
        panel_url = await self.resolve_panel_url() if any(s.startswith("mobile_app_") for s in slugs) else ""
        results = await asyncio.gather(
            *(self._post_to(slug, title, TEST_MESSAGE, panel_url=panel_url) for slug in slugs)
        )
        sent: list[str] = []
        failed: list[dict[str, str]] = []
        for slug, (ok, error) in zip(slugs, results):
            if ok:
                sent.append(slug)
            else:
                failed.append({"slug": slug, "error": error})
        if sent and not failed:
            noun = "device" if len(sent) == 1 else "devices"
            message = f"Test notification sent to {len(sent)} {noun}."
        elif sent:
            first = failed[0]
            message = f"Sent to {len(sent)} of {len(slugs)} devices; notify.{first['slug']} failed ({first['error']})."
        else:
            message = f"Could not send notification: {failed[0]['error'] if failed else 'unknown error'}."
        return {"ok": bool(sent), "message": message, "sent": sent, "failed": failed}

    async def _default_http_get(self, path: str) -> tuple[int, Any]:
        import aiohttp

        headers = {"Authorization": f"Bearer {self.supervisor_token}"}
        timeout = aiohttp.ClientTimeout(total=5, sock_connect=2)
        async with aiohttp.ClientSession(timeout=timeout) as session:
            async with session.get(f"{self.supervisor_url}{path}", headers=headers) as resp:
                try:
                    body = await resp.json(content_type=None)
                except Exception:
                    body = (await resp.text())[:200]
                return resp.status, body

    async def _default_http_post(self, path: str, payload: dict[str, Any]) -> tuple[int, Any]:
        import aiohttp

        headers = {"Authorization": f"Bearer {self.supervisor_token}"}
        timeout = aiohttp.ClientTimeout(total=5)
        async with aiohttp.ClientSession(timeout=timeout) as session:
            async with session.post(f"{self.supervisor_url}{path}", json=payload, headers=headers) as resp:
                try:
                    body = await resp.json(content_type=None)
                except Exception:
                    body = (await resp.text())[:200]
                return resp.status, body
