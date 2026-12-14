# Contributing to Patch Panel

Start with a small, focused pull request against main. Discuss new privileged operations before implementing them. Use [private reporting](SECURITY.md) for security issues. Follow the [code of conduct](CODE_OF_CONDUCT.md).

Set up the two isolated Python environments and browser dependencies in [RELEASING.md](RELEASING.md). Run the checks there before requesting review. Build the local demo with `python tools/build_site.py` and test with `node tests/site.js`. Set `DOC_CAPTURE=1` while running the site test to update the screenshot.

Keep commands, credentials and machine-specific settings out of the component. Use synthetic states. Never test against production machines. Place permission decisions in frontend/policy.js and independently enforce authorization at the bridge. Treat all device data as untrusted text. Preserve the Python and policy coverage thresholds and run both browser engines.

For visible changes, include a mobile and desktop example and check keyboard operation. Document behavior changes under Unreleased. Maintainers squash merge after all required checks pass and discussions are resolved.
