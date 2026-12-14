"""An admin panel using only existing HA state and permissions."""

from pathlib import Path

from homeassistant.components import frontend, panel_custom
from homeassistant.components.http.server import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryError

DOMAIN = "patch_panel"
PANEL = "patch-panel"
STATIC = "/patch_panel_static"
VERSION = "0.1.0b1"


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Register the bundled panel. Static paths persist across reloads."""
    if frontend.async_panel_exists(hass, PANEL):
        raise ConfigEntryError("Another panel already uses /patch-panel")
    if not hass.data.get(DOMAIN):
        await hass.http.async_register_static_paths(
            [StaticPathConfig(STATIC, str(Path(__file__).parent / "frontend"), cache_headers=False)]
        )
        hass.data[DOMAIN] = True
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=PANEL,
        webcomponent_name="ha-patch-panel",
        sidebar_title="Patch Panel",
        sidebar_icon="mdi:package-up",
        module_url=f"{STATIC}/panel.js?v={VERSION}",
        require_admin=True,
        embed_iframe=False,
        config={"controls": entry.options.get("controls") is True},
    )
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Remove our panel. HA owns the static route until shutdown."""
    frontend.async_remove_panel(hass, PANEL, warn_if_unknown=False)
    return True
