"""Offline checks for local reporter adapters, retry and delivery."""

import json
import runpy
from types import SimpleNamespace
from unittest.mock import Mock, patch

import pytest
from cryptography.fernet import Fernet

from bridge import patch_panel as app


def test_adapters(monkeypatch, tmp_path):
    run = Mock()
    monkeypatch.setattr(app.subprocess, "run", run)
    monkeypatch.setattr(app.platform, "freedesktop_os_release", Mock(side_effect=OSError))
    monkeypatch.setattr(app.Path, "is_file", lambda p: False)
    assert app.inventory()["manager"] == "unsupported"
    monkeypatch.setattr(app.Path, "is_file", lambda p: True)
    monkeypatch.setattr(app, "APT_INDEX", tmp_path)
    assert app.inventory()["count"] is None
    run.assert_not_called()
    (tmp_path / "example_Packages.lz4").write_bytes(b"index")
    run.return_value = SimpleNamespace(
        returncode=0, stdout="1 upgraded, 0 newly installed\nInst liba (2 Debian-security)"
    )
    report = app.inventory()
    assert report["manager"] == "apt" and report["security"] == report["count"] == 1
    assert run.call_args.args[0] == app.APT and "shell" not in run.call_args.kwargs
    run.return_value.stdout = "1 upgraded,\n"
    assert app.inventory()["count"] is None
    run.side_effect = OSError
    assert app.inventory()["count"] is None
    monkeypatch.setattr(app, "COMMANDS", (app.DNF,))
    run.side_effect = None
    run.return_value = SimpleNamespace(returncode=100, stdout="sample.x86_64  2  updates")
    assert app.inventory()["packages"] == ["sample.x86_64"]
    assert run.call_args.args[0] == app.DNF
    assert app.parse("dnf", 0, "") == ([], None)
    assert app.parse("dnf", 1, "") == app.parse("dnf", 100, "unknown") == (None, None)
    assert app.parse("apt", 0, "missing cache") == (None, None)
    monkeypatch.setattr(
        app.platform, "freedesktop_os_release", lambda: {"PRETTY_NAME": "Sample OS"}
    )
    assert app.inventory()["os"] == "Sample OS"


def test_credentials(tmp_path):
    path = tmp_path / "config"
    path.write_text("{}")
    path.chmod(0o644)
    with pytest.raises(ValueError, match="owner-only"):
        app.load(path)
    path.chmod(0o600)
    with pytest.raises(ValueError, match="Invalid"):
        app.load(path)
    with patch("sys.stdin.isatty", return_value=False), pytest.raises(ValueError):
        app.pair("invalid", path)
    for url in ["file:///tmp", "https://user@test", "http://example.invalid/other", "http://"]:
        with pytest.raises(ValueError):
            app.send(url, "invalid", b"")
    key = Fernet.generate_key().decode()
    with patch("http.client.HTTPSConnection") as connection:
        response = connection.return_value.getresponse.return_value
        response.status = 302
        with pytest.raises(ValueError):
            app.send("https://example.invalid", key, b"")
        connection.return_value.request.assert_called_once()
        response.status = 200
        response.read.return_value = Fernet(key).encrypt(b"wrong receipt")
        with pytest.raises(ValueError):
            app.send("https://example.invalid", key, b"")


def test_cli(tmp_path, monkeypatch):
    path = tmp_path / "config"
    monkeypatch.setattr(app, "CONFIG", path)
    monkeypatch.setattr(app, "inventory", lambda: {})

    def cli(*args):
        monkeypatch.setattr(app.sys, "argv", ["reporter", *args])
        return app.main()

    assert cli("check") == 0
    with patch.object(app, "pair") as pair:
        assert cli("pair", "https://example.invalid") == 0
        pair.assert_called_once()
        assert cli("pair") == 0
        pair.assert_called_with("http://homeassistant.local:8123", path)
    path.write_text(json.dumps({"address": "http://example.invalid", "key": "test"}))
    path.chmod(0o600)
    with pytest.raises(SystemExit):
        cli("pair", "https://example.invalid")
    with patch.object(app, "send") as send:
        assert cli("once") == 0
        send.side_effect = ValueError
        with pytest.raises(ValueError):
            cli("once")
        send.side_effect = [ValueError, None]
        with (
            patch("time.sleep", side_effect=[None, KeyboardInterrupt]) as sleep,
            pytest.raises(KeyboardInterrupt),
        ):
            cli("run")
        assert [c.args[0] for c in sleep.call_args_list] == [15, 300]
    with (
        patch("pathlib.Path.home", return_value=tmp_path),
        pytest.raises(SystemExit, match="Unable"),
    ):
        monkeypatch.setattr(app.sys, "argv", ["reporter", "once"])
        runpy.run_path(app.__file__, run_name="__main__")


def test_cached_queries(monkeypatch, tmp_path):
    run = Mock(
        return_value=SimpleNamespace(returncode=100, stdout="app.noarch 2 updates", stderr="")
    )
    monkeypatch.setattr(app.subprocess, "run", run)
    monkeypatch.setattr(app.Path, "is_file", lambda p: str(p) == "/usr/bin/dnf")
    assert app.inventory()["packages"] == ["app.noarch"]
    assert run.call_args.args == (app.DNF4,)
    monkeypatch.setattr(app.Path, "is_file", lambda p: str(p) == "/usr/bin/pacman")
    monkeypatch.setattr(app, "PACMAN_INDEX", tmp_path)
    assert app.inventory()["count"] is None
    (tmp_path / "core.db").write_bytes(b"index")
    run.return_value = SimpleNamespace(returncode=1, stdout="", stderr="missing database")
    assert app.inventory()["count"] is None
    run.return_value.stderr = ""
    assert app.inventory()["count"] == 0
    run.return_value = SimpleNamespace(returncode=0, stdout="example\nfoo++\n", stderr="")
    assert app.inventory()["packages"] == ["example", "foo++"]
    assert run.call_args.args == (app.PACMAN,)
    assert app.parse("pacman", 0, "malformed input") == (None, None)
