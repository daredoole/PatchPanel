"""Check the release runtime independently of pytest's pinned HA version."""

import asyncio
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import AsyncMock

from homeassistant.components import frontend
from homeassistant.const import __version__
from homeassistant.core import HomeAssistant

from custom_components.patch_panel import PANEL, async_setup_entry, async_unload_entry
from custom_components.patch_panel.config_flow import form


async def check():
    with TemporaryDirectory(dir=Path.cwd()) as path:
        hass = HomeAssistant(path)
        register = AsyncMock()
        hass.http = SimpleNamespace(async_register_static_paths=register)
        assert form(False)({}) == {"controls": False}
        for option in [False, True, False]:
            entry = SimpleNamespace(data={}, options={"controls": option})
            assert await async_setup_entry(hass, entry)
            panel = hass.data[frontend.DATA_PANELS][PANEL]
            assert panel.require_admin and panel.config["controls"] is option
            assert await async_unload_entry(hass, entry)
            assert not frontend.async_panel_exists(hass, PANEL)
        register.assert_awaited_once()
        await hass.async_block_till_done()
        print(__version__, "panel registry smoke passed")


asyncio.run(check())
