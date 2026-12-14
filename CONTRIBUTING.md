# Contributing to Patch Panel

Start with a small, focused pull request against main. Discuss new privileged operations before implementing them. Use [private reporting](SECURITY.md) for security issues. Follow the [code of conduct](CODE_OF_CONDUCT.md).

Set up the isolated Python environments and browser dependencies in [RELEASING.md](RELEASING.md). Run the checks there before requesting review.

## Generated policy tests

Run `npm run test:generated` after `npm ci --ignore-scripts`. The required browser job runs the same checks on every pull request and release. The tests use fast-check and synthetic Home Assistant states. They record service calls in memory and never connect to a machine.

Each run generates 1,000 examples for each of five properties. These cover confirmation after a state change, report freshness, maintenance windows, the 255-character schedule limit and provider install options. The separate deterministic tests still enforce full policy coverage.

To reproduce a failure, use the logged seed on the same commit with the same lockfile and run count. For example, run `FC_SEED=42 FC_RUNS=1000 npm run test:generated`. The limit is 50,000 examples per property. Add the smallest failing example to the deterministic test suite when fixing a regression.

## Preview the guides and demo

Run these from the project root after installing the docs dependencies. The preview listens only on this computer. Open <http://127.0.0.1:8000/> in your browser and stop the server with Ctrl+C when finished.

```sh
.docs-venv/bin/python tools/build_site.py
node tests/site.js
.docs-venv/bin/python -m http.server --bind 127.0.0.1 --directory _site 8000
```

The three Markdown guides in `docs/` also generate the Pages guides and the standalone `_site/PatchPanel-guide.html`. Open the standalone file directly to read it offline.

Run `DOC_CAPTURE=1 node tests/site.js` to regenerate the screenshots from the sample demo, then rebuild the site and rerun the test. Review the image diffs before committing them.

Keep commands, credentials and machine-specific settings out of the component. Use synthetic states. Never test against production machines. Place permission decisions in frontend/policy.js and independently enforce authorization at the bridge. Treat all device data as untrusted text. Preserve the Python and policy coverage thresholds and run both browser engines.

For visible changes, include a mobile and desktop example and check keyboard operation. Document behavior changes under Unreleased. Maintainers squash merge after all required checks pass and discussions are resolved.
