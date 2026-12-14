# Beta verification

Start with [repository settings](docs/GITHUB.md). The release tag for this beta is `v0.1.0b1`. The draft workflow attests both the ZIP and the checksum file. Verify provenance after publication with `gh attestation verify dist/patch_panel-0.1.0b1.zip --repo daredoole/PatchPanel`.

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
node tests/browser.js
BROWSER=firefox node tests/browser.js
uv venv --python 3.14 .docs-venv
uv pip install --python .docs-venv/bin/python --require-hashes -r requirements_docs.txt
.docs-venv/bin/python tools/build_site.py
node tests/site.js
.current/bin/python tools/build.py
PYTHONPATH=. .current/bin/python tests/marketplace.py
(cd dist && sha256sum -c SHA256SUMS)
gitleaks dir custom_components --redact
```

The full HA config-entry test runs against the HA version pinned by the test plug-in, 2026.10.4. The second environment exercises the 2026.12.2 panel registry and Marketplace manifest loader. Static HTTP registration is mocked in the second environment. The UI suite intercepts requests and uses synthetic HA state. It gates executed source ranges in Chromium at 95%. Source-range coverage differs from branch coverage. No real service calls, hardware tests, updates or restarts are part of these tests.

## Before publishing

1. Confirm the repository name, maintainer, issue tracker and MIT license. Update manifest links if the destination changes. Review all published files, tags and dependency changes. Enable private security reports and protect the release branch.
2. Keep exactly one integration under custom_components. Keep the manifest, module asset versions and Python version constant synchronized. Build twice and compare the checksums. Review contents and scan the exact release. Local builds are unsigned. Tag builds produce GitHub artifact attestations.
3. Run all CI checks, including Hassfest and the HACS repository action. The HACS action requires a public repository. CI is read-only. Release permissions are isolated to the draft job.
4. Add the public repository to Marketplace as a custom integration in a disposable Home Assistant instance. Verify the sidebar as owner, admin and standard user, update from the previous version when available, reload, remove and restore. Confirm that no controls are enabled out of the box. Exercise a separately approved disposable bridge with non-production targets before enabling real execution.
5. Tag the reviewed version and mark beta builds as pre-releases. Publish release notes with limits, recovery instructions and attested checksums. Marketplace installs from the integration tree. The ZIP is for manual installation only. Catalog inclusion is a separate review.

See [Marketplace installation](https://www.home-assistant.io/integrations/marketplace/) and [integration repository requirements](https://www.hacs.xyz/docs/publish/integration/).
