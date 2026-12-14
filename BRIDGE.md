# Optional maintenance bridge contract

For the encrypted, read-only Linux reporter, follow [pairing](docs/getting-started.md#pair-a-linux-machine). The protocol below concerns a separate, independently operated maintenance provider.

Maintenance inventory and actions use existing Home Assistant entities. The integration accepts no remote maintenance commands. Providers implementing this contract must be trusted independently. Untrusted users may be able to see or interact with the underlying helpers even when the panel is hidden. Isolate them and enforce every permission at the bridge.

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

Validate the entire revision and direct owner event before accepting a plan. Begin with the next window. Stop new work on a failed operation or policy mismatch. Refresh metadata before installing, serialize work and persist one attempt per guest per window. Never schedule restarts. No automatic Docker, host or Home Assistant installs. Do not output credentials, internal commands or raw errors in state attributes.
