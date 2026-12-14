"""Safe conversation artifact discovery, reading, and raster image resolution."""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any

SESSION_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{1,127}$")
ARTIFACT_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$")

ARTIFACT_IMAGE_TYPES: dict[str, str] = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
}

ARTIFACT_TEXT_EXTS: set[str] = {
    ".md", ".markdown", ".txt", ".json", ".yaml", ".yml", ".log", ".csv",
    ".py", ".js", ".ts", ".sh", ".css", ".html", ".xml", ".toml", ".ini",
    ".diff", ".patch",
}

MAX_ARTIFACT_TEXT_BYTES = 256 * 1024
MAX_TRANSCRIPT_BYTES = 16 * 1024 * 1024
_USER_REQUEST_RE = re.compile(r"<USER_REQUEST>\s*(.*?)\s*</USER_REQUEST>", re.DOTALL)


def brain_dir_for_session(session_id: str, env: dict[str, str] | None = None) -> Path:
    sid = (session_id or "").strip()
    if not SESSION_ID_RE.match(sid):
        raise ValueError("Invalid session ID")
    home = ((env or {}).get("HOME") or os.environ.get("HOME") or str(Path.home())).strip()
    return Path(home) / ".gemini" / "antigravity-cli" / "brain" / sid


def read_artifact_metadata(path: Path) -> dict[str, Any]:
    meta_path = path.parent / f"{path.name}.metadata.json"
    if not meta_path.is_file() or meta_path.is_symlink():
        return {}
    try:
        loaded = json.loads(meta_path.read_text(encoding="utf-8"))
        return loaded if isinstance(loaded, dict) else {}
    except Exception:
        return {}


def safe_artifact_path(
    session_id: str,
    name: str,
    env: dict[str, str] | None = None,
) -> tuple[str, Path]:
    sid = (session_id or "").strip()
    clean_name = (name or "").strip()
    if (
        not ARTIFACT_NAME_RE.match(clean_name)
        or ".." in clean_name
        or clean_name.endswith(".metadata.json")
        or ".resolved" in clean_name
    ):
        raise ValueError("Invalid artifact filename")
    brain_dir = brain_dir_for_session(sid, env=env)
    if not brain_dir.is_dir():
        raise FileNotFoundError("No artifacts found for this conversation")
    target = brain_dir / clean_name
    if target.is_symlink() or not target.is_file():
        raise FileNotFoundError(f"Artifact not found: {clean_name}")
    if target.resolve().parent != brain_dir.resolve():
        raise ValueError("Invalid artifact path")
    return sid, target


def list_artifacts(session_id: str, env: dict[str, str] | None = None) -> dict[str, Any]:
    sid = (session_id or "").strip()
    if not sid:
        return {"sessionId": "", "artifacts": []}
    brain_dir = brain_dir_for_session(sid, env=env)
    if not brain_dir.is_dir():
        return {"sessionId": sid, "artifacts": []}

    brain_resolved = brain_dir.resolve()
    items: list[dict[str, Any]] = []
    for entry in brain_dir.iterdir():
        name = entry.name
        if (
            name.startswith(".")
            or name.endswith(".metadata.json")
            or ".resolved" in name
            or ".." in name
            or not ARTIFACT_NAME_RE.match(name)
            or entry.is_symlink()
            or not entry.is_file()
        ):
            continue
        try:
            if entry.resolve().parent != brain_resolved:
                continue
            st = entry.stat()
        except OSError:
            continue

        ext = entry.suffix.lower()
        if ext in ARTIFACT_IMAGE_TYPES:
            kind = "image"
        elif ext in (".md", ".markdown"):
            kind = "markdown"
        elif ext in ARTIFACT_TEXT_EXTS:
            kind = "text"
        else:
            continue

        meta = read_artifact_metadata(entry)
        items.append(
            {
                "name": name,
                "kind": kind,
                "size": st.st_size,
                "mtime": st.st_mtime,
                "updatedAt": str(meta.get("updatedAt") or ""),
                "summary": str(meta.get("summary") or "")[:400],
                "requestFeedback": bool(meta.get("requestFeedback", False)),
                "userFacing": bool(meta.get("userFacing", True)),
            }
        )

    items.sort(key=lambda x: (-float(x.get("mtime") or 0), x["name"]))
    return {"sessionId": sid, "artifacts": items}


