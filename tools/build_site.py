"""Build the offline demo from an explicit list of public assets."""

from pathlib import Path
from shutil import copyfile

ROOT = Path(__file__).resolve().parents[1]
component = ROOT / "custom_components/patch_panel"
out = ROOT / "_site"
out.mkdir(exist_ok=True)
for asset in ("panel.js", "panel.css", "policy.js"):
    copyfile(component / "frontend" / asset, out / asset)
copyfile(component / "brand/icon.png", out / "icon.png")
for asset in ("index.html", "demo.js", "demo.css"):
    copyfile(ROOT / "docs" / asset, out / asset)
