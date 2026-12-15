"""Send a Home Assistant notification when the agent finishes or needs attention."""

from __future__ import annotations

import json
import logging
import os
import re
from pathlib import Path
from typing import Any, Awaitable, Callable

logger = logging.getLogger("antigravity.notifier")

_SERVICE_RE = re.compile(r"^(?:notify\.)?([a-z0-9_]{1,64})$")

HttpPoster = Callable[[str, dict[str, Any]], Awaitable[tuple[int, Any]]]


def normalize_notify_service(raw: Any) -> str:
    """Return the notify service slug (without `notify.`), or '' when disabled/invalid."""
    match = _SERVICE_RE.match(str(raw or "").strip().lower())
    return match.group(1) if match else ""


class HANotifier:
    """Best-effort call to Home Assistant's ``notify.<service>`` via the Core REST API."""

    def __init__(
        self,
        *,
        options_path: str | Path = "/data/options.json",
        supervisor_url: str = "http://supervisor",
        supervisor_token: str | None = None,
        http_post: HttpPoster | None = None,
    ) -> None:
        self.options_path = Path(options_path)
        self.supervisor_url = supervisor_url.rstrip("/")
        self.supervisor_token = (
            supervisor_token
            if supervisor_token is not None
            else os.environ.get("SUPERVISOR_TOKEN", "").strip()
        )
        self._http_post = http_post or self._default_http_post

    def service_slug(self) -> str:
        try:
            data = json.loads(self.options_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return ""
        if not isinstance(data, dict):
            return ""
        return normalize_notify_service(data.get("notify_service"))

    async def notify(self, title: str, message: str) -> bool:
        slug = self.service_slug()
        if not slug or not self.supervisor_token:
            return False
        try:
            status, body = await self._http_post(
                f"/core/api/services/notify/{slug}",
                {"title": str(title)[:100], "message": str(message)[:300]},
            )
        except Exception as exc:
            logger.debug("Notification to notify.%s failed: %s", slug, exc)
            return False
        if status >= 400:
            logger.debug("Home Assistant refused notification (HTTP %s): %s", status, str(body)[:200])
            return False
        return True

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
