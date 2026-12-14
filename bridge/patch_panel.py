"""Standalone Linux inventory reporter. This program accepts no inbound connections."""

import argparse
import base64
import getpass
import hashlib
import hmac
import http.client
import json
import os
import platform
import re
import secrets
import stat
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.parse import urlsplit

from cryptography.fernet import Fernet, InvalidToken

CONFIG = Path.home() / ".config" / "patch-panel" / "machine.json"
APT_INDEX = Path("/var/lib/apt/lists")
PACMAN_INDEX = Path("/var/lib/pacman/sync")
NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._+:-]{0,119}")
APT = (
    "/usr/bin/apt-get",
    "-s",
    "-o",
    "Debug::NoLocking=1",
    "-o",
    "Dir::Cache::pkgcache=",
    "-o",
    "Dir::Cache::srcpkgcache=",
    "upgrade",
)
DNF = ("/usr/bin/dnf5", "--cacheonly", "-q", "check-upgrade")
DNF4 = ("/usr/bin/dnf", "--cacheonly", "-q", "check-update")
PACMAN = ("/usr/bin/pacman", "-Quq")
MANAGERS = {APT: "apt", DNF: "dnf", DNF4: "dnf", PACMAN: "pacman"}
COMMANDS = tuple(MANAGERS)
FAILURES = (OSError, ValueError, InvalidToken, http.client.HTTPException)


def parse(manager, code, output):
    if manager == "pacman":
        if code == 1 and not output.strip():
            return [], None
        names = output.splitlines()
        if code == 0 and names and all(NAME.fullmatch(name) for name in names):
            return names, None
    if manager == "apt" and code == 0 and (summary := re.search(r"^(\d+) upgraded,", output, re.M)):
        rows = [line.split() for line in output.splitlines() if line.startswith("Inst ")]
        names = [r[1] for r in rows if len(r) > 1]
        if len(names) == len(rows) == int(summary[1]):
            return names, sum("-security" in " ".join(r).lower() for r in rows)
    if manager == "dnf":
        if code == 0:
            return [], None
        if code == 100:
            names = re.findall(
                r"^(\S+\.(?:x86_64|noarch|i686|aarch64|ppc64le|s390x|riscv64))\s+", output, re.M
            )
            if names:
                return names, None
    return None, None


def inventory():
    try:
        osname = platform.freedesktop_os_release()["PRETTY_NAME"]
    except (OSError, KeyError):
        osname = "Linux"
    osname = re.sub(r"[^A-Za-z0-9 ._()+/-]", "", osname)[:80] or "Linux"
    result = {
        "os": osname,
        "manager": "unsupported",
        "count": None,
        "security": None,
        "reboot": None,
        "packages": [],
    }
    for command in COMMANDS:
        if not Path(command[0]).is_file():
            continue
        manager = MANAGERS[command]
        result["manager"] = manager
        if manager == "apt":
            result["reboot"] = Path("/run/reboot-required").exists()
        try:
            # On a clean container APT reports zero upgrades even without an index.
            if manager == "apt" and not any(
                p.stat().st_size for p in APT_INDEX.glob("*_Packages*")
            ):
                break
            if manager == "pacman" and not any(p.stat().st_size for p in PACMAN_INDEX.glob("*.db")):
                break
            # Only fixed local simulations. Never pass HA data to a subprocess.
            run = subprocess.run(  # noqa: S603
                command,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                cwd="/",
                env={"PATH": "/usr/bin:/bin", "LC_ALL": "C", "HOME": str(Path.home())},
                timeout=60,
                check=False,
                encoding="utf-8",
                errors="replace",
            )
        except (OSError, subprocess.TimeoutExpired):
            break
        # pacman uses exit 1 for both an empty result and query errors.
        if manager == "pacman" and run.stderr.strip():
            break
        names, security = parse(manager, run.returncode, run.stdout)
        if names is not None:
            result.update(
                count=len(names),
                security=security,
                packages=[n for n in names if NAME.fullmatch(n)][:50],
            )
        break
    return result


