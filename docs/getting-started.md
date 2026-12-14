# Getting started

Patch Panel adds a page to the Home Assistant admin sidebar. Start with the updates that Home Assistant already knows about. You can connect a fleet bridge later.

## Before you install

Use Home Assistant Core **2026.10.4 or later** and an administrator account. Back up your configuration before installing a custom integration. For this beta, use the manual installation path below.

## Install the beta ZIP

1. Find the **manual installation archive** `patch_panel-0.1.0b1.zip` and its matching `SHA256SUMS`. The source archive also includes development files and has a different directory structure.
2. Compare the ZIP’s SHA-256 digest with the line for that exact filename. On Linux, run `sha256sum patch_panel-0.1.0b1.zip` in the download folder. If the digest differs, stop and obtain a fresh copy from the maintainer.
3. Open the directory that contains Home Assistant’s `configuration.yaml`. If a `custom_components/patch_panel` folder already exists, back it up first.
4. Extract the ZIP **beside** `configuration.yaml`. The ZIP already contains `custom_components`. Check that the directory has only one level with that name.
5. Plan for a brief interruption and follow Home Assistant’s restart prompt when ready. A browser reload alone cannot load newly installed Python code.

```text
config/
├── configuration.yaml
└── custom_components/
    └── patch_panel/
        ├── manifest.json
        ├── __init__.py
        ├── config_flow.py
        ├── brand/
        ├── frontend/
        ├── strings.json
        └── translations/
```

## Install through Marketplace after publication

Once the [public repository](https://github.com/daredoole/PatchPanel) is available, open **Settings → Marketplace** on a supported installation. If the project is absent from the catalog, add the repository URL as a custom integration. Install Patch Panel and follow any restart prompt. Choose one installation method to avoid overwriting a managed copy.

## Add Patch Panel

1. Open **Settings → Devices & services → Add integration** and search for **Patch Panel**.
2. Leave **Allow owner requests to my existing fleet bridge** unchecked. The regular update list needs no bridge permissions.
3. Finish setup and open **Patch Panel** in the sidebar. Its path is `/patch-panel`. There is one integration entry per Home Assistant instance.

![Light mode showing two native Home Assistant update entities with Review buttons](images/first-run.png)

## Review your first update

The example shows a weather station on version 1.9 with version 2.0 available. Select **Review** to open that integration’s own update dialog. Check its release notes, backup options and restart requirements before proceeding. The provider determines which actions are available.

- **Show all** includes entities that are current, skipped or unavailable. **Available only** restores the shorter list.
- Search matches the device’s display name or its update entity ID. Clear the field to restore the list.
- **Light** and **Dark** change the appearance for this browser. The screenshot uses light mode.

If there are no update entities, the list can be empty even when another machine on the network needs an update. Patch Panel reads Home Assistant state and does not scan your network.

## Connect an existing bridge

A bridge is a separate service that reports machine state to Home Assistant and enforces its own update policy. This package does not provide the service. Verify that your operator supports the [bridge contract](../BRIDGE.md) before enabling requests.

| Access | What to expect |
| --- | --- |
| Administrator without a bridge | Native update list and provider dialogs |
| Administrator with bridge reports | Machine, container and activity reports |
| Home Assistant owner with controls enabled | Requests the bridge explicitly allows for current targets |

Once the bridge publishes its first machine report, verify the machine names and IDs. If they match your inventory, open **Settings → Devices & services → Patch Panel → Configure**. Enable **Allow owner requests to my existing fleet bridge** only if you trust the bridge to validate each request. Try **Machines → Refresh** first. Verify the report time advances before requesting any maintenance.

Continue to [maintenance windows and guest controls](maintenance.md) or [troubleshoot setup](troubleshooting.md).
