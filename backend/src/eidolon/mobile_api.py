"""Mobile companion pairing, device management, and connection diagnostics.

Desktop users who are already signed in can generate a short-lived one-time pairing code
(`POST /api/mobile/pair/start`). The Android companion app redeems that code
(`POST /api/mobile/pair/redeem`) for a regular 30-day renewing session token backed by a
`mobile_devices` record, and authenticates subsequent requests with `Authorization: Bearer`.
"""

import json
import os
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel, Field

from eidolon.assembly import Backend
from eidolon.config import event_names_path_from_env
from eidolon.sessions import SignedIn, UserId, bearer_token

PAIR_CODE_TTL = timedelta(minutes=5)
"""How long a generated pairing code stays redeemable."""

PAIR_CODE_LENGTH = 6
"""Six human-readable characters excluding ambiguous 0/O/1/I."""

PAIR_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
MAX_ACTIVE_CODES_PER_USER = 3

REDEEM_FAIL_WINDOW = timedelta(minutes=5)
REDEEM_MAX_FAILS = 10
"""Rate limit for failed pairing code attempts per client address."""


@dataclass(frozen=True)
class _PendingCode:
    code: str
    user_id: str
    expires_at: datetime


class RedeemInput(BaseModel):
    code: str = Field(min_length=1, max_length=32)
    device_name: str = Field(default="Android 手机", min_length=1, max_length=80)


def host_addresses_path() -> Path:
    """Where `start.bat` writes detected Windows LAN / virtual-LAN candidate URLs."""
    configured = os.environ.get("EIDOLON_HOST_ADDRESSES_PATH", "").strip()
    if configured:
        return Path(configured)
    return event_names_path_from_env().parent / "host-addresses.json"


def read_host_candidates(path: Path | None = None) -> list[dict[str, str]]:
    """Read optional host address candidates (`[{label, url, kind}]`); empty when absent or invalid."""
    target = path or host_addresses_path()
    try:
        raw = json.loads(target.read_text(encoding="utf-8-sig"))
    except (OSError, json.JSONDecodeError):
        return []
    if not isinstance(raw, list):
        return []
    candidates: list[dict[str, str]] = []
    seen: set[str] = set()
    for item in raw:
        if not isinstance(item, dict):
            continue
        url = str(item.get("url") or "").strip().rstrip("/")
        label = str(item.get("label") or "").strip()
        kind = str(item.get("kind") or "lan").strip()
        if not url or not label or url in seen:
            continue
        if not (url.startswith("http://") or url.startswith("https://")):
            continue
        if kind not in {"vpn", "lan", "custom"}:
            kind = "lan"
        seen.add(url)
        candidates.append({"label": label, "url": url, "kind": kind})
    return candidates


def _normalize_code(raw: str) -> str:
    return "".join(ch for ch in raw.upper() if ch.isalnum())


def _generate_code(existing: set[str]) -> str:
    for _ in range(32):
        code = "".join(secrets.choice(PAIR_ALPHABET) for _ in range(PAIR_CODE_LENGTH))
        if code not in existing:
            return code
    raise RuntimeError("无法生成唯一配对码")


def add_mobile_routes(app: FastAPI, backend: Backend) -> None:
    store, clock, settings = backend.store, backend.clock, backend.settings
    pending: dict[str, _PendingCode] = {}
    failed_attempts: list[datetime] = []

    def _prune_codes(now: datetime) -> None:
        expired = [code for code, entry in pending.items() if entry.expires_at <= now]
        for code in expired:
            pending.pop(code, None)

    def _is_rate_limited(now: datetime) -> bool:
        cutoff = now - REDEEM_FAIL_WINDOW
        failed_attempts[:] = [at for at in failed_attempts if at > cutoff]
        return len(failed_attempts) >= REDEEM_MAX_FAILS

    def _record_failure(now: datetime) -> None:
        cutoff = now - REDEEM_FAIL_WINDOW
        failed_attempts[:] = [at for at in failed_attempts if at > cutoff]
        failed_attempts.append(now)
        if len(failed_attempts) >= REDEEM_MAX_FAILS:
            # Burn all active short codes on brute-force threshold so guessing cannot continue.
            pending.clear()

    @app.post("/api/mobile/pair/start")
    async def start_pair(user_id: UserId) -> dict:
        now = clock()
        _prune_codes(now)
        mine = [entry for entry in pending.values() if entry.user_id == user_id]
        if len(mine) >= MAX_ACTIVE_CODES_PER_USER:
            oldest = min(mine, key=lambda entry: entry.expires_at)
            pending.pop(oldest.code, None)
        code = _generate_code(set(pending))
        expires_at = now + PAIR_CODE_TTL
        pending[code] = _PendingCode(code=code, user_id=user_id, expires_at=expires_at)
        return {
            "code": code,
            "expires_at": expires_at.isoformat(),
            "candidates": read_host_candidates(),
        }

    @app.post("/api/mobile/pair/redeem")
    async def redeem_pair(body: RedeemInput) -> dict:
        now = clock()
        if _is_rate_limited(now):
            raise HTTPException(429, "配对尝试次数过多，请稍后再试")

        _prune_codes(now)
        code = _normalize_code(body.code)
        entry = pending.pop(code, None)
        if entry is None or entry.expires_at <= now:
            _record_failure(now)
            raise HTTPException(400, "配对码无效或已过期，请在电脑端重新生成")

        user = await store.get_user(entry.user_id)
        if user.banned_at is not None:
            raise HTTPException(403, "这位用户已被封禁")

        device_name = body.device_name.strip() or "Android 手机"
        token, device = await store.create_mobile_session(user.id, device_name, now)
        return {
            "token": token,
            "device_id": device.id,
            "user": {"id": user.id, "name": user.name},
        }

    @app.post("/api/mobile/logout", status_code=204)
    async def mobile_logout(request: Request) -> None:
        """Allow the mobile companion to end its own Bearer session cleanly on unbind."""
        if (token := bearer_token(request)) is not None:
            await store.end_session(token)

    @app.get("/api/mobile/devices")
    async def list_devices(user_id: UserId) -> list[dict]:
        devices = await store.list_mobile_devices(user_id, clock())
        return [
            {
                "id": d.id,
                "device_name": d.device_name,
                "created_at": d.created_at,
                "last_active_at": d.last_active_at,
            }
            for d in devices
        ]

    @app.delete("/api/mobile/devices/{device_id}", status_code=204)
    async def revoke_device(device_id: str, user_id: UserId) -> None:
        if not await store.revoke_mobile_device(user_id, device_id):
            raise HTTPException(404, "设备不存在")

    @app.get("/api/mobile/ping")
    async def mobile_ping(user: SignedIn) -> dict:
        if user.consented_at is None:
            raise HTTPException(428, "请先阅读并同意隐私政策和使用条款")
        return {
            "ok": True,
            "user_id": user.id,
            "name": user.name,
            "read_aloud": backend.read_aloud.available(),
            "web_search": backend.web is not None,
            "stand_configured": settings.stand_assets_url is not None,
        }
