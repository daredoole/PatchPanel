"""Validate the assembled tree with Core's own Marketplace metadata checks."""

import json
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from homeassistant.components.marketplace.repositories.base import RepositoryManifest
from homeassistant.components.marketplace.repositories.integration import _check_loadable_manifest

from tools.build import BASE, DOMAIN, FILES, ROOT, check

metadata = RepositoryManifest.from_dict(json.loads((ROOT / "hacs.json").read_text()))
assert metadata.name == "Patch Panel" and metadata.homeassistant == "2026.10.4"
assert not metadata.content_in_root and not metadata.zip_release
assert (ROOT / "dist" / "patch_panel_reporter.py").read_bytes() == (
    ROOT / "bridge" / "patch_panel.py"
).read_bytes()
_check_loadable_manifest(BASE, DOMAIN)
with TemporaryDirectory(dir=ROOT) as temp:
    with ZipFile(ROOT / "dist" / f"patch_panel-{check()}.zip") as z:
        assert sorted(z.namelist()) == sorted(
            f"custom_components/{DOMAIN}/{name}" for name in FILES
        )
        z.extractall(temp)
    installed = Path(temp) / "custom_components" / DOMAIN
    _check_loadable_manifest(installed, DOMAIN)
    for name in FILES:
        assert (installed / name).read_bytes() == (BASE / name).read_bytes()
print("Marketplace metadata and archive passed")
