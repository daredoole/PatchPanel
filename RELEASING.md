# Release verification

Start with [repository settings](docs/GITHUB.md). The release tag for this version is `v1.0.0`. The draft workflow attests the ZIP, standalone reporter and checksum file. Verify each with `gh attestation verify <file> --repo daredoole/PatchPanel`.

## Local checks

Use Python 3.14, uv, Node 24 and npm. Keep test dependencies outside the component. These commands assume an isolated working directory.

```sh
uv venv --python 3.14
uv pip install -r requirements_test.txt
uv venv --python 3.14 .current
uv pip install --python .current/bin/python homeassistant==2026.12.2 home-assistant-frontend==20261125.5 aiogithubapi==26.0.0
.venv/bin/ruff check custom_components tests tools
.venv/bin/ruff format --check custom_components tests tools
.venv/bin/mypy
.venv/bin/python -m pytest -q
PYTHONPATH=. .current/bin/python tests/current.py
npm ci --ignore-scripts
npm audit
node_modules/.bin/playwright install chromium firefox
node --test --experimental-test-coverage --test-coverage-lines=100 --test-coverage-branches=100 --test-coverage-functions=100 tests/policy.test.js
npm run test:generated
node --test tests/workspace.test.js
node tests/browser.js
BROWSER=firefox node tests/browser.js
node tests/performance.js
uv venv --python 3.14 .docs-venv
uv pip install --python .docs-venv/bin/python --require-hashes -r requirements_docs.txt
.docs-venv/bin/python tools/build_site.py
node tests/site.js
.current/bin/python tools/build.py
PYTHONPATH=. .current/bin/python tests/marketplace.py
(cd dist && sha256sum -c SHA256SUMS)
bash tests/installed.sh
gitleaks dir custom_components --redact
```

The config-entry tests run against Home Assistant 2026.10.4. The second environment tests the 2026.12.2 panel registry, Marketplace manifest loader and installed release. The browser suite intercepts requests and uses synthetic state. It requires 95% executed source ranges in Chromium. This measure differs from branch coverage.

## Installed package checks

Run `bash tests/installed.sh` from a full Git checkout after building the ZIP. It needs Bash, Git, tar, unzip, sha256sum and the `.current` environment. For a shallow clone, fetch the history through the 0.2 beta first.

Run `HA_ENV=.venv bash tests/installed.sh` as well. Each runtime boots seven isolated Home Assistant processes on loopback. The drill performs a clean install, upgrades from 0.2.0b1 with controls off and from 1.0.0b3 with controls on, then restores the older component and reapplies the candidate while keeping the same configuration. It verifies the admin boundary, control preference, panel assets, authenticated reports, reload and removal. After recovery it revokes a reporter, checks that its reports are refused and pairs a replacement. The drill touches no live installation.

Check the [release evidence and catalog checklist](docs/release-readiness.md) before deciding on a stable release. Keep test credentials and temporary Home Assistant configurations out of Git.

Tag builds repeat these tests. CI passes the SHA-256 digest of the tested checksum file to the release workflow. Both the independent rebuild and the downloaded artifact must contain exactly the expected ZIP, reporter and checksums. Each stage recomputes the file hashes and compares the checksum file with CI before the draft can be attested. A failed comparison stops the release.

## Rehearse a build

Run **Actions → Package → Run workflow** on `main`, or run `gh workflow run package.yml --ref main`. The workflow has read-only repository permissions and uses the version in the manifest. It runs CI, reproduces the checked files and uploads a seven-day Actions artifact named `patch-panel`. It cannot create a tag, attestation or release. A rehearsal is a test build. Use the tag workflow for release provenance.

## Before publishing

1. Confirm the repository name, maintainer, issue tracker and MIT license. Update manifest links if the destination changes. Review all published files, tags and dependency changes. Enable private security reports and protect the release branch.
2. Keep exactly one integration under custom_components. Keep the manifest, module asset versions and Python version constant synchronized. Build twice and compare the checksums. Review contents and scan the exact release. Local builds are unsigned. Tag builds produce GitHub artifact attestations.
3. Run all CI checks, including Hassfest and the HACS repository action. The HACS action requires a public repository. CI is read-only. Release permissions are isolated to the draft job.
4. Add the public repository to Marketplace as a custom integration in a disposable Home Assistant instance. Verify the sidebar as owner, admin and standard user, update from the previous version when available, reload, remove and restore. Confirm that no controls are enabled out of the box. Exercise a separately approved disposable bridge with non-production targets before enabling real execution.
5. Tag the reviewed version and mark beta builds as pre-releases. Publish release notes with limits, recovery instructions and attested checksums. Marketplace installs from the integration tree. The ZIP is for manual installation only. Catalog inclusion is a separate review.

After publication, verify anonymous downloads of all three assets against the tested files. Update the release and asset links in the README, `docs/index.html` and `docs/getting-started.md` through a pull request to main. The Docs and demo workflow deploys from main. Check the release link on the live demo and verify both the online and offline guides.

See [Marketplace installation](https://www.home-assistant.io/integrations/marketplace/) and [integration repository requirements](https://www.hacs.xyz/docs/publish/integration/).
