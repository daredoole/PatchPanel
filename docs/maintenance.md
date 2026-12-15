# Maintenance windows and guest controls

These examples use a compatible bridge and a fictional media server, guest **21**. The screenshots show sample data. The Home Assistant owner must enable bridge requests in [setup](getting-started.md) before the controls become available.

## Find the next action

With a fleet bridge, **Updates** groups work by what you can do now. Open a machine to inspect its packages or restart requirement. Use **More** for Home Assistant, Docker, Inventory, Security, Tools and Automatic Updates. Native installations without a bridge keep their existing navigation.

![Updates grouped by eligibility, restarts, provider reviews and maintenance](images/updates.png)

Open **Backups** and expand a guest to see the backup time, expiration, free space and health checks. A failed service can still block installs after a successful backup. Fix the failing check and refresh inventory before retrying.

A compatible provider can publish live jobs separately. **Copy finished** means the provider reported a completed copy. Wait for the bridge to confirm a matching recovery point. A live job may have no percentage. The provider can also omit the queue entirely.

![Phone showing an active copy, a completed copy and recovery checks from an earlier inventory](images/backups-phone.png)

Open **Updates** or **Activity** for provider installation progress. A fresh inventory clears completed guest updates. If the report is delayed, check the provider before retrying.

## Read the machine report

Open **Machines** and expand a guest. Check the name, numeric ID, running state and report time. In the example, the media server has four package candidates. Two of those four carry a security repository label. The stopped backup server has no package count.

Search for a name or numeric ID. Filter counts show how many machines in that search match each category. **Packages** shows machines with eligible package updates. **Security** includes held security candidates. **Held** shows machines with packages that need separate review. **Restarts** shows reported restart flags, including machines you cannot restart from the panel.

Filters change only the machine list. **Restart All** always previews every eligible guest, even if a filter hides it. Confirm each guest separately. If the bridge goes offline, wait for the report to return before requesting work.

![The mobile inventory showing the media server’s package list and restart flag](images/machines-phone.png)

**Refresh** requests a new inventory. The bridge determines how it obtains repository data. A recent inventory may still use cached package lists. Check advisories separately when assessing exposure.

## Safety and recovery

