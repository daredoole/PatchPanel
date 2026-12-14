"""Opt-in local enrollment and revocation, independent of action controls."""

import re
import time
from typing import Any

import probatio
from homeassistant.config_entries import (
    ConfigEntry,
    ConfigFlow,
    ConfigFlowResult,
    OptionsFlowWithReload,
)
from homeassistant.core import callback
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers.selector import EntitySelector, EntitySelectorConfig

from . import DOMAIN
from .bridge import Pairing, fingerprint, identifier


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
    invite: Pairing | None = None

    @callback
    def async_remove(self) -> None:
        if self.invite:
            self.invite.close()

    def save(self, machines: dict[str, Any], controls: bool) -> ConfigFlowResult:
        self.hass.config_entries.async_update_entry(self.config_entry, data={"machines": machines})
        return self.async_create_entry(
            data={**self.config_entry.options, "controls": controls, "paired": sorted(machines)}
        )

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        machines = dict(self.config_entry.data.get("machines", {}))
        names = {key: value["name"] for key, value in machines.items()}
        controls = self.config_entry.options.get("controls") is True
        errors: dict[str, str] = {}
        if user_input is not None:
            name = user_input.get("machine", "").strip()
            remove = user_input.get("remove")
            providers = user_input.get("providers", False)
            if (name or remove or providers) and (
                user_input["controls"] != controls or sum(map(bool, [name, remove, providers])) > 1
            ):
                errors["base"] = "separate"
            elif providers:
                return await self.async_step_providers()
            elif remove:
                self.remove_id = remove
                return await self.async_step_revoke()
            elif name:
                if (
                    len(machines) >= 64
                    or not re.fullmatch(r"[\w][\w .-]{0,47}", name)
                    or name.casefold() in {s.casefold() for s in names.values()}
                ):
                    errors["machine"] = "invalid_name"
                else:
                    self.invite = Pairing(self.hass, name)
                    return await self.async_step_pair()
            else:
                return self.async_create_entry(
                    data={**self.config_entry.options, "controls": user_input["controls"]}
                )
        fields: dict[Any, Any] = {
            probatio.Required("controls", default=controls): bool,
            probatio.Optional("machine"): str,
            probatio.Optional("providers"): bool,
        }
        if names:
            fields[probatio.Optional("remove")] = probatio.In(names)
        return self.async_show_form(
            step_id="init", data_schema=probatio.Schema(fields), errors=errors
        )

    async def async_step_providers(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Group HA update entities without granting access to a reporter or bridge."""
        current = self.config_entry.options.get("sources", {})
        errors: dict[str, str] = {}
        if user_input is not None:
            docker = set(user_input.get("docker", []))
            linux = set(user_input.get("linux", []))
            installs = set(user_input.get("installs", []))
            if docker & linux:
                errors["base"] = "overlap"
            elif not installs <= (linux | docker):
                errors["installs"] = "unassigned"
            elif any(
                not re.fullmatch(r"update\.[a-z0-9_]+", entity) or not self.hass.states.get(entity)
                for entity in docker | linux
            ):
                errors["base"] = "missing"
            else:
                sources = {
                    "docker": sorted(docker),
                    "linux": sorted(linux),
                    "installs": sorted(installs),
                }
                return self.async_create_entry(
                    data={**self.config_entry.options, "sources": sources}
                )
        fields = {
            probatio.Optional(
                k, description={"suggested_value": list(current.get(k, []))}
            ): EntitySelector(EntitySelectorConfig(multiple=True, filter={"domain": "update"}))
            for k in ("docker", "linux", "installs")
        }
        return self.async_show_form(
            step_id="providers", data_schema=probatio.Schema(fields), errors=errors
        )

    async def async_step_revoke(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        machines = dict(self.config_entry.data["machines"])
        uid = self.remove_id
        if user_input is None:
            return self.async_show_form(
                step_id="revoke",
                data_schema=probatio.Schema({}),
                description_placeholders={"name": machines[uid]["name"]},
            )
        del machines[uid]
        registry = dr.async_get(self.hass)
        device = registry.async_get_device_by_identifier((DOMAIN, uid), self.config_entry.entry_id)
        if device:
            registry.async_remove_device(device.id)
        return self.save(machines, self.config_entry.options["controls"])

    async def async_step_pair(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        invite = self.invite
        if not invite or time.monotonic() >= invite.deadline:
            return self.async_abort(reason="expired")
        errors: dict[str, str] = {}
        if user_input is not None:
            if not invite.secret:
                errors["base"] = "waiting"
            elif user_input["fingerprint"].strip().lower() != fingerprint(invite.secret):
                errors["fingerprint"] = "mismatch"
            else:
                machines = dict(self.config_entry.data.get("machines", {}))
                if (
                    identifier(invite.secret) in machines
                    or len(machines) >= 64
                    or any(
                        item["name"].casefold() == invite.name.casefold()
                        for item in machines.values()
                    )
                ):
                    return self.async_abort(reason="duplicate")
                machines[identifier(invite.secret)] = {"key": invite.secret, "name": invite.name}
                return self.save(machines, self.config_entry.options["controls"])
        return self.async_show_form(
            step_id="pair",
            description_placeholders={"code": invite.code, "name": invite.name},
            data_schema=probatio.Schema({probatio.Required("fingerprint"): str}),
            errors=errors,
        )
