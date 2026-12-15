<p align="center"><img src="custom_components/patch_panel/brand/icon.png" width="88" alt=""></p>
<h1 align="center">Patch Panel</h1>
<p align="center"><strong>Home Assistant updates and homelab maintenance in one sidebar.</strong></p>
<p align="center">Home Assistant 2026.10.4+ &nbsp; · &nbsp; <a href="https://github.com/daredoole/PatchPanel/releases/tag/v1.0.0b4">Beta 1.0.0b4</a> &nbsp; · &nbsp; <a href="LICENSE">MIT</a></p>
<p align="center"><a href="#installation">Install</a> &nbsp; · &nbsp; <a href="docs/getting-started.md">First run</a> &nbsp; · &nbsp; <a href="docs/maintenance.md">Maintenance windows</a> &nbsp; · &nbsp; <a href="docs/troubleshooting.md">Troubleshooting</a> &nbsp; · &nbsp; <a href="https://github.com/sponsors/daredoole">Sponsor</a></p>

Patch Panel finds the updates your Home Assistant integrations already report. Review installed and available versions, search by device name, and open the provider’s update dialog. No YAML, credentials or agent are needed for this view.

![Fleet overview with available updates, a restart to review and shortcuts to providers and schedules](docs/images/updates.png)

## Installation

