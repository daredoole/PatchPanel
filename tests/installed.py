"""Boot an isolated Home Assistant installation for one phase of installed.sh."""

import asyncio
import json
import logging
import runpy
import socket
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

from aiohttp import ClientSession
from cryptography.fernet import InvalidToken
from homeassistant import bootstrap, loader
from homeassistant.components import frontend
from homeassistant.config_entries import SOURCE_USER, ConfigEntryState
from homeassistant.const import __version__
from homeassistant.core import HomeAssistant

DOMAIN = "patch_panel"
PANEL = "patch-panel"
LOCAL = "127.0.0.1"
REPORT = {"os": "Test OS", "count": 1, "security": None, "reboot": None, "packages": ["example"]}


async def pair(hass, entry, reporter, url, credentials):
    options = hass.config_entries.options
    fid = (await options.async_init(entry.entry_id))["flow_id"]
    invite = await options.async_configure(fid, {"machine": "Test machine"})
    with (
        patch("sys.stdin.isatty", return_value=True),
        patch("getpass.getpass", return_value=invite["description_placeholders"]["code"]),
        patch("builtins.print"),
    ):
        await hass.async_add_executor_job(reporter["pair"], url, credentials)
    key = reporter["load"](credentials)["key"]
    await options.async_configure(fid, {"fingerprint": reporter["fingerprint"](key)})
    await hass.async_block_till_done()
    assert entry.state == ConfigEntryState.LOADED
    assert len(entry.data["machines"]) == 1


async def check_report(hass, reporter, url, credentials, manager):
    saved = reporter["load"](credentials)
    assert saved["address"] == url
    raw = json.dumps({**REPORT, "manager": manager}).encode()
    # Report timestamps must advance beyond startup and the previous report.
    await asyncio.sleep(1.05)
    await hass.async_add_executor_job(reporter["send"], url, saved["key"], raw)
    sensors = [
        s for s in hass.states.async_all("sensor") if s.attributes.get("patch_panel_machine")
    ]
    assert len(sensors) == 1
    assert sensors[0].state == "1" and sensors[0].attributes["manager"] == manager
    assert saved["key"] not in str(sensors[0])


async def revoke_and_repair(hass, entry, reporter, url, credentials):
    """Exercise disconnect, stale reporter rejection, and replacement enrollment."""
    old_key = reporter["load"](credentials)["key"]
    (uid,) = entry.data["machines"]
    options = hass.config_entries.options
    fid = (await options.async_init(entry.entry_id))["flow_id"]
    assert (await options.async_configure(fid, {"remove": uid}))["step_id"] == "revoke"
    await options.async_configure(fid, {})
    await hass.async_block_till_done()
    assert not entry.data["machines"] and entry.options["controls"] is True
    assert not any(s.attributes.get("patch_panel_machine") for s in hass.states.async_all("sensor"))
    raw = json.dumps({**REPORT, "manager": "apt"}).encode()
    try:
        await hass.async_add_executor_job(reporter["send"], url, old_key, raw)
    except ValueError, InvalidToken:
        pass
    else:
        raise AssertionError("Disconnected reporter was acknowledged")
    assert not any(s.attributes.get("patch_panel_machine") for s in hass.states.async_all("sensor"))
    replacement = credentials.with_name("replacement.json")
    await pair(hass, entry, reporter, url, replacement)
    assert uid not in entry.data["machines"] and entry.options["controls"] is True
    await check_report(hass, reporter, url, replacement, "apt")


