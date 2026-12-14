"""Small synthetic OVAL inputs only. No external feeds or actual package commands."""

import bz2
from unittest.mock import Mock

import pytest

from bridge import patch_panel as app
from custom_components.patch_panel.sensor import valid_advisories

DEB = "debian/bookworm"
UB = "ubuntu/noble"
ROWS = "installed\tlibsample\t1.1-1+b2\tsample\t1.1-1\n"
CVE = "CVE-2099-1234"


def fixture(release):
    deb = release == DEB
    tag = "vulnerability" if deb else "patch"
    criteria = '<criterion/><criterion comment="all architecture"/>' if deb else ""
    obj = "<name>sample</name>" if deb else '<name var_ref="v"/>'
    return f"""<oval_definitions xmlns="urn:test">
    <generator><timestamp>2026-01-01T00:00:00</timestamp></generator>
    <definitions><definition class="{tag}"><metadata>
    <affected><platform>{app.RELEASES[release]}</platform></affected>
    <reference source="CVE" ref_id="{CVE}"/>
    <advisory><cve priority="high">{CVE}</cve></advisory></metadata>
    <criteria>{criteria}<criterion test_ref="t"/></criteria></definition></definitions>
    <tests><dpkginfo_test id="t"><object object_ref="o"/><state state_ref="s"/></dpkginfo_test></tests>
    <objects><dpkginfo_object id="o">{obj}</dpkginfo_object></objects>
    <states><dpkginfo_state id="s"><evr datatype="debian_evr_string" operation="less than">1.1-2</evr></dpkginfo_state></states>
    <variables><constant_variable id="v"><value>libsample</value></constant_variable></variables></oval_definitions>"""


def test_version_backports():
    for old, new in [
        ("1~rc1", "1"),
        ("1", "1a"),
        ("1a", "1+"),
        ("0:99", "1:1"),
        ("1.0-2", "1.0-10"),
        ("1.0-1+deb12u1", "1.0-1+deb12u2"),
        ("1a2", "1a10"),
        ("1-0ubuntu1", "1-0ubuntu1.1"),
    ]:
        assert app.version_order(old, new) < 0
        assert app.version_order(new, old) > 0
    assert app.version_order("1.01", "0:1.1-0") == 0


@pytest.mark.parametrize("release", [DEB, UB])
def test_version_scope(release, tmp_path):
    path = tmp_path / "data"
    path.write_bytes(bz2.compress(fixture(release).encode()))
    feed = app.read_oval(path, release)
    packages = app.installed_versions(release, ROWS + ROWS + "bad\ninstalled\t!\t3\t/\t4\n")
    info = app.match_oval(release, packages, feed)
    assert info["total"] == 1 and valid_advisories(info)
    assert info["findings"][0][1:3] == (
        ["sample", "1.1-1"] if release == DEB else ["libsample", "1.1-1+b2"]
    )
    for package in packages:
        assert app.match_oval(release, {package: "1.1-2+deb12u2"}, feed)["total"] == 0
        changed = (feed[0], {package: feed[1][package] * 2 + [("1.1-3", {(CVE, "high")})]})
        assert app.match_oval(release, packages, changed)["findings"][0][3] == "1.1-3"
    for field, v in [
        ("source", "other"),
        ("published", True),
        ("total", False),
        ("total", 12),
        ("findings", [{}]),
        ("findings", [[CVE, "<bad>", "1", "2", "low"]]),
        ("findings", [[CVE, "sample", "1", "2", "urgent"]]),
    ]:
        assert not valid_advisories({**info, field: v})
    assert not valid_advisories(dict(info, unknown=True))


def test_reject_malformed(tmp_path):
    a, b = fixture(DEB), fixture(UB)
    path = tmp_path / "feed"
    for text in [
        "<root>" * 33,
        "<!DOCTYPE xml>",
        a.replace("all architecture", "amd64"),
        a.replace("12", "10"),
        a.replace("1.1-2", "0:0"),
        a.replace("less than", "equals"),
        b.replace("<criteria>", "<criteria><criterion/>"),
    ]:
        path.write_bytes(bz2.compress(text.encode()))
        with pytest.raises(ValueError):
            app.read_oval(path, UB if "Ubuntu" in text else DEB)
    with path.open("wb") as out:
        out.truncate(250000000)
    with pytest.raises(ValueError):
        app.read_oval(path, DEB)
    with pytest.raises(ValueError):
        app.installed_versions(UB, "")


def test_optional_feed(tmp_path, monkeypatch):
    path = tmp_path / "advisory.xml.bz2"
    monkeypatch.setattr(app, "inventory", lambda: {"manager": "apt"})
    monkeypatch.setattr(
        app.platform,
        "freedesktop_os_release",
        lambda: {"ID": "debian", "VERSION_CODENAME": "bookworm"},
    )
    fixed = Mock(return_value=ROWS)
    monkeypatch.setattr(app.subprocess, "check_output", fixed)
    assert app.local_report(path)["advisories"] is None
    fixed.assert_not_called()
    path.write_bytes(bz2.compress(fixture(DEB).encode()))
    assert app.local_report(path)["advisories"]["total"] == 1
    assert fixed.call_args.args == (app.QUERY,)
