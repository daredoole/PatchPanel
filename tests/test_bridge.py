"""Exercise the standalone reporter against Home Assistant on a loopback test server."""

import asyncio
import base64
import json
import time
from unittest.mock import patch

import pytest
from cryptography.fernet import Fernet
from homeassistant.config_entries import SOURCE_USER
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import device_registry as dr

from bridge import patch_panel as agent
from custom_components.patch_panel import DOMAIN, async_unload_entry
from custom_components.patch_panel.bridge import Pairing, identifier
from custom_components.patch_panel.config_flow import PatchOptions
from custom_components.patch_panel.sensor import Inventory, valid

REPORT = {
    "os": "Debian 13",
    "manager": "apt",
    "count": 1,
    "security": 1,
    "reboot": True,
    "packages": ["sample+1"],
}


async def test_pair_report_revoke(hass, enable_custom_integrations, hass_client_no_auth, tmp_path):
    flow = hass.config_entries.flow
    start = await flow.async_init(DOMAIN, context={"source": SOURCE_USER})
    result = await flow.async_configure(start["flow_id"], {})
    await hass.async_block_till_done()
    entry = result["result"]
    opts = hass.config_entries.options
    edit = await opts.async_init(entry.entry_id)
    fid = edit["flow_id"]
    for values, reason in [
        ({"machine": "new", "controls": True}, "separate"),
        ({"machine": "<bad>"}, "invalid_name"),
    ]:
        assert reason in (await opts.async_configure(fid, values))["errors"].values()
    invite = await opts.async_configure(fid, {"machine": "Lab demo"})
    assert invite["step_id"] == "pair"
    code = invite["description_placeholders"]["code"]
    assert (
        "waiting" in (await opts.async_configure(fid, {"fingerprint": "none"}))["errors"].values()
    )
    client = await hass_client_no_auth()
    url = str(client.make_url("/"))
    path = tmp_path / "client" / "machine.json"
    with patch.object(agent.sys, "stdin") as stdin, patch("getpass.getpass", return_value=code):
        stdin.isatty.return_value = True
        await hass.async_add_executor_job(agent.pair, url, path)
    key = agent.load(path)["key"]
    uid = agent.route(key)
    assert uid == identifier(key)
    assert agent.fingerprint(key) not in uid
    assert (
        "mismatch" in (await opts.async_configure(fid, {"fingerprint": "wrong"}))["errors"].values()
    )
    result = await opts.async_configure(fid, {"fingerprint": agent.fingerprint(key)})
    assert result["type"] == FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    assert entry.options["controls"] is False
    assert code not in repr(entry.data)
    assert key not in repr(entry.options)
    assert dr.async_get(hass).async_get_device_by_identifier((DOMAIN, uid), entry.entry_id)
    route = "/api/webhook/" + uid
    cipher = Fernet(key)

    async def post(data):
        return (await client.post(route, data=data)).status

    assert await post(b"x" * 16385) == 400
    assert await post(b"untrusted") == 400
    now = int(time.time())
    assert await post(cipher.encrypt_at_time(b"{}", now + 25)) == 409
    assert await post(cipher.encrypt_at_time(b"{}", now - 200)) == 400
    assert await post(cipher.encrypt_at_time(b"{}", now + 1)) == 409
    await asyncio.sleep(1.05)
    await hass.async_add_executor_job(agent.send, url, key, json.dumps(REPORT).encode())
    report = next(
        s
        for s in hass.states.async_all("sensor")
        if s.attributes.get("patch_panel_machine") == "Lab demo"
    )
    assert report.state == "1" and report.attributes["reboot"] is True
    assert key not in str(report)
    duplicate = await opts.async_init(entry.entry_id)
    duplicate = await opts.async_configure(duplicate["flow_id"], {"machine": "Another"})
    second = duplicate["description_placeholders"]["code"]
    await hass.async_add_executor_job(agent.send, url, second, base64.urlsafe_b64decode(key))
    assert (
        await opts.async_configure(duplicate["flow_id"], {"fingerprint": agent.fingerprint(key)})
    )["reason"] == "duplicate"
    assert await post(cipher.encrypt_at_time(json.dumps(REPORT).encode(), now)) == 409
    with patch.object(hass.config_entries, "async_unload_platforms", return_value=False):
        assert not await async_unload_entry(hass, entry)
    revoke = await opts.async_init(entry.entry_id)
    revoke = await opts.async_configure(revoke["flow_id"], {"remove": uid})
    assert revoke["step_id"] == "revoke"
    await opts.async_configure(revoke["flow_id"], {})
    await hass.async_block_till_done()
    assert not entry.data["machines"]
    assert not dr.async_get(hass).async_get_device_by_identifier((DOMAIN, uid), entry.entry_id)
    with pytest.raises(agent.FAILURES):
        await hass.async_add_executor_job(agent.send, url, key, json.dumps(REPORT).encode())
    assert await hass.config_entries.async_unload(entry.entry_id)


