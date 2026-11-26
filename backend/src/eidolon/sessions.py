"""Signing browsers in: sessions kept in the store, held by the browser in a cookie.

The cookie is httpOnly, so no script on the page can read it, and SameSite=Lax, so other
sites' pages cannot make the browser send it with their forms; over HTTPS in production
it is Secure as well. On top of that every request that changes something must come
from the site's own origin (`origin_allowed`). A session lasts `SESSION_LIFETIME` after it
was last used; each renewal renews the cookie too.
"""

from collections.abc import Awaitable, Callable
from typing import TYPE_CHECKING, Annotated
from urllib.parse import urlsplit

from fastapi import Depends, HTTPException, Request, Response
from fastapi.responses import JSONResponse

from eidolon.config import Settings
from eidolon.store import SESSION_LIFETIME, User

if TYPE_CHECKING:
    from eidolon.assembly import Backend

SESSION_COOKIE = "eidolon_session"

_SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
_LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}
_MOBILE_CORS_HEADERS = "Authorization, Content-Type, X-Timezone, If-None-Match"
_MOBILE_CORS_METHODS = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
_MOBILE_CORS_EXPOSE = "Retry-After, ETag, Content-Disposition"
_MOBILE_PAIR_REDEEM_PATH = "/api/mobile/pair/redeem"


def bearer_token(request: Request) -> str | None:
    """The Bearer session token carried in `Authorization`, or None if absent or malformed."""
    raw = request.headers.get("authorization")
    if not raw:
        return None
    scheme, _, rest = raw.partition(" ")
    if scheme.lower() != "bearer":
        return None
    token = rest.strip()
    return token or None


def mobile_cors_origin(origin: str | None) -> str | None:
    """Whether `origin` is a local Capacitor WebView or mobile dev origin allowed for CORS."""
    if not origin:
        return None
    if origin in {"https://localhost", "http://localhost", "capacitor://localhost"}:
        return origin
    parts = urlsplit(origin)
    if parts.scheme in {"http", "https"} and parts.hostname in _LOCAL_HOSTS:
        return origin
    return None


def _apply_mobile_cors(response: Response, origin: str) -> Response:
    response.headers["Access-Control-Allow-Origin"] = origin
    response.headers["Access-Control-Expose-Headers"] = _MOBILE_CORS_EXPOSE
    vary = response.headers.get("Vary")
    if not vary:
        response.headers["Vary"] = "Origin"
    elif "origin" not in {part.strip().lower() for part in vary.split(",")}:
        response.headers["Vary"] = f"{vary}, Origin"
    return response


def set_session_cookie(response: Response, token: str, settings: Settings) -> None:
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=int(SESSION_LIFETIME.total_seconds()),
        path="/",
        httponly=True,
        samesite="lax",
        secure=settings.domain is not None,
    )


def clear_session_cookie(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        SESSION_COOKIE, path="/", httponly=True, samesite="lax", secure=settings.domain is not None
    )


def origin_allowed(origin: str | None, signed_in: bool, settings: Settings) -> bool:
    """Whether a request that changes something may come from `origin`. Browsers always
    say where such a request comes from, so one that carries the session cookie must;
    one without the cookie gets nowhere anyway. In development any page on this machine
    is the site."""
    if origin is None:
        return not signed_in
    if settings.domain is not None:
        return origin == settings.public_origin
    parts = urlsplit(origin)
    return parts.scheme == "http" and parts.hostname in _LOCAL_HOSTS


def session_middleware(
    settings: Settings,
) -> Callable[[Request, Callable[[Request], Awaitable[Response]]], Awaitable[Response]]:
    """Refuses requests that change something from other origins, serves mobile CORS
    preflights for `/api/*`, and renews the cookie of a browser session that was renewed
    while answering the request."""

    async def middleware(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        origin = request.headers.get("origin")
        is_api = request.url.path.startswith("/api/")
        cors_origin = mobile_cors_origin(origin) if is_api else None

        if request.method == "OPTIONS" and cors_origin is not None:
            preflight = Response(status_code=204)
            preflight.headers["Access-Control-Allow-Origin"] = cors_origin
            preflight.headers["Access-Control-Allow-Methods"] = _MOBILE_CORS_METHODS
            preflight.headers["Access-Control-Allow-Headers"] = _MOBILE_CORS_HEADERS
            preflight.headers["Access-Control-Max-Age"] = "86400"
            preflight.headers["Vary"] = "Origin"
            return preflight

        has_bearer = bearer_token(request) is not None
        has_cookie = SESSION_COOKIE in request.cookies
        is_mobile_redeem = (
            request.url.path == _MOBILE_PAIR_REDEEM_PATH
            and not has_cookie
            and cors_origin is not None
        )

        if (
            request.method not in _SAFE_METHODS
            and not has_bearer
            and not is_mobile_redeem
            and not origin_allowed(origin, has_cookie, settings)
        ):
            refused = JSONResponse({"detail": "请求来自其他网站，已拒绝"}, status_code=403)
            return _apply_mobile_cors(refused, cors_origin) if cors_origin else refused

        response = await call_next(request)
        if (token := getattr(request.state, "renewed_session", None)) is not None:
            set_session_cookie(response, token, settings)
        if cors_origin is not None:
            _apply_mobile_cors(response, cors_origin)
        return response

    return middleware


async def session_user(request: Request) -> User | None:
    """The user whose session the request carries (via `Authorization: Bearer` first,
    otherwise the browser cookie); renews the session now and then. Bearer requests ignore
    cookies completely and never emit `Set-Cookie`."""
    backend: "Backend" = request.app.state.backend
    if (token := bearer_token(request)) is not None:
        session = await backend.store.use_session(token, backend.clock())
        return session.user if session is not None else None
    cookie_token = request.cookies.get(SESSION_COOKIE)
    session = await backend.store.use_session(cookie_token, backend.clock()) if cookie_token else None
    if session is None:
        return None
    if session.renewed:
        request.state.renewed_session = cookie_token
    return session.user


async def signed_in_user(request: Request) -> User:
    """The signed-in user; 401 if the browser is not signed in, 403 if the user is banned
    (banning ends their sessions, so only a request under way when it did gets this)."""
    user = await session_user(request)
    if user is None:
        raise HTTPException(401, "请先登录")
    if user.banned_at is not None:
        raise HTTPException(403, "这位用户已被封禁")
    return user


SignedIn = Annotated[User, Depends(signed_in_user)]


CONSENT_REQUIRED = 428
"""The status of every request, save agreeing, signing out and deleting their data, from
a user who has not yet agreed to the privacy policy and terms of use."""


def current_user(user: SignedIn) -> str:
    """The signed-in user's id, once they have agreed to the privacy policy and terms of
    use; until then, `CONSENT_REQUIRED`."""
    if user.consented_at is None:
        raise HTTPException(CONSENT_REQUIRED, "请先阅读并同意隐私政策和使用条款")
    return user.id


UserId = Annotated[str, Depends(current_user)]
