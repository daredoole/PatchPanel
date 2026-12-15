# Security model

The integration runs inside Home Assistant. Install only reviewed releases. It uses bundled assets, Home Assistant’s existing Python dependencies and native dialogs. The admin sidebar and the owner switch are usability controls. Browser code cannot enforce authorization on a separately deployed bridge.

## Core restart

Enabling owner requests to a bridge also makes a manual **Restart Core** action available on the Home Assistant page. This action calls the fixed Home Assistant restart service with no parameters. It can interrupt automations. The page requires an active owner session, a fresh idle bridge, no reported installation in progress and a separate confirmation within one minute. The service enforces its own permissions. This action cannot be selected by a bridge request, reporter, schedule or guest restart queue.

## Native provider installs

Direct installs start disabled. The owner can confirm a single explicitly selected update entity after checking its identity and version. The panel rechecks the current offer, session, provider, device and timestamp at confirmation. It sends only the entity ID and supported version and backup options to Home Assistant’s `update.install` action. An install can interrupt a service. Do not enable providers that reboot automatically or accept untrusted update metadata.

The selection is a UI preference keyed by entity ID. A replacement can reuse an ID. Recheck mappings when changing providers. Pending requests are tracked in one panel instance and cannot serialize other clients. Home Assistant and each provider enforce their own authorizations. Other administrators may be able to install via the regular Home Assistant dialog or service. Removing an item or closing the page cannot cancel an accepted operation.

## Portable inventory

* Each pairing registers a local POST webhook for five minutes or until first use. A random invitation protects the exchange of an independently generated machine key. Complete the flow only with the verification code from the intended host. Protect the browser session and clipboard. Use a trusted local network and HTTPS when available. Do not expose webhook routes through a public proxy or port forward.
* Each machine uses its own encrypted and authenticated Fernet messages. The webhook path contains a digest, never the key. Acceptance requires a bounded payload, recent authenticated timestamp, increasing report times and a fixed inventory schema. The reporter verifies an encrypted receipt bound to the submitted message. Duplicate, late and out-of-order reports can be dropped. Synchronize clocks.
* The configuration entry and reporter credential file contain the symmetric key. Protect HA backups and the reporter account. Disconnect a lost machine under Configure and re-pair with a new key. Restoring old backups can restore previous pairings. Check the paired list after recovery.
* A compromised reporter can misrepresent its own inventory. Reports confer no control rights. Sensor data can be retained in history and visible to other HA users. The reporter does not open a listener, accept commands or use a Home Assistant access token. Its only package operations are fixed local cache queries.

## Trust and limitations

* An administrator, another custom integration or compromised Home Assistant instance can affect displayed state. Data is rendered as text. Inventory is never interpreted as HTML, a path, a URL or code. Treat unexpected target changes as a reason to stop.
* A native provider owns its update action, checks, screen and rollback. Evaluate it separately. Repository labels are package metadata, not a complete vulnerability assessment.
* Owners can invoke helpers outside the UI. A compatible bridge must reject requests independently of sidebar visibility, enforce a fixed local allowlist, verify identity and refuse replays. Use protected authenticated transport, scoped credentials, verified host identities and an independent recovery path. Restrict access to any privileged executor. The package cannot verify a third-party bridge's implementation.
* No automatic remote enrollment, telemetry or browser network client. The only browser preference stored is appearance. The static directory contains code and styles only. Do not add secrets or reports to it.
* Opt-in maintenance notifications can reveal aggregate activity to other Home Assistant users. Keep them disabled on shared systems where that information is sensitive. Blackouts apply only to scheduled install and reminder windows. They leave manual actions, running work and inventory checks alone.
* Deleting the UI leaves accepted schedules at the provider. Disable those first. On suspected compromise isolate the executor, pause unattended operations and inspect the provider audit trail before resuming.

## Reporting

Use [GitHub private vulnerability reporting](https://github.com/daredoole/PatchPanel/security/advisories/new) when available. If private reporting is unavailable, contact the maintainer privately. Please test the newest beta before reporting if you can do so without triggering any real operations. Include affected versions, expected behavior, redacted evidence and impact. Keep credentials, helper context identifiers and private host details out of public reports. Security reports should be addressed before wider release.

## Fleet planning

The optional planner stores machine identities, service names, impact and dependency references in this browser’s local storage, scoped to the Home Assistant user. Other scripts on the same origin can read or change these preferences. Never put secrets there. Selections, job state and approvals are memory-only. Review plans on a trusted device. Use bridge-side rules for mandatory restrictions. Browser preferences do not govern other clients, direct requests or scheduled actions.