[Download the beta ZIP](https://github.com/daredoole/PatchPanel/releases/download/v1.0.0b4/patch_panel-1.0.0b4.zip) · [Checksums](https://github.com/daredoole/PatchPanel/releases/download/v1.0.0b4/SHA256SUMS) · [Optional Linux reporter](https://github.com/daredoole/PatchPanel/releases/download/v1.0.0b4/patch_panel_reporter.py)

1. **Install one way.** Back up your configuration. In **Settings → Marketplace → Add from link**, enter `daredoole/PatchPanel`, show prereleases for this repository and select `v1.0.0b4`. For a new manual installation, extract the verified ZIP beside `configuration.yaml`. Follow the [installation guide](docs/getting-started.md) for verification and restart instructions.
2. **Add the integration.** After Home Assistant loads the component, [open setup](https://my.home-assistant.io/redirect/config_flow_start/?domain=patch_panel) or go to **Settings → Devices & services → Add integration → Patch Panel**. Leave **Allow owner requests to my existing fleet bridge** off for native updates.
3. **Open Patch Panel** as an administrator. Select **Review** to see the provider’s options. Use **Show all** if the available list is empty.

![Patch Panel in light mode showing available updates for a weather station and a garage camera](docs/images/first-run.png)

## Check your setup

Choose **Setup** from any tab to see responding update entities, paired Linux reports, install permissions and backup readiness. Search by provider, name or entity ID. This check reads existing Home Assistant data and makes no service calls.

![Dark Setup page with read-only discovery, Linux pairing, permissions, recovery and searchable update sources](docs/images/setup.png)

## Add your homelab

Group trusted Home Assistant update entities under **Docker** or **Inventory**. Start with **Review**. Optionally enable **Install** for individual entities so the owner can confirm a version and track installation here. [Configure providers](docs/getting-started.md#docker-and-linux-providers) or [try a simulated container update](https://daredoole.github.io/PatchPanel/).

Open **Inventory → Configure pairing** to add a Linux machine. The [standalone reporter](bridge/patch_panel.py) detects APT, DNF4, DNF5 or pacman and sends encrypted reports over your LAN. Home Assistant creates a device and package sensor. You need no SSH key, Home Assistant token or listener on the machine. [Pair your first machine](docs/getting-started.md#pair-a-linux-machine).

![Dark Inventory view with package counts, restart status and a delayed report](docs/images/inventory.png)

### Optional maintenance controls

The portable reporter is read-only. Native installs run through the selected Home Assistant provider. Guest restarts and maintenance schedules require an independently authorized bridge.

An existing [compatible bridge](BRIDGE.md) adds the machine inventory shown above. The bridge reports package and Docker changes and decides which actions are permitted. Patch Panel does not install a host agent or connect to machines over SSH.

With a fleet bridge, start in **Updates**. Open **Backups** for recovery point ages and health checks. A compatible progress feed adds the current batch, queue, failures and storage capacity. **More** opens Security, Docker, Home Assistant, Inventory, Tools and Automatic Updates. Without a bridge you still get the native provider and inventory views.

| What you want to do | Where to go |
| --- | --- |
| Plan a staged rollout | **Machines** → **Fleet rollout** → edit dependencies → select a canary |
| Check backup readiness and health | **Backups** → expand a guest under **Recovery points** |
| Review possible CVE matches | **Security** → **Vendor advisories** on supported bridges, or **Inventory** for a paired reporter with a local feed |
| Find security candidates or pending restarts | **Machines** → search by name or ID → **Security** or **Restarts** |
| See which packages need separate review | **Machines** → **Held** → expand a guest |
| Review or install a provider update | **Docker** or **Inventory** → **Configure providers** |
| Review package sources and dependency reports | **Security** → **Review affected machines** |
| Compare command-line tool versions and eligibility | **Tools** → **Review machines** |
| Check a container image tag | **Docker** → find the guest and container |
| Plan package installations and reboot reminders | **Automatic Updates** → **Review changes** |
| Check what happened after a request | **Activity** → compare the job, time and result |

### On your phone

| Docker image reports | Recent activity |
| :---: | :---: |
| ![Mobile Docker report showing one changed image tag and one matching tag](docs/images/docker-phone.png) | ![Mobile activity view showing a simulated restart and inventory check](docs/images/activity-phone.png) |

### Roll out updates one guest at a time

Open **Machines → Fleet rollout**. Set service groups, dependencies and impact levels in your browser. Choose the first guest and review the full order before making a request. The bridge checks health and backup readiness before each install. Every guest needs a separate owner confirmation. A failed check or required restart stops the queue.

![Fleet rollout with a selected canary, a restart blocker and an offline guest](docs/images/rollout.png)

### Decide when updates run

The owner can select days, times and machines separately for installations and restart reminders. The example below allows Sunday package installs on one media server. **Every guest restart still needs a separate confirmation.** Services may restart during package installation.

| Review the recurring schedule | Confirm one guest restart |
| :---: | :---: |
| ![Schedule review showing Sunday installs from 03:00 to 05:00 Eastern and reminders from 05:00 to 07:00](docs/images/schedule-review.png) | ![Manual restart confirmation for guest 21 with Cancel and Restart now buttons](docs/images/restart.png) |

On a compatible bridge, skip holidays with up to two blackout ranges and preview the next three windows in your local time. Notifications are off by default. Opt in to failure alerts or include completed maintenance summaries in Home Assistant. Each guest restart requires separate confirmation.

[Follow the illustrated maintenance walkthrough](docs/maintenance.md) to set up a window, cancel a request or pause installs. **Disable saved schedules at the bridge before disconnecting it or removing the integration.**

## Documentation

- [Release readiness](docs/release-readiness.md) covers the test matrix, rollback drills, permission checks, render times and catalog status.

- [Getting started](docs/getting-started.md) covers installation, permissions and the first update check.
- [Maintenance](docs/maintenance.md) covers package reports, image tags, owner confirmation and schedules.
- [Troubleshooting and recovery](docs/troubleshooting.md) covers missing actions, stale reports and rollback.
- [Roadmap](ROADMAP.md) covers recovery, advisory matching, fleet management and stable release criteria.
- [Bridge contract](BRIDGE.md) and [security model](SECURITY.md) describe the trust boundary and supported entities.

All pictures use sample data. Try the [interactive demo](https://daredoole.github.io/PatchPanel/) or [run it locally](CONTRIBUTING.md).

## Community

[Contribute](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [Release checks](RELEASING.md) · [CI](https://github.com/daredoole/PatchPanel/actions/workflows/ci.yml) · [Security checks](https://github.com/daredoole/PatchPanel/actions/workflows/security.yml)

Report sensitive issues [privately](SECURITY.md). If Patch Panel saves you time, you can [sponsor daredoole on GitHub](https://github.com/sponsors/daredoole) or [buy a coffee](https://buymeacoffee.com/daredoole).