With a [compatible maintenance bridge](https://github.com/daredoole/PatchPanel/blob/main/BRIDGE.md), **Safety & recovery** shows how many running targets passed the last check. Expand a machine to see backup time, free space, connectivity, package dependencies, system services and container checks. A guest needs at least 15% free space and a matching backup less than 24 hours old. A backup timestamp cannot prove a restore will succeed. Test recovery separately.

**Install blocked** applies to both manual and scheduled installs. If storage is offline, check the configured backup destination and the last completed backup in your backup manager. Refresh the report after resolving the issue. A restart still requires a separate confirmation.

Open **Activity** after an interruption. Verify the guest and application logs before retrying. Check whether the old image was restored, compare installed versions and verify data integrity. If you need to restore, use the backup manager for that guest. Keep automatic installs paused until a new check passes.

The Marketplace integration displays the evidence supplied by the bridge. It cannot create or restore a hypervisor backup. The standalone reporter provides inventory only. Home Assistant provider updates use the provider’s own backup option when supported.

## Update a single guest

1. Check that the machine has a usable backup and that a service interruption is acceptable. An OS update can include eligible tools and can restart individual services.
2. Select **Update** on that machine. Wait for the bridge to display a pending request and the confirmation deadline.
3. Select **Review**. Verify the guest ID and action, then choose **Install now**. If the target changed or the request expired, start again with a fresh report.
4. Open **Activity** and check the result. Confirm that the application is working before proceeding to another guest.

Keep **Machines** open to watch the report change after installation. Completed items clear when the bridge verifies the guest. Packages marked **held for review** need separate review, even when they come from a security repository. A restart reminder can remain after every eligible update has finished.

**Cancel** closes the review dialog. **Cancel request** clears the pending selection at the bridge. Neither button reverses a job that has already started.

## Check possible CVE matches

Open **Security → Vendor advisories** on a compatible fleet. Expand **Advisory coverage** to see the release and feed generation time for each running machine. Paired reporters show results in **Inventory** when you supply a local advisory file. The image uses fictional package names and CVE identifiers.

![Vendor version matches ordered by priority on the Security page](images/advisories.png)

1. Check the machine and distribution release. Reported times use your browser’s time zone.
2. Look up the CVE identifier in the [Debian security tracker](https://security-tracker.debian.org/tracker/) or [Ubuntu security service](https://ubuntu.com/security/cves). Check affected components, vendor backports and whether the fix is available from your configured repositories.
3. Review the installed and fixed versions. Follow normal update controls. A finding never overrides backup or restart policy.

These are **possible matches**. Debian uses installed source package versions for architecture-independent CVE rules. Ubuntu checks installed binary versions against security notices with a single package criterion. A notice may cover several issues. A release-specific fix may already include a backport. Unrated means the feed supplied no supported priority.

Reports include at most eight matches per machine. Security displays up to 30 across the fleet. The panel excludes delayed reports, feeds at least seven days old and timestamps more than six hours ahead. Missing data, zero matches or a skipped rule cannot establish that a machine is secure. Unfixed vulnerabilities without a supported version test, containers, third-party packages and other distributions need separate review.

### Optional local matching

Use the 0.6 reporter with an official compressed file for the machine’s exact release. Download [Debian OVAL](https://www.debian.org/security/oval/) for bookworm or trixie, or [Ubuntu USN OVAL](https://documentation.ubuntu.com/security/security-updates/oval/) for jammy, noble or resolute. Keep the file current and writable only by a trusted account. This example assumes Debian 12.

```sh
python3 patch_panel_reporter.py --oval ./oval-definitions-bookworm.xml.bz2 check
python3 patch_panel_reporter.py --oval ./oval-definitions-bookworm.xml.bz2 once
```

The same option works before `run`. The reporter never fetches advisory data or submits your package list to a vulnerability service. It uses a fixed local package query and sends bounded results through the existing paired channel. Without this option it retains its previous behavior.

## Security and tools

Open **Security** to review affected machines, held security candidates and any reported dependency or network findings. Use **Details** to open a specific machine. Repository labels alone cannot establish whether a vulnerability affects your system.

**Tools** lists candidate versions and their eligibility. A bridge that supplies the tool host ID can offer **Update packages and tools** for that guest. Otherwise choose **Review machines** and inspect the target before requesting a package update. Held tools stay outside the update.

## Restart Home Assistant Core

With bridge controls enabled, the signed-in owner can open **Home Assistant** → **Restart Core**. Wait for installs to finish and plan for automations to pause. The confirmation expires after one minute. After confirming, let Home Assistant reconnect and refresh the browser. This action only restarts Core.

## Plan a fleet rollout

Open **Machines → Fleet rollout**. You can plan while installs are blocked. The bridge must support backup checks, guest health and owner-attributed job history before you start. This workflow covers guest package updates and any tools included in the bridge’s existing install action. A rollout never starts a stopped machine.

![Rollout planner showing guest selection, a restart blocker and the canary](images/rollout.png)

1. Use **Edit** beside each guest to name a service group, set its impact and mark the machines it depends on. For example, if Photos needs a database, edit Photos and check the database under **Depends on**. The planner checks that prerequisite even when you leave it out of the update selection.
2. Filter by service or select guests individually. **Select updates** adds visible, running, managed machines with reported package updates. Changing the filter preserves prior selections. Check the complete **Update order** or use **Clear** to start over.
3. Select a canary, the machine to try first. Automatic order puts dependencies first, then prefers lower impact and lower guest IDs. If both Photos and its database are selected, the database must go first. The planner never adds dependencies to your install list. Missing prerequisites and cycles block the rollout.
4. Review affected services and resolve any backup, health or restart blockers. Choose **Review rollout → Review canary**. This only selects the first guest. Read its confirmation, then press **Install now** to authorize that one guest.
5. Keep the panel open. The bridge must report that the selected job ran, completed successfully and passed a fresh inventory check. Confirm the application works before authorizing the next guest. Each guest gets its own confirmation. A reboot requires a separate manual restart.

**Stop queue** prevents further selections. A job already running can finish. A failed or unverified result, missing connection, changed target, new restart requirement or remaining eligible packages stops progress. Check **Activity** and refresh before planning again. If a selection remains pending, cancel it or let it expire. Reloading the page never resumes a queue.

Service names, impact and dependency choices are saved under the current account in this browser’s site storage. Use a trusted browser. Check the settings when switching devices. They are planning preferences for this manual workflow. Existing individual updates and automatic windows use the bridge’s own policy. The planner supports up to 256 guests. It cannot discover application dependencies or verify end-to-end application behavior for you.

## Restart all guests that need it

On **Machines**, choose **Restart All** to preview the eligible running guests and any exclusions. Select **Review first**, check the guest name and ID, then choose **Restart now**. Each guest gets its own confirmation. Keep the panel open while the bridge checks health and refreshes the inventory. Only a verified restart with a cleared restart flag advances to the next guest.

**Cancel** or **Stop queue** ends the sequence. A restart already underway will finish. If a check fails, the target changes or the panel loses its connection, check **Activity** and refresh the inventory before trying again. Guests that first appear after the preview need a new review.

## Schedule an installation window

In **Automatic Updates**, set the check interval first. Choose 1, 3, 6, 12 or 24 hours, or **Off**. The check interval, automatic installs and restart reminders are three separate settings.

Try this example in the demo. It uses **Eastern time** in the America/New_York time zone.

| Setting | Example |
| --- | --- |
| Check for updates | Every 6 hours |
| Automatic installs | Sunday, 03:00–05:00, Media server · 21 |
| Restart reminders | Sunday, 05:00–07:00, Media server · 21 |

1. Turn on **Automatic installs**. Choose the start day, two different times and at least one machine.
2. Turn on **Restart reminders** if you want a separate review period. Select its days, times and guests independently.
3. Select **Review changes**. Verify every target and the times before choosing **Enable schedule**. Saving authorizes future installs on those guests without another approval.
4. Wait for **Schedule saved.** Check the status at the top of the panel. If the bridge does not acknowledge the change, [check its status](troubleshooting.md) before retrying.

![Review dialog for a Sunday installation and a separate restart reminder window](images/schedule-review.png)

The saved example looks like this.

![Automatic Updates with both windows enabled for guest 21 and the saved status visible](images/schedule.png)

### What happens during a window?

- The first eligible start is the next window after saving. A Sunday window from 23:00 to 02:00 ends Monday morning.
- Only selected running guests qualify. A compatible bridge checks package metadata, runs one installation at a time and pauses on failure. A job already in progress can finish after the end time.
- Docker replacements, the hypervisor and Home Assistant updates stay manual. The install window covers approved guest packages and eligible tools.

### Skip dates and receive summaries

On a compatible bridge, choose **Add blackout** under **Exceptions & notifications**. Enter up to two ranges in chronological order. For one day, use the same date twice. Both dates are included in Eastern time. A Sunday night window ending Monday at 02:00 is skipped if Monday is blocked. One ending at exactly midnight can still run. Periodic inventory checks continue.

Choose **Maintenance notifications** to receive aggregate counts in Home Assistant. **Off** is the default. **Failures only** reports a failed automatic window. **Failures and summaries** also reports completed windows. Other Home Assistant users may see notifications. Activity shows the latest window even with notifications off.

Select **Review changes** to check the next three windows in your browser’s time zone before saving. The bridge skips a window with a nonexistent clock boundary in spring and uses the first occurrence of a repeated time in fall. Verify the accepted schedule after saving. The 255-character helper limit may require fewer targets or ranges.

## Confirm a restart

A restart reminder reports a guest that still needs a reboot. Select **Select for restart** in the reminder or **Restart** on the machine. Wait for the pending request, then choose **Review**. Confirm the exact guest ID before pressing **Restart now**.

![Restart dialog warning that guest 21 and its services will be interrupted](images/restart.png)

If you do nothing, the pending request expires. An unattended reminder never reboots the guest. After a confirmed restart, check **Activity** and verify the affected services are back.

## Review Docker and activity reports

The first section shows [native container updates](getting-started.md#docker-and-linux-providers). Try **Docker → Install → Confirm install** on the demo page to see a simulated update leave the list. On a real system, check the provider and backup before confirming.

The optional bridge adds a separate image report. A **tag changed** report means the bridge saw a difference for that image tag. It can be a rebuild. **Same tag** does not tell you whether a newer tag exists. Only supported applications have a maintenance action, and each one requires review.

![Mobile Docker report comparing two image tags](images/docker-phone.png)

**Activity** shows the latest bridge status, recent jobs and results. The demo labels its actions **Simulated**. A sent request alone does not establish a successful install.

![Activity showing a simulated restart of the media server](images/activity-phone.png)

## Stop automatic installs

Turn off **Automatic installs**, keep or disable reminders as desired, then choose **Review changes → Save schedule**. Wait for acknowledgement and verify **Automatic installs off**. Turning off periodic checks alone leaves saved install windows intact. If you are retiring the bridge, disable both windows and verify its stored plan before disconnecting it.

[Setup](getting-started.md) · [Troubleshooting and recovery](troubleshooting.md)

## When a bridge host needs a restart

A machine running the update bridge cannot monitor its own outage. When the bridge identifies that host, Machines keeps the restart warning and excludes it from Restart All and restart reminders. The owner may see **Review bridge restart** if a separate controller is installed and the target matches. The link opens a review page. Opening the page never restarts a machine.

Without that controller, review the machine in its management console. Check that maintenance is idle, account for services that will go offline and verify a new inventory after recovery. The [bridge contract](../BRIDGE.md) describes the optional integration.
