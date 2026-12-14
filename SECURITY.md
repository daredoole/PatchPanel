# Security model

The package runs in the Home Assistant trust boundary. Install only reviewed releases. The dependency-free runtime uses bundled assets, native Home Assistant dialogs and existing helper services. The admin sidebar and the owner switch are usability controls. Browser code cannot enforce authorization on a separately deployed bridge.

## Trust and limitations

* An administrator, another custom integration or compromised Home Assistant instance can affect displayed state. Data is rendered as text. Inventory is never interpreted as HTML, a path, a URL or code. Treat unexpected target changes as a reason to stop.
* A native provider owns its update action, checks, screen and rollback. Evaluate it separately. Repository labels are package metadata, not a complete vulnerability assessment.
* Owners can invoke helpers outside the UI. A compatible bridge must reject requests independently of sidebar visibility, enforce a fixed local allowlist, verify identity and refuse replays. Use protected authenticated transport, scoped credentials, verified host identities and an independent recovery path. Restrict access to any privileged executor. The package cannot verify a third-party bridge's implementation.
* No automatic remote setup or enrollment, telemetry or browser network client. The only browser preference stored is appearance. The static directory contains code and styles only. Do not add secrets or reports to it.
* Deleting the UI leaves accepted schedules at the provider. Disable those first. On suspected compromise isolate the executor, pause unattended operations and inspect the provider audit trail before resuming.

## Reporting

Use [GitHub private vulnerability reporting](https://github.com/daredoole/PatchPanel/security/advisories/new) when available. Until the repository opens, contact the maintainer privately. Please test the newest beta before reporting if you can do so without triggering any real operations. Include affected versions, expected behavior, redacted evidence and impact. Keep credentials, helper context identifiers and private host details out of public reports. Security reports should be addressed before wider release.
