"""Read-only, individually paired inventory sensors. No action entities."""

import json
import re
import time
from datetime import datetime
from typing import Any

from homeassistant.components.sensor import SensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.event import async_call_later

from . import DOMAIN
from .bridge import listen


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    async_add_entities(
        Inventory(uid, item["name"], item["key"]) for uid, item in entry.data["machines"].items()
    )


def valid_advisories(a: Any) -> bool:
    if a is None:
        return True
    return bool(
        isinstance(a, dict)
        and set(a) == {"source", "published", "total", "findings"}
        and a["source"]
        in ("debian/bookworm", "debian/trixie", "ubuntu/jammy", "ubuntu/noble", "ubuntu/resolute")
        and type(a["published"]) is int
        and 0 < a["published"] < 10**10
        and isinstance(a["findings"], list)
        and type(a["total"]) is int
        and 0 <= a["total"] <= 100000
        and len(a["findings"]) == min(8, a["total"])
        and all(
            isinstance(row, list)
            and len(row) == 5
            and all(isinstance(v, str) for v in row)
            and re.fullmatch(r"CVE-[0-9]{4}-[0-9]{4,12}", row[0])
            and re.fullmatch(r"[a-z0-9][a-z0-9+.\-]{0,95}", row[1])
            and all(re.fullmatch(r"[0-9][A-Za-z0-9.+:~\-]{0,121}", v) for v in row[2:4])
            and row[4] in ("critical", "high", "medium", "unknown", "low", "negligible")
            for row in a["findings"]
        )
    )


def valid(d: Any) -> bool:
    if not isinstance(d, dict) or set(d) - {"advisories"} != {
        "os",
        "manager",
        "count",
        "security",
        "reboot",
        "packages",
    }:
        return False
    n, s, p = d["count"], d["security"], d["packages"]
    return bool(
        valid_advisories(d.get("advisories"))
        and isinstance(d["os"], str)
        and re.fullmatch(r"[A-Za-z0-9 ._()+/-]{1,80}", d["os"])
        and d["manager"] in ("apt", "dnf", "pacman", "unsupported")
        and (d["reboot"] is None or type(d["reboot"]) is bool)
        and isinstance(p, list)
        and len(p) <= 50
        and all(
            isinstance(v, str) and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._+:-]{0,119}", v) for v in p
        )
        and (
            (n is None and s is None and not p)
            or (
                type(n) is int
                and 0 <= len(p) <= n <= 100000
                and d["manager"] != "unsupported"
                and (s is None or (type(s) is int and 0 <= s <= n))
            )
        )
    )


class Inventory(SensorEntity):
    _attr_should_poll = False
    _attr_has_entity_name = True
    _attr_name = "Package updates"
    _attr_icon = "mdi:package-variant"

    def __init__(self, uid: str, name: str, key: str) -> None:
        self._attr_unique_id = uid
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, uid)},
            name=name,
            manufacturer="Patch Panel",
            model="Inventory bridge",
        )
        self._machine = name
        self._key = key
        self._last = int(time.time())
        self._attr_extra_state_attributes = {"patch_panel_machine": name}

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(listen(self.hass, self._key, self.receive))
        self._expire = async_call_later(self.hass, 900, self.expire)
        self.async_on_remove(lambda: self._expire())

    @callback
    def expire(self, now: datetime) -> None:
        self._attr_native_value = None
        self._attr_extra_state_attributes = {
            "patch_panel_machine": self._machine,
            "reported": self._last,
            "stale": True,
        }
        self.async_write_ha_state()

    def receive(self, raw: bytes, sent: int) -> bool:
        if sent <= self._last:
            return False
        d = json.loads(raw)
        if not valid(d):
            return False
        self._last = sent
        self._attr_native_value = d["count"]
        self._attr_extra_state_attributes = {
            **d,
            "patch_panel_machine": self._machine,
            "reported": sent,
        }
        self._expire()
        self._expire = async_call_later(self.hass, 900, self.expire)
        self.async_write_ha_state()
        return True
