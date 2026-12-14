"""No credentials, commands, URLs or manual YAML."""

import probatio
from homeassistant.config_entries import (
    ConfigEntry,
    ConfigFlow,
    ConfigFlowResult,
    OptionsFlowWithReload,
)
from homeassistant.core import callback

from . import DOMAIN


def form(controls: bool) -> probatio.Schema:
    return probatio.Schema({probatio.Required("controls", default=controls): bool})


class PatchFlow(ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def async_step_user(
        self, user_input: dict[str, object] | None = None
    ) -> ConfigFlowResult:
        self._async_abort_entries_match()
        if user_input is not None:
            return self.async_create_entry(
                title="Patch Panel",
                data={},
                options={"controls": user_input.get("controls") is True},
            )
        return self.async_show_form(step_id="user", data_schema=form(False))

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlowWithReload:
        return PatchOptions()


class PatchOptions(OptionsFlowWithReload):
    async def async_step_init(
        self, user_input: dict[str, object] | None = None
    ) -> ConfigFlowResult:
        if user_input is not None:
            return self.async_create_entry(data={"controls": user_input.get("controls") is True})
        return self.async_show_form(
            step_id="init", data_schema=form(self.config_entry.options.get("controls") is True)
        )
