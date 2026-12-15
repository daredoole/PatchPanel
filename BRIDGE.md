# Optional maintenance bridge contract

## Independent restart review

Set `bridge_host: true` on the single machine running the bridge. Exclude it from restart helpers, scheduled restart reminders and the executor. The panel rejects ordinary restart requests for that host and explains the exclusion. A separate installation can register an admin-only Home Assistant panel at `/patch-panel-bridge` with matching numeric `bridge_id` and exact `bridge_name` in its config. Only owners with controls enabled see the review link. Opening it must never request a restart. Independent authorization, locking and verification belong to the external controller. This package does not provide it.

For the encrypted, read-only Linux reporter, follow [pairing](docs/getting-started.md#pair-a-linux-machine). The protocol below concerns a separate, independently operated maintenance provider.

Maintenance inventory and actions use existing Home Assistant entities. The integration accepts no remote maintenance commands. Providers implementing this contract must be trusted independently. Untrusted users may be able to see or interact with the underlying helpers even when the panel is hidden. Isolate them and enforce every permission at the bridge.

## Optional read-only backup status

Publish `sensor.homelab_backup_progress` separately from inventory with state `running` or `idle`. Example attributes for two guests follow.

```json
{"v":1,"checked":1790000000,"store":"Backup drive","total":4000000000000,"free":3100000000000,"jobs":[{"id":21,"phase":"finished"},{"id":33,"phase":"copying","percent":62}]}
```

Use a Unix timestamp in seconds and integer byte counts. Storage labels have 1–48 ASCII letters, digits, spaces, dots, underscores or hyphens. Supply up to 128 unique positive guest IDs in queue order. Phase must be `queued`, `copying`, `finished` or `failed`. Only a copying job can include a percentage, an integer from 0 through 100. Idle reports must omit queued and copying jobs. Report at least every five minutes. After 380 seconds the panel hides stale details. Never include raw task logs, credentials or command lines.

The status sensor cannot grant permissions. After a batch, recheck the actual catalog and guest health before publishing eligibility. Verify recovery points again at the executor before an install. A successful copy does not prove restorability.

## Reports

Keep the bridge busy until the post-install inventory completes. Use the same package policy for simulation and installation. Verify installed tool versions against the guest before publishing candidates. Exclude held packages from counts and action eligibility. Each host can include `held` (a bounded preview of package names), `held_count` (total) and `held_security` (security subset count). Publish details and then the aggregate with a matching check time. Report failures explicitly and withdraw permissions when verification fails.

* `sensor.homelab_updates` has a package count and attributes `heartbeat`, `checked` (integer Unix seconds), `max_age` (seconds), `busy`, `failed`, `security`, `message`, `hosts`, `allowed`, `pending` and `expires`. Empty pending is an empty string. Use a list of host records containing a unique integer id, name, policy, status, count, security and reboot flag. ID zero is report only. Only running guests with policy `apply` qualify for guest controls. Include eligible operation keys as strings in allowed, including during a pending confirmation.
* Optional `sensor.homelab_packages_<id>` attributes include checked, packages and security. Use the same check time as the aggregate. `sensor.homelab_images` contains containers as rows of guest ID, display name, tag and status. Aggregate attributes npm.tools and history contain tool rows and recent jobs respectively. Use public display values only.
* Activity items contain job, time and status. A tool row contains name, current version, candidate and eligibility.

Optional `npm.tools` rows contain a name, installed version, candidate version and status. Use `eligible` for tools included in a guest upgrade. To offer a direct shortcut from Tools, set `npm.host_id` to the integer ID of that guest. Without a mapping the panel directs the owner to Machines. The shortcut uses the same guest selection, permission checks and confirmation. The panel never constructs a command from a tool name.

Optional `npm.vulns` fields include critical, high and moderate counts. The Security page also reads warnings and failures from `sensor.unifi_security_score` and the count from `sensor.unifi_threats_24h` when present. These sensors grant no permissions.

## Requests

Restart All uses the same single-guest helpers and never confirms a reboot automatically. Advertise only eligible guests, excluding the bridge itself. For each confirmed restart publish `busy: true` and `active: "restart_<id>"`, then optionally `active: "refresh"` while checking inventory. Finish with a newer check time, the running guest reporting `reboot: false` and the newest history entry first, with `job` equal to `Restart <id>`, `code` equal to `OK` after health checks, and `time` in Unix seconds. Missing or inconsistent evidence stops the queue.

Only owner-authenticated helper changes may be accepted. Use preprovisioned `input_button.lab_patch_<key>` helpers. Keys are a decimal guest ID for package selection, `restart_<id>` for a manual restart selection, `immich` and `scrypted` for compatible app-specific maintenance, or refresh, confirm and cancel. A selection never installs or reboots. Restrict a subsequent direct confirmation to the same owner, target and operation for at most 180 seconds. Invalidate stale, ambiguous, restored, indirect and previously consumed events. Persist consumed requests before work. Reject unexpected identities, privileges, offline guests and concurrent jobs. Never treat any entity as command text.

The optional `input_text.lab_update_schedule` accepts up to 255 characters of compact JSON. An example with all writes disabled follows.

```json
{"v":1,"c":6,"u":[false,"7","03:00","05:00",[]],"r":[false,"7","05:00","07:00",[]]}
```

The aggregate attribute schedule.plan carries the accepted version, starting at revision zero. Each change increments v once. c is the check interval in hours from 0 (off), 1, 3, 6, 12 or 24. u and r are separate install and reminder windows. Fields are enabled, ordered distinct weekdays from Monday 1 to Sunday 7, start and end in 24-hour America/New_York time, and selected guest ID strings. Advertise a matching helper for each eligible target. Use schedule.held, last, notice, reminders and restart (start and end Unix seconds) to report status.

To offer calendar controls, publish `schedule.automation = 1` and `schedule.zone = "America/New_York"`. Accept exactly two additional fields together. `b` contains zero to two ordered disjoint inclusive pairs of valid integer dates in YYYYMMDD form from 2000 through 2099, for example `[[20261224,20261227]]`. `n` is 0 for off, 1 for failed windows or 2 for all window outcomes. Existing plans default to no blackouts and no notifications. Reject revisions that silently drop either field after adoption. Keep enforcing accepted plans during UI downgrades.

Skip entire install and reminder windows overlapping any blocked day. Use a half-open time interval, skip nonexistent boundaries and choose the first occurrence of repeated times. Enforce this again before execution. Publish an optional `schedule.digest` with Unix seconds `start` and `end`, counts `selected`, `checked`, `updated`, `blocked`, `failures`, `restarts` and boolean `done`. Report delivery status in `schedule.delivery`. Use aggregate counts only. Recheck owner and plan, persist completion before dispatch and send at most one local notice per window. Never accept a destination, service name or message template from the client.

Validate the entire revision and direct owner event before accepting a plan. Begin with the next window. Stop new work on a failed operation or policy mismatch. Refresh metadata before installing, serialize work and persist one attempt per guest per window. Never schedule restarts. No automatic Docker, host or Home Assistant installs. Do not output credentials, internal commands or raw errors in state attributes.

## Recovery checks in 0.5

A bridge can advertise a strict install policy on the inventory sensor. The following example maps an optional application to the guest that hosts it. All times are Unix seconds. The backup timestamp here is illustrative.

```json
{
  "protection": {"v": 1, "online": true, "apps": {"scrypted": "21"}},
  "hosts": [{
    "id": 21, "name": "Media server", "status": "running", "policy": "apply",
    "safety": {
      "ready": true, "backup": "fresh", "backup_at": 1797228000,
      "free_pct": 61, "connected": true, "dependencies": true,
      "services": true, "containers": true
    }
  }]
}
```

Keep the protection field present through outages. Set online to false when the configured repositories are unavailable. An absent field selects legacy behavior. Unknown versions, ambiguous targets, missing checks, less than 15% free space, and missing, future or day-old backups block protected install requests. Applications require a string guest ID in apps. An application rollback image alone does not qualify as a guest backup.

The bridge must bind evidence to the intended running guest, omit blocked installs from allowed, repeat checks immediately before **every** manual and scheduled install and verify health afterward. Never rely on frontend validation. Revalidate owner, deadline and schedule before starting work. Do not resume interrupted work automatically. Keep restarts separate and manually confirmed.

Publish up to 30 recent history items. Include job, status, time, optional duration in seconds and backup_at. Codes include OK, BLOCKED, EXPIRED, INTERRUPTED, RESTORED, RECOVERY, PENDING and UNVERIFIED. Keep a separate durable, access-controlled audit on the bridge. Never expose command output, credentials or backup paths in sensor attributes.

## Vendor advisory evidence in 0.6

Supply an optional `advisories` object on each `sensor.homelab_packages_<id>` with a matching `checked` timestamp. Keep this evidence independent from allowed actions and credentials. Set it to null when a requested scan fails. Older reporters can omit it. The following values are illustrative.

```json
{
  "source": "ubuntu/noble",
  "published": 1797228000,
  "total": 1,
  "findings": [["CVE-2099-9001", "example-lib", "1.2-1", "1.2-2", "high"]]
}
```

Use Unix seconds for the vendor feed timestamp. Total counts distinct CVE and package pairs. Include the first eight or all if fewer, ordered by critical, high, medium, unknown, low and negligible. A finding contains the CVE ID, package, installed version, vendor fixed version and priority. No URL, HTML or command fields are accepted by the paired reporter sensor.

The standalone reporter supports local OVAL matching for selected Debian and Ubuntu releases. See the [guide](docs/maintenance.md) for the exact supported subset. The matcher evaluates a limited set of package version tests. Never treat an empty match set as permission to install.

## Manual fleet rollouts in 0.7

The planner reuses numeric guest requests, confirm and cancel. There is no bulk service or new execution endpoint. Every request still requires bridge-side authorization and the 0.5 recovery contract. The planner considers running guests with apply policy, positive integer package counts, explicit reboot flags and valid protection evidence. Selected guests must have usable owner controls. Prerequisites must be running, protected and free of pending restarts. Missing or ambiguous identities and dependency cycles stop the plan.

For each confirmed job, publish busy with active set to the numeric guest ID as a string. The panel must observe that state before the bridge returns to idle. After verifying the guest, publish a newer inventory with no eligible packages or restart flag on that guest. Set the newest history item to the following shape using actual Unix seconds.

```json
{"job":"Update 21","trigger":"owner","started":1797228000,"time":1797228042,"code":"OK","status":"Verified"}
```

Use OK only after your own post-install checks succeed. The panel verifies the target identity and remaining plan before selecting another guest. Scheduled jobs cannot substitute for an owner result. Per-browser settings constrain the manual plan only. Independently enforce mandatory dependencies, concurrency and window restrictions at the bridge.
