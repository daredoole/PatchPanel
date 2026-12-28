# Troubleshooting and recovery

If a request times out, check the last bridge result and the guest’s current state before sending another request. A disconnected browser can miss a successful acknowledgement.

## Setup and visibility

| Symptom | What to check |
| --- | --- |
| Marketplace only offers main or a commit | Refresh the Patch Panel repository information and check for a stable release. Verify the version tag before installing. Keep existing managed installations under their package manager. |
| Marketplace shows the new version but the page still looks old | An installed upgrade needs a Home Assistant Core restart to load. Once Core is back, refresh the browser. |
| Patch Panel is missing from Add integration | Verify the Core version and the location of `custom_components/patch_panel/manifest.json`. Check for a nested directory and confirm Home Assistant loaded the component after installation. |
| Setup reports an existing entry | Open the existing entry under Devices & services. Only one entry is supported. |
| Setup reports a panel conflict | Another panel occupies `/patch-panel`. Identify its owner before changing either integration. |
| Blank page or old layout | Reload the browser. If necessary, try a private window and check Home Assistant logs for frontend errors. |
| Sidebar entry missing | Check that your account is an administrator, the entry is enabled and the sidebar item is visible. |
| No updates listed | Clear the search and choose **Show all**. Look for `update.*` entities in Developer Tools → States. Each provider determines what it reports. |

## Bridge reports and controls

**Pairing times out.** Confirm both clocks are synchronized and Home Assistant sees a local source address. Use a direct LAN origin without a path, username or query string. Redirects are refused. An HTTP success status alone does not establish pairing. Use a new invitation after cancellation or expiry.

**Waiting or delayed.** Run `python3 -I patch_panel_reporter.py once` as the original user. The reporter reads an owner-only file at `~/.config/patch-panel/machine.json`. Keep it private. After a reload, wait for the next report. A machine with no supported cache can report without a numeric count. Run `check` locally to inspect the result.

**Review appears without Install.** Verify that the owner is signed in and the same entity is selected in both a group and the install field under [Configure providers](getting-started.md#docker-and-linux-providers). Direct installation requires a registered provider, distinct installed and available versions and install support. Firmware, Home Assistant system updates, Marketplace, HACS, skipped versions and active jobs stay in review. A busy bridge or disconnected session also blocks the button.

**The provider accepted an update but the list has not changed.** Look at the entity’s installed version, latest version and progress in Home Assistant. An accepted call can still be running. After 15 minutes without confirmation or active progress, Patch Panel reports an unverified result. Check provider logs before trying again. Reloading the page clears local tracking.

**Inventory has no restart button.** This is intentional. The portable reporter only sends inventory. Native update providers and the optional maintenance bridge authorize their own actions.

**APT says Check unavailable.** Some container images remove the package lists after installation. Without a readable, nonempty package index in the default directory the reporter cannot verify the count. Refresh the index through your usual maintenance process.

**Only Home Assistant updates appear.** Machine tabs require a valid bridge report with at least one host. Check `sensor.homelab_updates` in Developer Tools → States. If you do not operate a compatible bridge, the native list is the expected result. Creating a sensor or button manually does not install an updater.

**Inventory is visible but actions are missing.** Confirm owner access and the setting under **Patch Panel → Configure**. The bridge must be online, idle and reporting eligible operations. A stopped guest, a report-only machine or a stale report can hide actions. Check the bridge’s policy before changing permissions.

**Report delayed or unavailable.** Compare the bridge heartbeat and inventory timestamp with the current time. Check clock synchronization, connectivity and the bridge service. If available, use **Refresh** once and wait for the result. Do not bypass stale-state checks.

**The schedule form is unavailable.** Check that the bridge implements scheduling and reports matching target helpers. Refer to the [bridge contract](../BRIDGE.md). A missing target or an invalid stored plan must be corrected at the provider.

**Settings changed elsewhere.** Choose **Discard draft** to load the current revision. Reapply only the changes you still intend to make, then review all days, machines and times again.

**Automatic installs paused.** Inspect **Activity** and the bridge’s local audit log. Confirm the package manager is idle and the affected guest is healthy. Resolve the failure, refresh inventory and review the schedule before explicitly resuming.

## Fleet rollout

**Review rollout is disabled.** Expand the selected machines in Machines and check backup age, free space, health, restart status and package counts. The planner requires a protected bridge, current inventory and owner access. Use **Clear** if you selected targets under a different service filter.

**The canary is unavailable.** Choose a guest that does not depend on another selected guest. For a dependency cycle, edit the service settings until each prerequisite has a clear order. A missing machine might have been renamed or replaced. Verify its identity before updating the dependency.

**The first install completed but the queue stopped.** Check Activity for a completed owner job and look for remaining packages or a restart requirement. The bridge must report the in-progress guest ID and a fresh verified result. A disconnected browser can miss that transition. Check the application manually and start a new plan only for the remaining targets.

**My service groups are missing.** Groups are local to the browser, site and account that saved them. Private browsing, clearing site storage or switching devices can remove those preferences. Recheck all dependencies before planning. Automatic schedules are stored separately on the bridge.

## Recover from a failed action

1. Stop further scheduled installs through the bridge if needed. Preserve the most recent job result and timestamp.
2. Check the affected machine or application directly. A package installation may have completed even if its health check failed.
3. Follow the provider’s recovery procedure using a known-good backup. Patch Panel does not provide a general package rollback.
4. Refresh the report. Confirm the service is healthy before scheduling more work.

## Remove or roll back Patch Panel

1. Turn off automatic installations and reminder windows. Wait for acknowledgement and verify the saved plan on the bridge. If the UI is unavailable, use your bridge’s own management process.
2. Wait for in-progress work to finish. Remove the integration entry from **Settings → Devices & services**.
3. Use Marketplace to uninstall a managed copy. For a manual installation, archive the existing component directory and restore the earlier known-good version if needed.
4. Follow Home Assistant’s restart prompt during an appropriate maintenance period. Static files can remain available until restart. Check the sidebar and verify the bridge is still in the intended state.

Removing the panel leaves installed updates in place. A separate bridge can continue a saved schedule even after the integration has been removed.

## Ask for help

Include the Patch Panel version, Home Assistant Core version, browser, whether a bridge is present and the last action you attempted. Use sample machine names. Never post private addresses, access tokens, helper context IDs or full state dumps. Follow the [security policy](../SECURITY.md) for sensitive issues.

[Getting started](getting-started.md) · [Maintenance](maintenance.md)
