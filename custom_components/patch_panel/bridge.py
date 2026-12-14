"""Local, encrypted, inventory-only webhook transport."""

import asyncio
import base64
import hashlib
import hmac
import time
from collections.abc import Callable
from datetime import datetime

from aiohttp.web import Request, Response
from cryptography.fernet import Fernet, InvalidToken
from homeassistant.components import webhook
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.event import async_call_later

from . import DOMAIN

INVALID_REQUEST = (
    InvalidToken,
    ValueError,
    RecursionError,
    TimeoutError,
    asyncio.IncompleteReadError,
)


def identifier(key: str) -> str:
    # Derive a public routing identifier from the randomly generated machine key.
    return (
        "pp2_" + hmac.digest(base64.urlsafe_b64decode(key), b"patch-panel/v2/route", "sha256").hex()
    )


def fingerprint(key: str) -> str:
    # Keep the short confirmation code independent of public webhook identifiers.
    return hmac.digest(base64.urlsafe_b64decode(key), b"patch-panel/v2/verify", "sha256").hex()[:12]


def listen(
    hass: HomeAssistant, key: str, accept: Callable[[bytes, int], bool]
) -> Callable[[], None]:
    """Use a separate authenticated channel per device. The route is not a credential."""
    route = identifier(key)
    cipher = Fernet(key)
    active = True

    async def receive(hass: HomeAssistant, hook: str, request: Request) -> Response:
        if (
            not request.content_length
            or request.content_length > 16384
            or request.headers.get("Content-Encoding")
            or request.content_type != "application/octet-stream"
        ):
            return Response(status=400)
        try:
            async with asyncio.timeout(5):
                data = await request.content.readexactly(request.content_length)
            raw = cipher.decrypt(data, ttl=120)
            sent = cipher.extract_timestamp(data)
            if not active or sent > time.time() + 5 or not accept(raw, sent):
                return Response(status=409)
        except INVALID_REQUEST:
            return Response(status=400)
        return Response(body=cipher.encrypt(b"accepted:" + hashlib.sha256(data).digest()))

    webhook.async_register(
        hass,
        DOMAIN,
        "Patch Panel inventory",
        route,
        receive,
        local_only=True,
        allowed_methods=["POST"],
    )

    @callback
    def stop() -> None:
        nonlocal active
        active = False
        webhook.async_unregister(hass, route)

    return stop


class Pairing:
    """An in-memory invitation. Only a verified, independent machine key is saved."""

    def __init__(self, hass: HomeAssistant, name: str) -> None:
        self.name = name
        self.code = Fernet.generate_key().decode()
        self.secret = ""
        self.deadline = time.monotonic() + 300
        self.stop = listen(hass, self.code, self.accept)
        self.cancel = async_call_later(hass, 300, self.close)

    def accept(self, raw: bytes, sent: int) -> bool:
        if self.secret or time.monotonic() >= self.deadline or len(raw) != 32:
            return False
        self.secret = base64.urlsafe_b64encode(raw).decode()
        self.stop()
        return True

    @callback
    def close(self, when: datetime | None = None) -> None:
        self.cancel()
        self.stop()
        self.secret = self.code = ""
        self.deadline = 0
