# Patch Panel reporter

Follow the [pairing walkthrough](../docs/getting-started.md#pair-a-linux-machine) first. Use an ordinary Linux account, Python 3.11 or newer, and a supported distribution package for Python cryptography. The source file is `patch_panel.py`. Releases include the identical program as `patch_panel_reporter.py`. There is no listener or remote action interface.

| Command | Behavior |
| --- | --- |
| `check` | Print the exact local report without network access |
| `pair ADDRESS` | Enter the five-minute invitation at a hidden prompt |
| `once` | Send one inventory and check the authenticated receipt |
| `run` | Send an inventory every five minutes with bounded retry delays |

## Optional user service

Place the verified release program at `~/.local/lib/patch-panel/patch_panel_reporter.py`. Pair it and check `once` from the same user account. If your distribution provides systemd user sessions, save this example as `~/.config/systemd/user/patch-panel-reporter.service`. Adjust the Python path if needed.

```ini
[Unit]
Description=Patch Panel inventory reporter

[Service]
ExecStart=/usr/bin/python3 -I %h/.local/lib/patch-panel/patch_panel_reporter.py run
Restart=on-failure
RestartSec=60s
NoNewPrivileges=yes
UMask=0077

[Install]
WantedBy=default.target
```

Run `systemctl --user daemon-reload`, then `systemctl --user enable --now patch-panel-reporter.service`. Check `systemctl --user status patch-panel-reporter.service` and the report time in Inventory. User services follow the lifetime of the user manager. A machine without a persistent session may require another supervisor.

To stop reporting, use `systemctl --user disable --now patch-panel-reporter.service` and revoke the machine in Home Assistant. The integration never installs the service. Keep the local key file and HA backups private.
