# Changes

## Unreleased

## 1.0.0

First stable release. The integration is unchanged from 1.0.0b4 apart from version identifiers and frontend cache keys. Marketplace users can install this version without enabling prereleases.

## 1.0.0b4

* Group fleet work into Updates, Machines, Backups and Activity. Find other views under More.
* Show optional backup progress, pending jobs, failures and capacity alongside independently checked recovery points. Keep existing provider and restart permissions.
* Show native installation progress, machine health blockers and matching package previews. Add browser and installation checks for these views.

## 1.0.0b3

* Identify a reported bridge host and explain why Restart All skips it. Block conventional restarts and restart reminders for that host, even if a helper is present.
* Link the owner to a separately installed, matching admin review panel. The public package has no host restart executor.

## 1.0.0b2

* Preserve focus and text selection in Setup, provider and machine searches while results refresh. Announce Setup count changes politely.
* Include the provider name and entity ID in the accessible label for Review and Install. Cancel or Escape returns focus to the same Install action when it still exists.
* Verify the keyboard path in Chromium and Firefox and exercise the demo with Orca. Test recovery to 1.0.0b1 before reapplying the beta.

## 1.0.0b1

* Require an explicit connection and identified owner for maintenance requests. Invalidate open confirmations after a session change. Check the provider state timestamp, device, configuration entry when present, and owner again before dispatching an install.
* Test Home Assistant permission contexts, reporter isolation and replacement, component rollback and recovery on both supported test runtimes.
* Publish a repeatable offline rendering benchmark and a checklist for catalog submission. This is a prerelease.

## 0.9.0b1

* Adds read-only discovery, searchable source groups, Linux pairing guidance and checks for missing providers, permissions and guest protection.
* Supports Spanish in Setup and Home Assistant configuration forms. Adds keyboard focus recovery, status announcements and reduced-motion styling.
* Includes a guided demo, screenshots and browser coverage with 5,000 simulated entities. Tests installation and upgrades from 0.2.0b1 and 0.8.0b1.

## 0.8.0b1

* Adds optional blackout dates, three-window previews and maintenance summaries with compatible bridges. Schedules remain in Eastern time. Each guest restart still requires manual confirmation.
* Adds opt-in Home Assistant notifications for failures or failures and summaries. Existing schedules retain their settings.
* Refreshes the demo and illustrated guide. Tests clean installation and upgrades from 0.2.0b1 and 0.7.0b1.

## 0.7.0b1

* Adds manual fleet rollouts with service groups, impact ratings, dependency ordering, an explicit canary and affected-service previews. Selections never include unrequested prerequisites.
* Requires owner confirmation for each guest. Stops on uncertain outcomes and new restart requirements. The bridge retains sole authority over guest actions.
* Includes an interactive simulated rollout, browser tests and generated dependency graphs. Tests clean installation and upgrades from 0.2.0b1 and 0.6.0b1.

## 0.6.0b1

* Adds optional local Debian and Ubuntu advisory matching to the standalone reporter. Compares epochs, revisions and backports. No new network requests in Home Assistant or the reporter.
* Shows vendor priority, possible CVE matches, installed and fixed versions and per-machine feed age. Missing or stale evidence stays separate from package update labels.
* Tests malicious and malformed inputs, report limits, clean installation and upgrades from 0.2.0b1 and 0.5.0b1.

## 0.5.0b1

* Shows backup availability and machine health in Machines and Automatic Updates for compatible bridges. Rechecks the target and recovery evidence at confirmation.
* Adds elapsed time, backup timestamps and recovery steps to Activity when the bridge supplies them. Keeps every guest restart manual.
* Tests fresh installs and upgrades from 0.2.0b1 and 0.4.0b1. The standalone Linux reporter remains read-only.

## 0.4.0b1

* Brings machine groups, security reports, command-line tools, provider updates and inventory together in one settings panel. Phones use a bottom navigation bar. Dark and light modes include reduced-transparency support.
* Groups image reports by machine, adds an offline filter and separates held packages from eligible updates. Machine details flag old package indexes.
* Adds an owner-confirmed Core restart for opted-in, connected bridges. The panel rechecks the owner, bridge and active installs at confirmation. Schedules never restart Core or a guest.
* Updates the illustrated guides and checks clean installation and upgrades from 0.2.0b1 and 0.3.0b2.

## 0.3.0b2

* Search Machines by name or ID and filter by packages, security, held packages or restarts. Counts follow the latest report. Restart All still previews the entire eligible fleet and requires confirmation for every guest.
* Blocks bridge requests during sensor and helper outages, and keeps Marketplace integration updates in Home Assistant’s own review dialog.
* Shows a reconnect message while a bridge report is missing. Native updates remain accessible.
* Checks upgrades from 0.3.0b1 with bridge controls enabled as well as the default read-only setup.

* Tests the packaged integration on clean installs and upgrades from the 0.2 beta. Future release drafts must match the tested ZIP and reporter.
* Adds a read-only Package workflow for rehearsing a build on main without a tag or release.
* Limits browser setup time and skips redundant system package downloads when both browsers already launch on the runner.

* Adds 5,000 generated maintenance policy examples to each CI run, including guest confirmation, schedule and provider checks. This change only affects testing.

## 0.3.0b1

* Groups native container and Linux updates with optional, individually confirmed owner installs. Requests version pinning and backup when supported.
* Tracks provider progress and removes finished items from the available list on state changes. Unverified results remain distinct from success.
* Adds cached DNF4 and pacman queries to the read-only Linux reporter. Update the integration before replacing the reporter.
* Adds a simulated Docker install, setup guide, browser tests and Home Assistant service tests. Restart approvals are unchanged.

## 0.2.0b1

* Adds local, encrypted pairing and revocation for a standalone Linux inventory reporter. Each machine has its own Home Assistant device and sensor. No remote actions are accepted by the reporter.
* Detects APT and DNF5, separates missing data from zero updates, and flags delayed reports.
* Adds a read-only Inventory tab, sample data, setup guide and a separately checksummed reporter.
* Includes the guided Restart All queue for compatible maintenance bridges, with fresh confirmation and verification per guest.

* Adds an illustrated setup guide, a maintenance walkthrough and troubleshooting steps to GitHub and the documentation site.

## 0.1.0b1

* Adds an admin sidebar panel and single-entry configuration flow with automatic local update discovery.
* Opens native update dialogs and supports a separately managed fleet bridge. Bridge requests require explicit opt-in and the owner account.
* Supports reviewed guest operations, independent install and restart-reminder windows, dark and light appearance, and mobile layouts.
* Bundles no remote executor and requires no additional runtime dependencies. First beta. Verify in a disposable instance before production use.
