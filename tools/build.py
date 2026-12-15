"""Build a deterministic manual install archive from a strict file list."""

import argparse
import ast
import hashlib
import json
import re
from pathlib import Path
from zipfile import ZIP_STORED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
DOMAIN = "patch_panel"
BASE = ROOT / "custom_components" / DOMAIN
FILES = (
    "__init__.py",
    "config_flow.py",
    "bridge.py",
    "sensor.py",
    "manifest.json",
    "strings.json",
    "translations/en.json",
    "translations/es.json",
    "brand/icon.png",
    "brand/icon@2x.png",
    "frontend/panel.js",
    "frontend/policy.js",
    "frontend/workspace.js",
    "frontend/panel.css",
    "frontend/update.svg",
    "frontend/waves.svg",
)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def check():
    require(not BASE.is_symlink() and not BASE.parent.is_symlink(), "Unsafe source")
    for f in BASE.rglob("*"):
        require(not f.is_symlink(), "Link detected")
        if "__pycache__" in f.parts and f.suffix == ".pyc":
            continue
        if f.is_dir():
            continue
        require(f.relative_to(BASE).as_posix() in FILES, "Unlisted file")
    for name in FILES:
        path = BASE / name
        require(path.is_file() and path.stat().st_size < 100000, "Missing or oversized file")
        if name.endswith(".png"):
            require(path.read_bytes().startswith(b"\x89PNG\r\n\x1a\n"), "Invalid icon")
            continue
        source = path.read_text()
        require(
            not re.search(
                r"(?i)(?:private key|ssh-|192\.168\.|\.home\.arpa|/root/|/home/|authorization:|bearer |useast01|ct110|prox-host)",
                source,
            ),
            "Unexpected private data",
        )
        if name.endswith(".json"):
            json.loads(source)
        if name.endswith(".py"):
            for node in ast.walk(ast.parse(source)):
                if isinstance(node, (ast.Import, ast.ImportFrom)):
                    imports = (
                        [n.name for n in node.names]
                        if isinstance(node, ast.Import)
                        else [node.module or ""]
                    )
                    require(
                        all(
                            n.split(".")[0]
                            in (
                                "homeassistant",
                                "pathlib",
                                "probatio",
                                "",
                                "bridge",
                                "asyncio",
                                "base64",
                                "hashlib",
                                "hmac",
                                "time",
                                "collections",
                                "datetime",
                                "typing",
                                "json",
                                "re",
                                "aiohttp",
                                "cryptography",
                            )
                            for n in imports
                        ),
                        "Review dependency",
                    )
        if name.endswith(".js"):
            require(
                not re.search(
                    r"innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\s*\(|\bFunction\s*\(|fetch\s*\(|WebSocket|XMLHttpRequest|https?://|callWS|sendBeacon",
                    source,
                ),
                "Review new browser capability",
            )
    require(
        (BASE / "strings.json").read_bytes() == (BASE / "translations/en.json").read_bytes(),
        "Translation mismatch",
    )
    manifest = json.loads((BASE / "manifest.json").read_text())
    require(manifest["domain"] == DOMAIN and manifest["requirements"] == [], "Manifest mismatch")
    require(
        manifest["name"] == json.loads((ROOT / "hacs.json").read_text())["name"],
        "Repository mismatch",
    )
    version = manifest["version"]
    require(re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+(?:b[0-9]+)?", version), "Invalid version")
    require(
        f'VERSION = "{version}"' in (BASE / "__init__.py").read_text()
        and (BASE / "frontend/panel.js").read_text().count("?v=" + version) == 3,
        "Asset version mismatch",
    )
    return version


def build(tag=None):
    version = check()
    require(tag is None or tag == "v" + version, "Tag does not match manifest")
    dist = ROOT / "dist"
    dist.mkdir(exist_ok=True)
    target = dist / f"patch_panel-{version}.zip"
    with ZipFile(target, "w") as z:
        for name in sorted(FILES):
            info = ZipInfo(f"custom_components/{DOMAIN}/{name}")
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            z.writestr(info, (BASE / name).read_bytes(), compress_type=ZIP_STORED)
    with ZipFile(target) as z:
        require(z.testzip() is None and len(z.namelist()) == len(FILES), "Broken archive")
    checksum = hashlib.sha256(target.read_bytes()).hexdigest()
    reporter = ROOT / "bridge" / "patch_panel.py"
    require(
        not reporter.is_symlink() and not reporter.parent.is_symlink(), "Unsafe reporter source"
    )
    ast.parse(reporter.read_text(), feature_version=(3, 11))
    program = dist / "patch_panel_reporter.py"
    program.write_bytes(reporter.read_bytes())
    digest = hashlib.sha256(program.read_bytes()).hexdigest()
    (dist / "SHA256SUMS").write_text(f"{checksum}  {target.name}\n{digest}  {program.name}\n")
    print(target.name, checksum, target.stat().st_size, "bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--tag")
    build(parser.parse_args().tag)