def read_artifact(
    session_id: str,
    name: str,
    env: dict[str, str] | None = None,
) -> dict[str, Any]:
    sid, target = safe_artifact_path(session_id, name, env=env)
    st = target.stat()
    ext = target.suffix.lower()
    meta = read_artifact_metadata(target)
    base_info: dict[str, Any] = {
        "sessionId": sid,
        "name": target.name,
        "size": st.st_size,
        "mtime": st.st_mtime,
        "updatedAt": str(meta.get("updatedAt") or ""),
        "summary": str(meta.get("summary") or "")[:400],
        "requestFeedback": bool(meta.get("requestFeedback", False)),
        "path": str(target),
    }
    if ext in ARTIFACT_IMAGE_TYPES:
        return {**base_info, "kind": "image", "mimeType": ARTIFACT_IMAGE_TYPES[ext]}
    if ext in ARTIFACT_TEXT_EXTS:
        with target.open("rb") as f:
            raw = f.read(MAX_ARTIFACT_TEXT_BYTES + 1)
        truncated = len(raw) > MAX_ARTIFACT_TEXT_BYTES
        text = raw[:MAX_ARTIFACT_TEXT_BYTES].decode("utf-8", errors="replace")
        kind = "markdown" if ext in (".md", ".markdown") else "text"
        return {**base_info, "kind": kind, "content": text, "truncated": truncated}
    raise ValueError(f"Unsupported artifact file type: {ext or '(none)'}")


def resolve_artifact_image(
    session_id: str,
    name: str,
    env: dict[str, str] | None = None,
) -> tuple[Path, str]:
    _, target = safe_artifact_path(session_id, name, env=env)
    ext = target.suffix.lower()
    mime = ARTIFACT_IMAGE_TYPES.get(ext)
    if not mime:
        raise ValueError("Only raster image artifacts can be served inline")
    return target.resolve(), mime


def _norm_msg_prefix(text: str, limit: int = 80) -> str:
    return " ".join(text.split())[:limit]


def load_transcript_timestamps(
    session_id: str,
    env: dict[str, str] | None = None,
) -> list[tuple[str, str, str]]:
    """Read (role, created_at, text_prefix) entries from agy's transcript.jsonl."""
    try:
        brain_dir = brain_dir_for_session(session_id, env=env)
    except ValueError:
        return []
    transcript = brain_dir / ".system_generated" / "logs" / "transcript.jsonl"
    if not transcript.is_file() or transcript.is_symlink():
        return []
    try:
        resolved_brain = brain_dir.resolve()
        resolved_transcript = transcript.resolve()
        if not resolved_transcript.is_relative_to(resolved_brain):
            return []
    except OSError:
        return []

    entries: list[tuple[str, str, str]] = []
    bytes_read = 0
    try:
        with resolved_transcript.open("r", encoding="utf-8", errors="replace") as f:
            for line in f:
                bytes_read += len(line.encode("utf-8", errors="ignore"))
                if bytes_read > MAX_TRANSCRIPT_BYTES:
                    break
                line = line.strip()
                if not line:
                    continue
                try:
                    obj = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if not isinstance(obj, dict):
                    continue
                ts = obj.get("created_at")
                if not isinstance(ts, str) or not ts.strip():
                    continue
                entry_type = obj.get("type")
                content = obj.get("content")
                if not isinstance(content, str) or not content.strip():
                    continue
                if entry_type == "USER_INPUT":
                    m = _USER_REQUEST_RE.search(content)
                    raw_text = m.group(1) if m else content
                    entries.append(("user", ts.strip(), _norm_msg_prefix(raw_text)))
                elif entry_type == "PLANNER_RESPONSE":
                    entries.append(("assistant", ts.strip(), _norm_msg_prefix(content)))
    except OSError:
        return []
    return entries


def backfill_timeline_timestamps(
    session_id: str,
    timeline: list[dict[str, Any]],
    env: dict[str, str] | None = None,
) -> int:
    """Attach historical created_at timestamps to user/assistant timeline items."""
    if not timeline:
        return 0
    entries = load_transcript_timestamps(session_id, env=env)
    if not entries:
        return 0

    matched = 0
    cursor = 0
    n_entries = len(entries)
    for item in timeline:
        role = item.get("type")
        if role not in ("user", "assistant") or item.get("timestamp"):
            continue
        item_key = _norm_msg_prefix(str(item.get("text") or ""))
        cmp_len = min(len(item_key), 32)
        window_end = min(n_entries, cursor + 40)

        found_idx: int | None = None
        if cmp_len > 0:
            for j in range(cursor, window_end):
                e_role, _, e_key = entries[j]
                if e_role != role:
                    continue
                e_cmp = min(len(e_key), cmp_len)
                if e_cmp > 0 and item_key[:e_cmp] == e_key[:e_cmp]:
                    found_idx = j
                    break
        else:
            # Image-only user message with no text: only match immediate same-role entry
            for j in range(cursor, min(n_entries, cursor + 3)):
                if entries[j][0] == role:
                    found_idx = j
                    break

        if found_idx is not None:
            item["timestamp"] = entries[found_idx][1]
            cursor = found_idx + 1
            matched += 1
    return matched