def route(key):
    # Derive a public routing identifier from the randomly generated machine key.
    return (
        "pp2_" + hmac.digest(base64.urlsafe_b64decode(key), b"patch-panel/v2/route", "sha256").hex()
    )


def fingerprint(key: str) -> str:
    # Keep the short confirmation code independent of public webhook identifiers.
    return hmac.digest(base64.urlsafe_b64decode(key), b"patch-panel/v2/verify", "sha256").hex()[:12]


def send(address, key, plain):
    url = urlsplit(address)
    if (
        url.scheme not in ("http", "https")
        or not url.hostname
        or url.username is not None
        or url.path not in ("", "/")
        or url.query
        or url.fragment
        or any(ord(c) <= 32 for c in address)
    ):
        raise ValueError("Expected a local HTTP(S) origin")
    cipher = Fernet(key.encode("ascii"))
    data = cipher.encrypt(plain)
    transport = http.client.HTTPSConnection if url.scheme == "https" else http.client.HTTPConnection
    conn = transport(url.hostname, url.port, timeout=12)
    try:
        conn.request(
            "POST",
            "/api/webhook/" + route(key),
            body=data,
            headers={"Content-Type": "application/octet-stream"},
        )
        response = conn.getresponse()
        if (
            response.status != 200
            or cipher.decrypt(response.read(512), ttl=120)
            != b"accepted:" + hashlib.sha256(data).digest()
        ):
            raise ValueError("Report was not acknowledged")
    finally:
        conn.close()


def pair(address, path):
    if not sys.stdin.isatty():
        raise ValueError("An interactive terminal is required")
    invitation = getpass.getpass("Five-minute invitation from Home Assistant: ").strip()
    secret = secrets.token_bytes(32)
    key = base64.urlsafe_b64encode(secret).decode()
    send(address, invitation, secret)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", dir=path.parent, delete=False) as tmp:
        json.dump({"address": address, "key": key}, tmp)
    os.replace(tmp.name, path)
    print("Enter this machine verification code in Home Assistant:", fingerprint(key))
    print("After saving in Home Assistant, start the reporter with the run command.")


def load(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd) as f:
        meta = os.fstat(fd)
        if not stat.S_ISREG(meta.st_mode) or meta.st_uid != os.getuid() or meta.st_mode & 0o077:
            raise ValueError("Expected owner-only configuration")
        config = json.load(f)
    if not isinstance(config, dict) or not all(
        isinstance(config.get(k), str) for k in ("address", "key")
    ):
        raise ValueError("Invalid configuration")
    return config


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    enroll = commands.add_parser("pair", help="Enroll this machine")
    enroll.add_argument(
        "address",
        nargs="?",
        default="http://homeassistant.local:8123",
        help="HA origin, defaults to homeassistant.local on your LAN",
    )
    enroll.add_argument("--replace", action="store_true", help="Replace an existing local pairing")
    commands.add_parser("check", help="Show the local inventory without sending it")
    commands.add_parser("once", help="Report once")
    commands.add_parser("run", help="Report every five minutes")
    args = parser.parse_args()
    if args.action == "check":
        print(json.dumps(inventory(), indent=2))
        return 0
    if args.action == "pair":
        if CONFIG.exists() and not args.replace:
            parser.error(
                "Already paired. Disconnect the old device first, then use pair --replace."
            )
        pair(args.address, CONFIG)
        return 0
    delay = 15
    while True:
        config = load(CONFIG)
        try:
            send(config["address"], config["key"], json.dumps(inventory()).encode())
        except FAILURES:
            if args.action == "once":
                raise
            print(
                "No verified receipt. Check pairing, local connectivity and clocks.",
                file=sys.stderr,
            )
            time.sleep(delay)
            delay = min(300, delay * 2)
        else:
            print("Inventory accepted.", flush=True)
            if args.action == "once":
                return 0
            delay = 15
            time.sleep(300)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except FAILURES:
        sys.exit(
            "Unable to pair or report. Check the local URL, file permissions, invitation and clocks."
        )
