"""Exercise the real HA config flow, frontend panel registry and static server."""

from unittest.mock import patch

import pytest
from homeassistant.components import frontend
from homeassistant.config_entries import SOURCE_USER, ConfigEntryState
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.exceptions import ConfigEntryError

from custom_components.patch_panel import DOMAIN, PANEL, STATIC, async_setup_entry


async def test_lifecycle(hass, enable_custom_integrations, hass_client):
    flow = hass.config_entries.flow
    start = await flow.async_init(DOMAIN, context={"source": SOURCE_USER})
    assert start["type"] == FlowResultType.FORM
    assert start["data_schema"]({}) == {"controls": False}
    result = await flow.async_configure(start["flow_id"], {})
    assert result["type"] == FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    entry = result["result"]
    assert entry.state == ConfigEntryState.LOADED
    assert not entry.data
    panel = hass.data[frontend.DATA_PANELS][PANEL]
    assert panel.require_admin and not panel.config["controls"]
    assert panel.config["_panel_custom"]["module_url"].startswith(STATIC + "/panel.js")
    with pytest.raises(ConfigEntryError):
        await async_setup_entry(hass, entry)
    assert hass.data[frontend.DATA_PANELS][PANEL] is panel
    duplicate = await flow.async_init(DOMAIN, context={"source": SOURCE_USER})
    assert duplicate["type"] == FlowResultType.ABORT
    options = hass.config_entries.options
    edit = await options.async_init(entry.entry_id)
    assert edit["data_schema"]({}) == {"controls": False}
    with patch.object(hass.http, "async_register_static_paths") as register:
        await options.async_configure(edit["flow_id"], {"controls": True})
        await hass.async_block_till_done()
        register.assert_not_called()
    assert hass.data[frontend.DATA_PANELS][PANEL].config["controls"] is True
    client = await hass_client()
    resp = await client.get(STATIC + "/panel.js")
    assert resp.status == 200
    assert "ha-patch-panel" in await resp.text()
    assert (await client.get(STATIC + "/manifest.json")).status == 404
    assert await hass.config_entries.async_unload(entry.entry_id)
    assert PANEL not in hass.data[frontend.DATA_PANELS]


async def test_provider_selection(hass, enable_custom_integrations):
    flow = hass.config_entries.flow
    start = await flow.async_init(DOMAIN, context={"source": SOURCE_USER})
    entry = (await flow.async_configure(start["flow_id"], {}))["result"]
    await hass.async_block_till_done()
    options = hass.config_entries.options
    hass.states.async_set("update.storage", "on")
    hass.states.async_set("update.office", "off")

    async def select():
        edit = await options.async_init(entry.entry_id)
        return await options.async_configure(
            edit["flow_id"], {"controls": False, "providers": True}
        )

    form = await select()
    assert form["step_id"] == "providers"
    for data, error in (
        ({"docker": ["update.storage"], "linux": ["update.storage"]}, "overlap"),
        ({"installs": ["update.storage"]}, "unassigned"),
        ({"docker": ["update.missing"]}, "missing"),
    ):
        result = await options.async_configure(form["flow_id"], data)
        assert error in result["errors"].values()
    sources = {
        "docker": ["update.storage"],
        "linux": ["update.office"],
        "installs": ["update.storage"],
    }
    await options.async_configure(form["flow_id"], sources)
    await hass.async_block_till_done()
    assert hass.data[frontend.DATA_PANELS][PANEL].config["sources"] == sources
    edit = await options.async_init(entry.entry_id)
    await options.async_configure(edit["flow_id"], {"controls": True})
    await hass.async_block_till_done()
    assert entry.options["sources"] == sources
    edit = await options.async_init(entry.entry_id)
    form = await options.async_configure(edit["flow_id"], {"controls": True, "providers": True})
    assert all(
        k.description["suggested_value"] == sources[str(k)] for k in form["data_schema"].schema
    )
    await options.async_configure(form["flow_id"], {})
    await hass.async_block_till_done()
    assert entry.options["controls"] and not any(entry.options["sources"].values())
