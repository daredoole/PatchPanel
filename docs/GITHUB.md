# Repository setup

Intended repository **daredoole/PatchPanel**. Suggested description *Home Assistant updates, homelab package inventory and scheduled maintenance from one admin panel.* Use the topics home-assistant, home-assistant-custom-component, hacs, homelab and maintenance.

## Bootstrap

1. Review the MIT license, contributor policies, release files and account links. Create the repository without a starter commit. Keep it private during initial review. Import main before activating rules. There is no service token, PAT or deployment key to add.
2. Enable Issues and Discussions, turn off merge commits and rebase merges, allow squash merges and auto-delete merged branches. Enable the Sponsor button. The funding file uses GitHub Sponsors and Buy Me a Coffee under daredoole.
3. In Actions select read-only default permissions and leave PR approval by Actions off. Use GitHub Actions as the Pages source. Restrict the github-pages environment to the protected main branch. Restrict v* tag creation to trusted maintainers where additional writers exist.
4. Enable private vulnerability reporting, dependency graph, Dependabot alerts and security updates, secret scanning and push protection where supported. The Security workflow supplies advanced CodeQL configuration for Python, JavaScript and Actions. Avoid concurrent CodeQL default setup. Scorecard uploads results to GitHub code scanning without publishing them to the public Scorecard API.
5. Once approved for public access, run CI, Security and Validate and verify status names. The HACS check needs a public repository. Review a test PR before enforcing all checks. In Settings → Rules → Rulesets, import [branch.json](../.github/rulesets/branch.json) and [tag.json](../.github/rulesets/tag.json) separately. They become active upon import. The rules specify no bypass users. Both files target GitHub.com.
6. The main ruleset requires a PR, resolved threads, linear history, a current branch and twelve checks. It requires zero additional approvals so a solo maintainer can merge. CODEOWNERS routes reviews. The tag ruleset prevents v* updates and deletions. Rules files have no effect until imported.

## Releases

The **Package** workflow can run a read-only build rehearsal on main. It calls CI, checks the installed and rebuilt artifacts match, and retains the files for seven days. [Rehearsal instructions](../RELEASING.md#rehearse-a-build) explain the difference between this artifact and a release.

The release workflow uses the reviewed tag commit and rejects commits outside main. It reruns CI, Validate and Security, verifies the version, packages only the integration and creates a **draft** GitHub release with checksums and build attestations in the public upstream repo. A human publishes the release. The site deploys on changes to docs, panel assets or the site build on main. After publishing a beta, update the download links on main and verify the deployed pages. The site workflow can also run manually on main. See [release checks](../RELEASING.md).

On forks or private repositories, review GitHub feature availability before enabling code scanning or importing the public status requirements. Keep the draft private until the maintenance and security review is complete.
