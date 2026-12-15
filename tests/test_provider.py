"""Exercise native service payloads against Home Assistant and an inert update entity."""

import pytest
from homeassistant.components.update import UpdateEntity, UpdateEntityFeature
from homeassistant.components.update.const import DATA_COMPONENT
from homeassistant.core import Context
from homeassistant.exceptions import Unauthorized
from homeassistant.setup import async_setup_component


@pytest.mark.parametrize("features", [1, 3, 9, 11])
async def test_native_install(hass, features, hass_read_only_user, hass_owner_user):
    calls = []

    class Example(UpdateEntity):
        _attr_name = "Example"
        _attr_should_poll = False
        _attr_installed_version = "1"
        _attr_latest_version = "2"
        _attr_supported_features = UpdateEntityFeature(features)

        async def async_install(self, version, backup, **kwargs):
            calls.append((version, backup))
            self._attr_installed_version = "2"
            self.async_write_ha_state()

    assert await async_setup_component(hass, "update", {})
    entity = Example()
    await hass.data[DATA_COMPONENT].async_add_entities([entity])
    assert hass.states.get(entity.entity_id).state == "on"
    params = {"entity_id": entity.entity_id}
    if features & 2:
        params["version"] = "2"
    if features & 8:
        params["backup"] = True
    with pytest.raises(Unauthorized):
        await hass.services.async_call(
            "update",
            "install",
            params,
            blocking=True,
            context=Context(user_id=hass_read_only_user.id),
        )
    assert not calls and hass.states.get(entity.entity_id).state == "on"
    await hass.services.async_call(
        "update", "install", params, blocking=True, context=Context(user_id=hass_owner_user.id)
    )
    assert calls == [(params.get("version"), params.get("backup", False))]
    state = hass.states.get(entity.entity_id)
    assert state.state == "off" and state.attributes["installed_version"] == "2"
