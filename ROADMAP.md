# Patch Panel roadmap

These are priorities for upcoming betas. Scope and order can change based on feedback.

## 0.5 · Safety and recovery

The first beta shows recovery evidence, checks protected install requests and includes guidance for interrupted work. The external bridge enforces policy and retains the audit log. [See the contract](BRIDGE.md).

Next steps include opt-in backup creation on supported storage, independent checks for completed backups, and isolated restore drills. A rollback must show its target, recovery time and potential data loss before the owner authorizes it. Keep automatic restores off.

## 0.6 · Vulnerabilities

The first beta compares installed versions with selected Debian and Ubuntu OVAL rules. Security and Inventory show possible CVE matches, vendor priority, feed time and fixed versions. The [illustrated guide](docs/maintenance.md) describes supported rules and gaps.

Next steps include source package attribution for kernel variants, grouping related binaries by notice, more distributions and filtering for fixes available in configured repositories.

## 0.7 · Fleet management

The first beta supports browser-local service groups, dependencies, impact ratings and a selectable canary. Each guest needs a separate confirmation. The panel stops on an unverified outcome or a new restart requirement. [Try the illustrated walkthrough](docs/maintenance.md).

Next steps include shared profiles, bridge-enforced service rules and application-specific health checks.

## 0.8 · Automation

The first beta adds browser-local previews, two inclusive blackout periods and opt-in Home Assistant notifications for compatible bridges. Every guest restart requires separate owner confirmation. See the [maintenance guide](docs/maintenance.md).

Next steps include additional scheduling time zones, a longer calendar and clearer explanations for skipped targets.

## 0.9 · Setup and accessibility

The first beta adds [guided setup](docs/getting-started.md#check-your-setup) with local discovery, pairing guidance, permission counts and backup readiness. Tests cover keyboard navigation, mobile layouts, the browser accessibility tree and reduced motion. Setup and configuration forms support Spanish and English.

Next steps include testing with screen-reader users, translating remaining tabs and extending keyboard coverage across maintenance dialogs.

## 1.0 · Release criteria

Require repeatable installation, upgrade and removal tests on supported Home Assistant versions. Document the tested platform matrix. Run failure and recovery drills, review the authorization boundary independently, publish performance measurements and verify release provenance.
