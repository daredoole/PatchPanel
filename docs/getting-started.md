# Getting started

Patch Panel adds a page to the Home Assistant admin sidebar. Start with the updates that Home Assistant already knows about. You can connect a fleet bridge later.

## Before you install

Use Home Assistant Core **2026.10.4 or later** and an administrator account. Back up your configuration before installing a custom integration. Choose one installation method. If you already use a package manager for Patch Panel, keep using it to avoid mixing managed and manual files.

## Install through Marketplace

1. As an administrator, open **Settings → Marketplace → Add from link**. Follow the [Marketplace instructions for custom repositories](https://www.home-assistant.io/integrations/marketplace/#custom-repositories) to connect GitHub if prompted.
2. Enter `https://github.com/daredoole/PatchPanel` under **GitHub link**, then choose **Add**. Select **Integration** if asked for the type.
3. Open Patch Panel and show prereleases for this repository. Select [v1.0.0b1](https://github.com/daredoole/PatchPanel/releases/tag/v1.0.0b1). If the only choice is `main` or a commit, use the ZIP below to install this exact beta on a new system. Keep existing Marketplace installations managed by Marketplace.
4. On first install, continue to **Add Patch Panel** once the integration appears. Follow any Home Assistant restart prompt when ready.

**Upgrading an existing entry?** Keep the entry and its pairings. Schedule a brief interruption to restart Home Assistant Core after installing the upgrade. Refresh the browser once Core returns. Verify the installed version, configured providers and bridge setting. The reporter is unchanged from 0.3.0b1.

On an older system with HACS, use [Custom repositories](https://www.hacs.xyz/docs/faq/custom_repositories/) with the same repository and type. Check the [version selection](https://www.hacs.xyz/docs/use/repositories/dashboard/#downloading-a-specific-version-of-a-repository) before downloading.

## Install the beta ZIP

1. Download [patch_panel-1.0.0b1.zip](https://github.com/daredoole/PatchPanel/releases/download/v1.0.0b1/patch_panel-1.0.0b1.zip) and [SHA256SUMS](https://github.com/daredoole/PatchPanel/releases/download/v1.0.0b1/SHA256SUMS). Choose the named installation archive. GitHub’s source archives have a different directory structure.
2. Compare the ZIP’s SHA-256 digest with the line for that exact filename. On Linux, run `sha256sum patch_panel-1.0.0b1.zip` in the download folder. If the digest differs, stop and obtain a fresh copy from the maintainer.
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
        ├── bridge.py
        ├── sensor.py
        ├── brand/
        ├── frontend/
        ├── strings.json
        └── translations/
```

For an additional provenance check, run the following in the download directory with GitHub CLI. The command checks the release workflow and tag for this ZIP. Substitute the reporter filename to check the optional download.

```sh
gh attestation verify patch_panel-1.0.0b1.zip \
  --repo daredoole/PatchPanel \
  --signer-workflow daredoole/PatchPanel/.github/workflows/release.yml \
  --source-ref refs/tags/v1.0.0b1
```

## Add Patch Panel

1. [Open Patch Panel setup](https://my.home-assistant.io/redirect/config_flow_start/?domain=patch_panel) or open **Settings → Devices & services → Add integration** and search for **Patch Panel**. If you upgraded an existing installation, keep your current entry and pairings.
2. Leave **Allow owner requests to my existing fleet bridge** unchecked. The regular update list needs no bridge permissions. Enabling owner requests also makes a separately confirmed Core restart available when the bridge is ready.
3. Finish setup and open **Patch Panel** in the sidebar. Its path is `/patch-panel`. There is one integration entry per Home Assistant instance.

![Light mode showing four native Home Assistant update entities with Review buttons](images/first-run.png)

## Check your setup

Choose **Setup** in the header. The first check runs automatically against the states already in Home Assistant. You can use the update list without a fleet bridge. No network scan, pairing, install or permission change runs when you open Setup.

![Setup with four responding update entities, two recent Linux reports and two protected guests](images/setup.png)

- Search **Sources** by name, entity ID or provider. **Ungrouped** sources still appear in Home Assistant. Check unavailable entities in their original integration.
- **Pairing settings** and **Provider settings** both open the Patch Panel integration. Choose **Configure**, then follow the matching steps below. Direct installs are a separate permission.
- Compare recent reports with paired machines. Check the reporter if it has been silent for 15 minutes. Backup and health counts cover managed guests only and do not guarantee an install will be authorized.
- Use Tab and Shift+Tab to move, Enter to activate and Escape to close dialogs. The Setup page announces count changes. Provider Review and Install buttons include the target in their accessible names. Cancel or Escape returns to the same Install button if it is still available. Setup and the integration configuration forms support Spanish and English. Other tabs remain in English.

## Review your first update

The example shows a weather station on version 1.9 with version 2.0 available. Select **Review** to open that integration’s own update dialog. Check its release notes, backup options and restart requirements before proceeding. The provider determines which actions are available.

- **Show all** includes entities that are current, skipped or unavailable. **Available only** restores the shorter list.
- Search matches the device’s display name or its update entity ID. Clear the field to restore the list.
- **Light** and **Dark** change the appearance for this browser. The screenshot uses light mode.

If there are no update entities, the list can be empty even when another machine on the network needs an update. Patch Panel reads Home Assistant state and does not scan your network.

## Docker and Linux providers

Start with an existing Home Assistant [update entity](https://www.home-assistant.io/integrations/update/). An image sensor or a paired machine can report changes without offering an install action. Patch Panel never connects to the Docker socket.

1. Open **Docker → Configure providers** or **Inventory → Configure providers**. Choose **Configure** on the integration page, check **Configure Docker and Linux update providers**, leave the other fields alone and submit.
2. Select each entity in one group. Docker updates appear under **Docker** and Linux updates under **Inventory**. All remain visible under **Home Assistant**. Recognized Docker platforms and MQTT entities named `update.wud_…` can appear automatically for review.
3. Leave the final field empty to start. Select **Review** and check the provider, target and release notes. Only opt in a trusted provider that will never reboot the machine automatically. Return to the form and select that entity again in the last field. Save. The bridge switch is independent.
4. As the Home Assistant owner, select **Install**. Check the entity ID and version. When supported, Patch Panel requests the exact version and a backup. Otherwise the provider can install its latest version and you may need a separate backup. **Confirm install** calls [update.install](https://www.home-assistant.io/actions/update.install/) for that one entity. The prompt expires after two minutes.
5. Watch the version and progress. Success requires the provider to report the expected installed version and no pending update. Use **Show all** to find completed items. If the result stays unverified, inspect the provider before retrying. The panel never retries automatically.

Remove an entity from the final field to hide its direct install button. Changes apply to this panel. Home Assistant permissions still govern the native dialog and other clients. Recheck selections after replacing or renaming a provider. Maintenance windows do not apply to these manual requests.

## Pair a Linux machine

**Inventory** works independently of guest controls. Use one reporter per Linux machine. Reports contain the OS label, package manager, package count, up to 50 package names and available security and restart information. Home Assistant creates a device and a package sensor. Other users with sensor access may see this information.

1. On the Linux machine, use a regular account with Python 3.11+ and the distribution’s maintained `python3-cryptography` package. Download [patch_panel_reporter.py](https://github.com/daredoole/PatchPanel/releases/download/v1.0.0b1/patch_panel_reporter.py) and [SHA256SUMS](https://github.com/daredoole/PatchPanel/releases/download/v1.0.0b1/SHA256SUMS) for this beta. Compare `sha256sum patch_panel_reporter.py` with its entry in the checksums. From a source checkout use `bridge/patch_panel.py` in place of the release filename.
2. Run `python3 -I patch_panel_reporter.py check` to preview what the reporter will send. This command stays local.
3. In Patch Panel open **Inventory → Configure pairing**. On the integration page choose **Configure**. Enter a unique machine name, leave the controls switch unchanged and submit. Keep the invitation private. It expires in five minutes.
4. Run the following command, replacing the example origin with the local address of your Home Assistant instance. Prefer HTTPS with a trusted certificate. Use a trusted local connection for the Home Assistant session. If your LAN resolves the standard Home Assistant hostname, you can omit the address to use `http://homeassistant.local:8123`. The pairing request and inventory are encrypted in either case.

```sh
python3 -I patch_panel_reporter.py pair https://ha.example.net
```

5. Paste the invitation at the hidden prompt. In Home Assistant enter the 12-character verification code printed on the intended machine and submit. Cancel and start over if the code differs.
6. Run `python3 -I patch_panel_reporter.py run` under the same account. This runs in the foreground. For a single check use `once`. For persistent reports, use your normal service supervisor to run the foreground command as that unprivileged account with an absolute script path. A [user service example](https://github.com/daredoole/PatchPanel/blob/main/bridge/README.md) is available.

![Read-only inventory showing an APT host, a DNF5 host and a delayed report](images/inventory.png)

Expect a report every five minutes. The panel flags missing reports after 15 minutes. Each check uses the machine’s existing package cache. APT reports a simulated standard upgrade, counts packages from security repositories and checks the restart flag. DNF4, DNF5 and pacman use cached repositories and leave security and restart status unknown. Unsupported managers and failed checks have no numeric package count. The reporter cannot refresh indexes, install packages or restart machines.

To disconnect, stop the reporter, open **Configure**, choose **Disconnect an existing machine** and confirm. This revokes the receiver and removes the device. Delete the local credential file when retiring the machine. To replace an existing local pairing after disconnecting, run `pair --replace` with the address and a fresh invitation.

## Connect an existing bridge

A bridge is a separate service that reports machine state to Home Assistant and enforces its own update policy. This package does not provide the service. Verify that your operator supports the [bridge contract](../BRIDGE.md) before enabling requests.

| Access | What to expect |
| --- | --- |
| Administrator without a bridge | Native update list and provider dialogs |
| Owner with selected install providers | Confirm individual supported updates |
| Administrator with bridge reports | Machine, container and activity reports |
| Home Assistant owner with controls enabled | Requests the bridge explicitly allows for current targets, plus a separately confirmed Core restart |

Once the bridge publishes its first machine report, verify the machine names and IDs. If they match your inventory, open **Settings → Devices & services → Patch Panel → Configure**. Enable **Allow owner requests to my existing fleet bridge** only if you trust the bridge to validate each request. Try **Machines → Refresh** first. Verify the report time advances before requesting any maintenance.

Continue to [maintenance windows and guest controls](maintenance.md) or [troubleshoot setup](troubleshooting.md).
