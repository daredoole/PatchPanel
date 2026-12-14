"""Standalone Linux inventory reporter. This program accepts no inbound connections."""

import argparse
import base64
import bz2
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
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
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


# Optional local matching. Never pass feed data to a command or use feed-supplied URLs.
RELEASES = {
    "debian/bookworm": "Debian GNU/Linux 12",
    "debian/trixie": "Debian GNU/Linux 13",
    "ubuntu/jammy": "Ubuntu 22.04 LTS",
    "ubuntu/noble": "Ubuntu 24.04 LTS",
    "ubuntu/resolute": "Ubuntu 26.04 LTS",
}
PRIORITIES = ("critical", "high", "medium", "unknown", "low", "negligible")
CVE = re.compile(r"CVE-[0-9]{4}-[0-9]{4,12}")
PACKAGE = re.compile(r"[a-z0-9][a-z0-9+.\-]{0,95}")
VERSION = re.compile(r"(?:[0-9]{1,10}:)?[0-9][A-Za-z0-9.+:~\-]{0,110}")
QUERY = (
    "/usr/bin/dpkg-query",
    "-W",
    "-f=${db:Status-Status}\\t${Package}\\t${Version}\\t${source:Package}\\t${source:Version}\\n",
)


def part_order(left, right):
    # Debian Policy 5.6.12. Alternate modified ASCII and numeric runs.
    def rank(c):
        if c == "~":
            return -1
        if not c or c.isdigit():
            return 0
        return ord(c) if c.isalpha() else ord(c) + 256

    while left or right:
        while rank(left[:1]) or rank(right[:1]):
            diff = rank(left[:1]) - rank(right[:1])
            if diff:
                return diff
            left, right = left[1:], right[1:]
        lnum = re.match(r"[0-9]*", left)[0]
        rnum = re.match(r"[0-9]*", right)[0]
        diff = int(lnum or "0") - int(rnum or "0")
        if diff:
            return diff
        left, right = left[len(lnum) :], right[len(rnum) :]
    return 0


def version_order(left, right):
    def split(v):
        epoch, sep, rest = v.partition(":")
        upstream, dash, rev = (rest if sep else v).rpartition("-")
        return (int(epoch) if sep else 0, upstream if dash else rev, rev if dash else "0")

    le, lu, lr = split(left)
    re_, ru, rr = split(right)
    return le - re_ or part_order(lu, ru) or part_order(lr, rr)


def installed_versions(release, rows):
    versions = {}
    for line in rows.splitlines():
        record = line.split("\t")
        if len(record) != 5 or record[0] != "installed":
            continue
        name, version = record[3:5] if release.startswith("debian/") else record[1:3]
        if PACKAGE.fullmatch(name) and VERSION.fullmatch(version):
            if name not in versions or version_order(version, versions[name]) < 0:
                versions[name] = version
    if not versions:
        raise ValueError("No installed versions")
    return versions


def elements(path):
    # Accept only bounded, UTF-8 vendor XML. Reject declarations, entities and DTDs.
    if path.stat().st_size > 24 * 1024**2:
        raise ValueError("Feed too large")
    parser = ET.XMLPullParser(events=("start", "end"))
    depth = size = 0
    last = b""
    with bz2.open(path, "rb") as stream:
        while chunk := stream.read(65536):
            size += len(chunk)
            if size > 256 * 1024**2 or b"<!" in last + chunk or b"\0" in chunk:
                raise ValueError("Unsupported XML")
            last = chunk[-1:]
            parser.feed(chunk)
            for event, node in parser.read_events():
                if event == "start":
                    depth += 1
                    if depth > 32:
                        raise ValueError("Excessive nesting")
                    node.tag = node.tag.split("}")[-1]
                else:
                    if depth == 3:
                        yield node
                        node.clear()
                    depth -= 1
    parser.close()


