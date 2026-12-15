# Patch Panel 1.0 beta evidence

1.0.0b3 is available for beta testing through a custom repository. Default catalog inclusion and a stable release are separate decisions. See [installation](getting-started.md), [security boundaries](../SECURITY.md) and [release verification](../RELEASING.md).

## What the package tests cover

| Home Assistant Core | Python | Frontend | Disposable installation checks |
| --- | --- | --- | --- |
| 2026.10.4 | 3.14 | 20260930.5 | Clean, upgrade, rollback, recovery and removal |
| 2026.12.2 | 3.14 | 20261125.5 | Same drill plus Marketplace metadata and archive validation |

Each row boots seven loopback processes from packaged files. The drill upgrades a 0.2.0b1 installation with controls off and a 1.0.0b2 installation with controls on. It preserves the latter configuration while replacing the candidate component with 1.0.0b2 and then reapplying the candidate. Each restart checks the panel version, admin visibility, controls and reporter enrollment. The recovered installation rejects a disconnected reporter and accepts its replacement. Removing the entry clears the panel and inventory sensors.

These tests use synthetic states and inert update entities. They do not install real packages, reboot guests, restore a host backup or verify a third-party executor. The matrix only records the versions exercised. Run both [installed package checks](../RELEASING.md#installed-package-checks) to repeat the drill.

## Authorization review

A separate AI reviewer examined the [public 0.9 source](https://github.com/daredoole/PatchPanel/tree/ef41addd14c6980df0713b0c4b53dc5999f79f63) and tests. The review covered the reporter, direct provider requests, bridge controls and restart consent. It had no access to deployed systems. An independent human audit remains open.

| Finding | Beta response |
| --- | --- |
| Incomplete session or provider identity during confirmation | Require a connected, identified owner. Drop open confirmations after an owner or connection change. Compare the provider, device, configuration entry when present, state timestamp, versions and request options at confirmation. |
| Permission tests lacked an HA user context | Exercise a read-only denial and an owner install on an inert entity across four supported feature combinations. |
| Reporter isolation after revocation | Test two independent enrollments, reload, revoke one and verify that only the other still reports. |
| Shared bridge and Core permission | Retain the existing switch and document both capabilities. A Core restart still needs separate confirmation. Separate configuration switches remain a design option. |

Panel checks can prevent mistakes in this UI. Home Assistant and the [external executor](../BRIDGE.md) must authorize each operation independently. UI controls cannot restrict other Home Assistant clients.

## Screen-reader checks

The 1.0.0b2 demo was exercised with Orca 51.2 and Firefox 159 on a private Linux test display. Playwright drove focus and keyboard input. The check inspected Orca’s speech output with audio muted. All data and actions were simulated. This is an automated assistive-technology check. Human usability testing is still open.

To repeat on the [interactive demo](https://daredoole.github.io/PatchPanel/), start a screen reader and wait for the page introduction to finish.

1. Open **Setup** with Enter. Verify that the page heading is announced. Move to **Find a source** and type `weather`. Expect one result. The field name should not repeat for each letter.
2. Open **Docker** and focus **Install** for Media indexer. Check that both the machine-readable ID and the friendly name are announced. Press Enter and listen for the version change and backup information.
3. Confirm that the first focused control is **Cancel**. Tab to **Confirm install**, then press Escape. Focus should return to the same Install action while it is available. No install should start.

The recorded run announced one matching source and identified the Media indexer action before and after Escape. Chromium and Firefox regression tests also check search field identity across redraws and verify that Escape sends no provider request.

## Rendering measurements

Run `node tests/performance.js` with the [test dependencies](../RELEASING.md#local-checks). This 1.0.0b1 baseline used Linux x86-64, Node 24, Playwright 1.65.2 and a 1280 × 850 viewport. Values are median / 95th percentile milliseconds for synchronous view construction and layout. Each result includes 50 runs after five warmups. The benchmark excludes network, browser paint, Home Assistant startup and actual update work.

| Browser | Synthetic update entities | Home Assistant tab | Setup |
| --- | ---: | ---: | ---: |
| Chromium 159.0.8154.6 | 100 | 2.1 / 2.6 | 0.9 / 1.2 |
| Chromium 159.0.8154.6 | 1,000 | 2.3 / 3.7 | 1.2 / 1.5 |
| Chromium 159.0.8154.6 | 5,000 | 3.7 / 4.7 | 2.6 / 3.2 |
| Firefox 159.0 | 100 | 3 / 4 | 2 / 2 |
| Firefox 159.0 | 1,000 | 3 / 4 | 2 / 3 |
| Firefox 159.0 | 5,000 | 4 / 6 | 3 / 3 |

The first page rendered 60 native rows or eight discovered sources. A burst of 500 unrelated state assignments caused zero redraws. CI checks bounded rows and redraws on each run. Timing varies across hardware and is recorded for comparison.

### Comparing the accessibility changes

To compare the two releases under similar load, we ran the same benchmark four times in this order — b1, b2, b2, b1. With 5,000 simulated updates, median construction and layout times for the Home Assistant view were 7.6–7.8 ms on b1 and 7.7–7.8 ms on b2 in Chromium. Firefox took 9 ms on both. These paired runs were slower than the original baseline above for both releases.

An additional b2 check alternated a broad query and a single match 105 times per view in Setup and Home Assistant. Both browsers kept the same input, keyboard focus and backward text selection throughout. This local check used synthetic input events. It does not measure spoken feedback latency or mobile keyboard behavior.

## Catalog submission checklist

1. Verify the [publishing requirements](https://www.hacs.xyz/docs/publish/include/) and [integration structure](https://www.hacs.xyz/docs/publish/integration/). Confirm maintainer eligibility, public visibility and the current [catalog template](https://github.com/hacs/default/blob/master/.github/PULL_REQUEST_TEMPLATE.md).
2. Confirm custom installation with `daredoole/PatchPanel`. Verify the latest candidate has passing HACS and hassfest jobs with no ignored checks.
3. Publish the reviewed release after validation. Verify the attested assets and anonymous downloads. Record links to the release and both validation jobs.
4. Recheck [the integration list](https://github.com/hacs/default/blob/master/integration) for duplicates. Add only `daredoole/PatchPanel` in sorted order and validate the JSON. Complete the upstream checklist before opening a pull request.

Before promoting a stable version, review this evidence with a maintainer, run assistive-technology checks with users and confirm any public claims about third-party bridges separately.
