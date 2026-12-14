<p align="center"><img src="custom_components/patch_panel/brand/icon.png" width="96" alt=""></p>
<h1 align="center">Patch Panel</h1>
<p align="center">Review updates, schedule maintenance and confirm guest restarts from Home Assistant.</p>
<p align="center"><a href="https://github.com/daredoole/PatchPanel/actions/workflows/ci.yml">CI</a> · <a href="https://github.com/daredoole/PatchPanel/actions/workflows/security.yml">Security checks</a> · <a href="https://github.com/daredoole/PatchPanel/releases">Releases</a> · <a href="https://github.com/sponsors/daredoole">Sponsor</a></p>

![Patch Panel showing the sample guest inventory and package details](docs/preview.png)

## What you get

| On first setup | With a trusted fleet bridge |
| --- | --- |
| Automatic discovery of Home Assistant updates | Package and Docker reports by machine |
| Search and native update dialogs | Guarded single-guest operations |
| Admin-only sidebar with light and dark modes | Maintenance windows and manual restart reminders |

The [interactive demo](https://daredoole.github.io/PatchPanel/) runs entirely on sample data after the first Pages deployment.

A local Home Assistant sidebar for reviewing updates and managing a compatible fleet bridge. Beta 0.1.0b1 requires Home Assistant 2026.10.4 or later.

## Installation

1. Install Patch Panel through **Settings → Marketplace** once the repository is published. For a local beta, verify the checksum, then unpack the manual ZIP into your Home Assistant configuration directory. It contains `custom_components/patch_panel/`. Back up any existing copy first. Follow Home Assistant's prompt to restart when you are ready.
2. Open **Settings → Devices & services → Add integration → Patch Panel**. Leave bridge controls off for normal setup. No passwords, network addresses, YAML or dashboard resources are needed.
3. Open **Patch Panel** in the admin sidebar. The panel discovers existing `update.*` entities. Choose **Review** for the provider’s native dialog. Capabilities and install behavior depend on that provider. Use **Show all** for skipped, current or unavailable items.

### Optional fleet bridge

An existing compatible bridge adds machine reports, operating system packages, security repository counts, Docker metadata, command-line tools and activity. **Configure → Allow owner requests** enables supported manual requests and maintenance windows. The bridge must independently verify owner identity, local policy and target state. Read [the bridge contract](BRIDGE.md) before enabling it.

Only a separately operated bridge can install guest packages or restart a guest. This distribution contains no agent, shell, SSH client, scanner, Docker socket or remote command endpoint. It does not provision hosts. The Home Assistant panel never schedules a reboot. Other providers may restart services or devices as part of their own installs.

## Maintenance

The bridge schedule uses Eastern time. Choose check frequency, days, times and targets independently for installs and restart reminders. Review before saving and wait for acknowledgement. The selected day is the start day of an overnight window. A job can finish after closing. Review backup readiness before enabling unattended installs. A reminder always requires a separate restart request and confirmation.

Disable automatic installs on the bridge and verify the saved settings **before** removing the integration or disabling controls. A bridge can continue executing a previously authorized schedule without this panel.

## Recovery

A blank panel after updating may need a browser reload. If a panel already occupies `/patch-panel`, setup stops instead of replacing it. An unavailable report leaves native update entities accessible. On a missing acknowledgement, inspect the bridge's activity before retrying.

To roll back, first disable any schedules at the bridge and wait for running work to finish. Remove the integration entry. Restore the earlier component directory or remove the new directory during planned maintenance. Follow Home Assistant's restart prompt. The static assets remain served until restart. Removing the panel does not undo installed updates.

See [security](SECURITY.md) and [release checks](RELEASING.md).

## Community

Read the [contributing guide](CONTRIBUTING.md), [changelog](CHANGELOG.md) and [MIT license](LICENSE). Report suspected security problems [privately](SECURITY.md).

If Patch Panel saves you time, you can [sponsor daredoole on GitHub](https://github.com/sponsors/daredoole) or [buy a coffee](https://buymeacoffee.com/daredoole).
