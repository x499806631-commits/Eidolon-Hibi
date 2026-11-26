"""Mobile companion pairing, Bearer session auth, CORS preflight, and device revocation."""

import json
from dataclasses import replace
from pathlib import Path

import httpx
import pytest

from eidolon.config import Settings
from eidolon.mobile_api import PAIR_CODE_TTL, REDEEM_MAX_FAILS
from tests.conftest import ClientFactory
from tests.fakes import FakeClock, FakeLLM


def phone_for(desktop: httpx.AsyncClient) -> httpx.AsyncClient:
    """A cookie-free mobile client talking to the same FastAPI app instance as `desktop`."""
    return httpx.AsyncClient(transport=desktop._transport, base_url=desktop.base_url)


async def test_pair_start_redeem_ping_and_revoke_lifecycle(
    make_client: ClientFactory, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    candidates_file = tmp_path / "host-addresses.json"
    candidates_file.write_text(
        json.dumps(
            [
                {"label": "Tailscale", "url": "http://100.88.1.5:3000/", "kind": "vpn"},
                {"label": "WLAN", "url": "http://192.168.1.12:3000", "kind": "lan"},
                {"label": "Bad", "url": "ftp://ignored", "kind": "lan"},
            ]
        ),
        encoding="utf-8",
    )
    monkeypatch.setenv("EIDOLON_HOST_ADDRESSES_PATH", str(candidates_file))

    clock = FakeClock()
    desktop = make_client(FakeLLM(), clock=clock)
    async with phone_for(desktop) as phone:
        started = await desktop.post("/api/mobile/pair/start")
        assert started.status_code == 200
        payload = started.json()
        code = payload["code"]
        assert len(code) == 6
        assert payload["candidates"] == [
            {"label": "Tailscale", "url": "http://100.88.1.5:3000", "kind": "vpn"},
            {"label": "WLAN", "url": "http://192.168.1.12:3000", "kind": "lan"},
        ]

        # Redeem from Capacitor origin without cookie
        redeemed = await phone.post(
            "/api/mobile/pair/redeem",
            json={"code": code.lower(), "device_name": "Xiaomi 14"},
            headers={"Origin": "https://localhost"},
        )
        assert redeemed.status_code == 200
        assert redeemed.headers.get("access-control-allow-origin") == "https://localhost"
        body = redeemed.json()
        token = body["token"]
        device_id = body["device_id"]
        assert body["user"]["name"] == "producer"

        # Pairing code is single-use, and 400 error still carries mobile CORS header
        reused = await phone.post(
            "/api/mobile/pair/redeem",
            json={"code": code, "device_name": "Second Phone"},
            headers={"Origin": "https://localhost"},
        )
        assert reused.status_code == 400
        assert reused.headers.get("access-control-allow-origin") == "https://localhost"

        # Bearer token works across read and write endpoints without cookies, and emits no Set-Cookie
        bearer = {"Authorization": f"Bearer {token}", "Origin": "https://localhost"}
        ping = await phone.get("/api/mobile/ping", headers=bearer)
        assert ping.status_code == 200
        assert ping.json()["ok"] is True
        assert "set-cookie" not in ping.headers

        created = await phone.post(
            "/api/conversations", json={"character_id": "mano"}, headers=bearer
        )
        assert created.status_code == 201
        assert created.headers.get("access-control-allow-origin") == "https://localhost"

        # Desktop lists paired device
        listed = await desktop.get("/api/mobile/devices")
        assert listed.status_code == 200
        devices = listed.json()
        assert len(devices) == 1
        assert devices[0]["id"] == device_id
        assert devices[0]["device_name"] == "Xiaomi 14"

        # Revoking device ends only the mobile session; desktop cookie keeps working
        revoked = await desktop.delete(f"/api/mobile/devices/{device_id}")
        assert revoked.status_code == 204
        assert (await desktop.delete(f"/api/mobile/devices/{device_id}")).status_code == 404
        unauth = await phone.get("/api/mobile/ping", headers=bearer)
        assert unauth.status_code == 401
        assert unauth.headers.get("access-control-allow-origin") == "https://localhost"
        assert (await desktop.get("/api/mobile/devices")).json() == []


async def test_pairing_code_expires_and_rate_limits_failures(make_client: ClientFactory):
    clock = FakeClock()
    desktop = make_client(FakeLLM(), clock=clock)
    async with phone_for(desktop) as phone:
        code = (await desktop.post("/api/mobile/pair/start")).json()["code"]
        clock.advance(seconds=int(PAIR_CODE_TTL.total_seconds()) + 1)
        expired = await phone.post(
            "/api/mobile/pair/redeem",
            json={"code": code, "device_name": "Pixel"},
            headers={"Origin": "https://localhost"},
        )
        assert expired.status_code == 400

        active_code = (await desktop.post("/api/mobile/pair/start")).json()["code"]
        for i in range(REDEEM_MAX_FAILS - 1):
            # Spoofing X-Forwarded-For must NOT bypass global pairing rate limit
            res = await phone.post(
                "/api/mobile/pair/redeem",
                json={"code": "ZZZZZZ", "device_name": "Pixel"},
                headers={"Origin": "https://localhost", "X-Forwarded-For": f"198.51.100.{i}"},
            )
            assert res.status_code == 400

        blocked = await phone.post(
            "/api/mobile/pair/redeem",
            json={"code": active_code, "device_name": "Pixel"},
            headers={"Origin": "https://localhost", "X-Forwarded-For": "203.0.113.99"},
        )
        assert blocked.status_code == 429

        # Even after cooldown window passes, active_code was burned when threshold tripped
        clock.advance(minutes=6)
        burned = await phone.post(
            "/api/mobile/pair/redeem",
            json={"code": active_code, "device_name": "Pixel"},
            headers={"Origin": "https://localhost"},
        )
        assert burned.status_code == 400


async def test_bearer_auth_ignores_cookies_and_keeps_cookie_csrf_intact(
    make_client: ClientFactory, settings: Settings
):
    public = replace(settings, dev_login=False, domain="eidolon.example.com")
    desktop = make_client(FakeLLM(), settings=public)
    desktop.headers["Origin"] = "https://eidolon.example.com"

    # Invalid Bearer must NOT fall back to a valid cookie carried alongside it
    res = await desktop.get(
        "/api/mobile/ping",
        headers={"Authorization": "Bearer invalid-token", "Origin": "https://localhost"},
    )
    assert res.status_code == 401

    # Cookie-based write from https://localhost is STILL blocked by CSRF protection
    csrf = await desktop.post(
        "/api/conversations",
        json={"character_id": "mano"},
        headers={"Origin": "https://localhost"},
    )
    assert csrf.status_code == 403

    # Redeem on public deployment works with Capacitor origin and no cookie
    code = (await desktop.post("/api/mobile/pair/start")).json()["code"]
    async with phone_for(desktop) as phone:
        redeemed = await phone.post(
            "/api/mobile/pair/redeem",
            json={"code": code, "device_name": "OnePlus"},
            headers={"Origin": "capacitor://localhost"},
        )
        assert redeemed.status_code == 200
        token = redeemed.json()["token"]

        # Preflight OPTIONS for Capacitor origin succeeds with CORS headers
        preflight = await phone.options(
            "/api/conversations",
            headers={
                "Origin": "capacitor://localhost",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization, content-type",
            },
        )
        assert preflight.status_code == 204
        assert preflight.headers["access-control-allow-origin"] == "capacitor://localhost"
        assert "Authorization" in preflight.headers["access-control-allow-headers"]

        # Bearer write succeeds from Capacitor origin on public deployment
        ok = await phone.post(
            "/api/conversations",
            json={"character_id": "mano"},
            headers={"Authorization": f"Bearer {token}", "Origin": "capacitor://localhost"},
        )
        assert ok.status_code == 201

        # Mobile self-logout revokes its Bearer token cleanly
        logged_out = await phone.post(
            "/api/mobile/logout",
            headers={"Authorization": f"Bearer {token}", "Origin": "capacitor://localhost"},
        )
        assert logged_out.status_code == 204
        assert (
            await phone.get(
                "/api/mobile/ping",
                headers={"Authorization": f"Bearer {token}", "Origin": "capacitor://localhost"},
            )
        ).status_code == 401


async def test_deleting_user_clears_mobile_devices(make_client: ClientFactory):
    desktop = make_client(FakeLLM())
    async with phone_for(desktop) as phone:
        code = (await desktop.post("/api/mobile/pair/start")).json()["code"]
        token = (
            await phone.post(
                "/api/mobile/pair/redeem",
                json={"code": code, "device_name": "Redmi"},
                headers={"Origin": "https://localhost"},
            )
        ).json()["token"]

        deleted = await desktop.post("/api/account/delete", json={"confirm": True})
        assert deleted.status_code == 204
        assert (
            await phone.get(
                "/api/mobile/ping",
                headers={"Authorization": f"Bearer {token}", "Origin": "https://localhost"},
            )
        ).status_code == 401