async def verify_panel(hass, path, version, url):
    package = sys.modules["custom_components.patch_panel"]
    assert Path(package.__file__).is_relative_to(path)
    assert package.VERSION == version
    for admin in (False, True):
        connection = SimpleNamespace(
            user=SimpleNamespace(is_admin=admin), send_message=Mock(), hass=hass
        )
        frontend.websocket_get_panels(hass, connection, {"id": 1, "type": "get_panels"})
        panels = connection.send_message.call_args.args[0]["result"]
        assert (PANEL in panels) == admin
    config = panels[PANEL]["config"]
    assert config["controls"] is (path.name == "opted-in") and not config.get("sources")
    module = config["_panel_custom"]["module_url"]
    assert module == f"/patch_panel_static/panel.js?v={version}"
    async with (
        ClientSession() as client,
        client.get(url + module, allow_redirects=False) as response,
    ):
        assert response.status == 200
        assert (
            await response.read()
            == (path / "custom_components/patch_panel/frontend/panel.js").read_bytes()
        )
        workspace = path / "custom_components/patch_panel/frontend/workspace.js"
        if workspace.exists():
            async with client.get(
                url + "/patch_panel_static/workspace.js?v=" + version,
                allow_redirects=False,
            ) as asset:
                assert asset.status == 200
                assert await asset.read() == workspace.read_bytes()


async def check(phase, version, mode=None):
    scratch = Path.cwd()
    assert sys.flags.isolated and scratch == Path.home() and scratch.name.startswith(".installed.")
    assert phase in ("clean", "baseline", "upgrade", "retain", "rollback", "recover")
    fresh = phase in ("clean", "baseline")
    assert mode in (None, "opted-in")
    opted_in = mode == "opted-in"
    path = scratch / ("opted-in" if opted_in else "clean" if phase == "clean" else "upgrade")
    credentials = path / "reporter.json"
    port_file = path / "test-port"
    if not fresh:
        port = int(port_file.read_text())
    else:
        with socket.socket() as sock:
            sock.bind((LOCAL, 0))
            port = sock.getsockname()[1]
        port_file.write_text(str(port))
    url = f"http://{LOCAL}:{port}"
    new = runpy.run_path(str(scratch / "reporter.py"))
    old = runpy.run_path(str(path / "bridge/patch_panel.py")) if phase != "clean" else None
    hass = HomeAssistant(str(path))
    loader.async_setup(hass)
    hass.config.skip_pip = True
    settings = {
        "homeassistant": {
            "name": "Release test",
            "latitude": 0.0,
            "longitude": 0.0,
            "elevation": 0,
            "time_zone": "UTC",
            "unit_system": "metric",
            "country": "US",
        },
        "frontend": {},
        "http": {"server_host": [LOCAL], "server_port": port},
    }
    try:
        with patch.object(
            bootstrap,
            "DEFAULT_INTEGRATIONS",
            {
                "frontend",
                "logger",
                "network",
                "update",
                "input_button",
                "input_text",
                *({"marketplace"} if __version__.startswith("2026.12.") else set()),
                "brands",
            },
        ):
            assert await bootstrap.async_from_config_dict(settings, hass)
        assert not hass.config.recovery_mode and "frontend" in hass.config.components
        entries = hass.config_entries
        if fresh:
            assert not entries.async_entries(DOMAIN)
            start = await entries.flow.async_init(DOMAIN, context={"source": SOURCE_USER})
            assert start["data_schema"]({}) == {"controls": False}
            await entries.flow.async_configure(
                start["flow_id"], {"controls": True} if opted_in else {}
            )
            await hass.async_block_till_done()
        (entry,) = entries.async_entries(DOMAIN)
        assert entry.state == ConfigEntryState.LOADED
        await verify_panel(hass, path, version, url)
        if fresh:
            await pair(hass, entry, old or new, url, credentials)
        if old:
            await check_report(hass, old, url, credentials, "apt")
        if phase != "baseline":
            assert await entries.async_reload(entry.entry_id)
            await check_report(hass, new, url, credentials, "pacman")
        if phase == "recover":
            await verify_panel(hass, path, version, url)
            await revoke_and_repair(hass, entry, new, url, credentials)
        if phase in ("clean", "upgrade", "recover"):
            await entries.async_remove(entry.entry_id)
            await hass.async_block_till_done()
            assert not entries.async_entries(DOMAIN)
            assert not frontend.async_panel_exists(hass, PANEL)
            assert not any(
                s.attributes.get("patch_panel_machine") for s in hass.states.async_all("sensor")
            )
        print("Installed package passed", __version__, phase, version)
    finally:
        await hass.async_stop(force=True)


if __name__ == "__main__":
    logging.basicConfig(level=logging.ERROR)
    asyncio.run(check(*sys.argv[1:]))