def test_schema():
    assert valid(REPORT)
    assert not valid([])
    for key, value in [
        ("packages", ["<tag>"]),
        ("count", True),
        ("security", 2),
        ("manager", "shell"),
        ("reboot", 1),
        ("extra", True),
    ]:
        assert not valid({**REPORT, key: value})
    assert valid(
        {**REPORT, "manager": "unsupported", "count": None, "security": None, "packages": []}
    )


async def test_expired(hass):
    pairing = Pairing(hass, "demo")
    assert not pairing.accept(b"bad", 0)
    pairing.close()
    assert not pairing.accept(b"x" * 32, 0)
    options = PatchOptions()
    options.invite = pairing
    assert (await options.async_step_pair())["reason"] == "expired"
    sensor = Inventory("id", "Lab", Fernet.generate_key().decode())
    with patch.object(sensor, "async_write_ha_state") as write:
        sensor.expire(None)
        write.assert_called_once()
        assert sensor.native_value is None
        assert sensor.extra_state_attributes["stale"] is True


async def test_missing_device(hass, enable_custom_integrations):
    start = await hass.config_entries.flow.async_init(DOMAIN, context={"source": SOURCE_USER})
    result = await hass.config_entries.flow.async_configure(start["flow_id"], {})
    await hass.async_block_till_done()
    entry = result["result"]
    hass.config_entries.async_update_entry(entry, data={"machines": {"missing": {"name": "Old"}}})
    opts = hass.config_entries.options
    edit = await opts.async_init(entry.entry_id)
    revoke = await opts.async_configure(edit["flow_id"], {"remove": "missing"})
    await opts.async_configure(revoke["flow_id"], {})
    await hass.async_block_till_done()
    assert not entry.data["machines"]


async def test_isolated_reporters(hass, enable_custom_integrations, hass_client_no_auth, tmp_path):
    """One reporter can be retired without interrupting the other."""
    flow = hass.config_entries.flow
    start = await flow.async_init(DOMAIN, context={"source": SOURCE_USER})
    entry = (await flow.async_configure(start["flow_id"], {}))["result"]
    await hass.async_block_till_done()
    client = await hass_client_no_auth()
    url = str(client.make_url("/"))
    opts = hass.config_entries.options
    keys = {}
    for name in ("First", "Second"):
        fid = (await opts.async_init(entry.entry_id))["flow_id"]
        invite = await opts.async_configure(fid, {"machine": name})
        path = tmp_path / name / "client.json"
        with (
            patch.object(agent.sys, "stdin") as stdin,
            patch("getpass.getpass", return_value=invite["description_placeholders"]["code"]),
        ):
            stdin.isatty.return_value = True
            await hass.async_add_executor_job(agent.pair, url, path)
        keys[name] = agent.load(path)["key"]
        await opts.async_configure(fid, {"fingerprint": agent.fingerprint(keys[name])})
        await hass.async_block_till_done()
    assert keys["First"] != keys["Second"]
    assert await hass.config_entries.async_reload(entry.entry_id)

    def received():
        return {
            s.attributes["patch_panel_machine"]: s.attributes.get("packages")
            for s in hass.states.async_all("sensor")
            if "patch_panel_machine" in s.attributes
        }

    async def report(name, package):
        payload = json.dumps(dict(REPORT, packages=[package])).encode()
        await hass.async_add_executor_job(agent.send, url, keys[name], payload)

    await asyncio.sleep(1.05)
    await report("First", "one")
    await report("Second", "two")
    assert received() == {"First": ["one"], "Second": ["two"]}
    fid = (await opts.async_init(entry.entry_id))["flow_id"]
    await opts.async_configure(fid, {"remove": identifier(keys["First"])})
    await opts.async_configure(fid, {})
    await hass.async_block_till_done()
    assert await hass.config_entries.async_reload(entry.entry_id)
    await asyncio.sleep(1.05)
    await report("Second", "retained")
    assert received() == {"Second": ["retained"]}
    assert list(entry.data["machines"]) == [identifier(keys["Second"])]
    assert not entry.options["controls"]