def read_oval(path, release):
    """Extract a conservative subset of Debian CVE and Ubuntu USN version tests."""
    platform_name = RELEASES[release]
    debian = release.startswith("debian/")
    stamp = 0
    refs, tests, names, fixed, variables = {}, {}, {}, {}, {}
    for el in elements(path):
        tag = el.tag
        uid = el.get("id")
        if tag == "timestamp":
            dt = datetime.fromisoformat(el.text)
            stamp = int((dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)).timestamp())
        elif tag == "definition" and el.get("class") == ("vulnerability" if debian else "patch"):
            if el.findtext("metadata/affected/platform") != platform_name or el.findall(
                ".//*[@negate='true']"
            ):
                continue
            criteria = el.findall(".//criterion")
            if debian:
                if len(criteria) != 3 or criteria[1].get("comment") != "all architecture":
                    continue
                pairs = [
                    (v.get("ref_id", ""), "unknown")
                    for v in el.findall("metadata/reference[@source='CVE']")
                ]
            else:
                if len(criteria) != 1:
                    continue
                pairs = [
                    (v.text or "", v.get("priority", "unknown"))
                    for v in el.findall("metadata/advisory/cve")
                ]
            key = criteria[-1].get("test_ref")
            refs.setdefault(key, set()).update(
                (c, p if p in PRIORITIES else "unknown") for c, p in pairs if CVE.fullmatch(c)
            )
        elif tag == "dpkginfo_test" and uid in refs:
            tests[uid] = (el.find("object").get("object_ref"), el.find("state").get("state_ref"))
        elif tag == "dpkginfo_object":
            name = el.find("name")
            names[uid] = name.text if debian else name.get("var_ref")
        elif tag == "dpkginfo_state":
            value = el.find("evr[@operation='less than'][@datatype='debian_evr_string']")
            if (
                value is not None
                and VERSION.fullmatch(value.text)
                and value.text not in ("0", "0:0")
            ):
                fixed[uid] = value.text
        elif tag == "constant_variable":
            variables[uid] = [v.text for v in el.findall("value") if PACKAGE.fullmatch(v.text)]
    index = {}
    for key, (obj, state) in tests.items():
        name = names.get(obj)
        if name and state in fixed and refs[key]:
            for package in (
                [name] if debian and PACKAGE.fullmatch(name) else variables.get(name, ())
            ):
                index.setdefault(package, []).append((fixed[state], refs[key]))
    if not stamp or not index:
        raise ValueError("Missing matching definitions")
    return stamp, index


def match_oval(release, versions, feed, limit=8):
    published, index = feed
    found = {}
    for package, current in versions.items():
        for fixed, refs in index.get(package, ()):
            if version_order(current, fixed) < 0:
                for cve, priority in refs:
                    key = (cve, package)
                    if key not in found or version_order(found[key][3], fixed) < 0:
                        found[key] = [cve, package, current, fixed, priority]
    matches = sorted(
        found.values(), key=lambda r: (PRIORITIES.index(r[4]), -int(r[0][4:8]), r[0], r[1])
    )
    return dict(source=release, published=published, total=len(found), findings=matches[:limit])


def local_report(path):
    data = inventory()
    if not path:
        return data
    try:
        distro = platform.freedesktop_os_release()
        release = distro["ID"] + "/" + distro["VERSION_CODENAME"]
        feed = read_oval(path, release)
        output = subprocess.check_output(  # noqa: S603 - fixed absolute dpkg-query and constant arguments
            QUERY, timeout=30, text=True, env={"PATH": "/usr/bin:/bin", "LC_ALL": "C"}
        )
        data["advisories"] = match_oval(release, installed_versions(release, output), feed)
    except (
        ValueError,
        OSError,
        EOFError,
        LookupError,
        AttributeError,
        TypeError,
        ET.ParseError,
        subprocess.SubprocessError,
    ):
        data["advisories"] = None
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--oval", type=Path, help="Optional local vendor .xml.bz2 advisory file")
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
        print(json.dumps(local_report(args.oval), indent=2))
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
            send(config["address"], config["key"], json.dumps(local_report(args.oval)).encode())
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
