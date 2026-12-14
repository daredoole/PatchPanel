# Changes

## Unreleased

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
