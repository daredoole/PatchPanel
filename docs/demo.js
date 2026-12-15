import "./panel.js";
const panel = document.querySelector("ha-patch-panel");
const feedback = document.querySelector("#feedback");
const now = () => Math.floor(Date.now() / 1000);
const safety = {
  ready: true,
  free_pct: 61,
  backup: "fresh",
  backup_at: now() - 1800,
  connected: true,
  dependencies: true,
  services: true,
  containers: true,
};
const data = {
  protection: { v: 1, online: true },
  checked: now(),
  heartbeat: now(),
  busy: false,
  failed: false,
  pending: "",
  security: 3,
  max_age: 25200,
  allowed: ["21", "33", "restart_21", "restart_33"],
  message: "Ready",
  hosts: [
    {
      id: 21,
      safety,
      name: "Media server",
      count: 4,
      security: 2,
      status: "running",
      policy: "apply",
      reboot: true,
    },
    {
      id: 33,
      reboot: false,
      safety,
      name: "Automation",
      count: 2,
      security: 1,
      status: "running",
      policy: "apply",
    },
    { id: 42, name: "Backup server", status: "stopped", policy: "audit_only" },
  ],
  schedule: {
    automation: 1,
    zone: "America/New_York",
    digest: {
      start: now() - 9000,
      end: now() - 1800,
      selected: 3,
      checked: 3,
      updated: 2,
      blocked: 1,
      failures: 0,
      restarts: 1,
      done: true,
    },
    plan: {
      v: 0,
      c: 6,
      u: [false, "7", "03:00", "05:00", []],
      r: [false, "7", "05:00", "07:00", []],
    },
  },
  history: [
    {
      job: "Scheduled update · Media server",
      time: now() - 1200,
      duration: 43,
      code: "OK",
      backup_at: safety.backup_at,
      status: "Completed. Health checks passed.",
    },
    { job: "Package inventory", status: "Two machines checked", time: now() - 60 },
  ],
};
const states = {
  "sensor.studio": {
    state: "3",
    attributes: {
      patch_panel_machine: "Studio server",
      os: "Debian 13",
      manager: "apt",
      count: 3,
      security: 1,
      reboot: true,
      packages: ["curl", "libcurl4", "tzdata"],
      reported: now() - 34,
    },
  },
  "sensor.office": {
    state: "0",
    attributes: {
      patch_panel_machine: "Office PC",
      os: "Fedora Workstation",
      manager: "dnf",
      count: 0,
      security: null,
      reboot: null,
      packages: [],
      reported: now() - 163,
    },
  },
  "sensor.lab": {
    state: "unknown",
    attributes: { patch_panel_machine: "Test bench", stale: true, reported: now() - 1200 },
  },
  "update.demo_bridge": {
    state: "on",
    attributes: {
      friendly_name: "Weather station",
      installed_version: "1.9",
      latest_version: "2.0",
    },
  },
  "update.demo_camera": {
    state: "on",
    attributes: { friendly_name: "Garage camera", installed_version: "2.4", latest_version: "2.5" },
  },
  "update.media_index": {
    last_updated: "2026-01-01T00:00:00Z",
    state: "on",
    attributes: {
      friendly_name: "Media indexer",
      installed_version: "4.3.1",
      latest_version: "4.3.2",
      supported_features: 3,
    },
  },
  "update.linux_packages": {
    last_updated: "2026-01-01T00:00:00Z",
    state: "on",
    attributes: {
      friendly_name: "Build server packages",
      installed_version: "12.7",
      latest_version: "12.8",
      supported_features: 9,
    },
  },
  "sensor.homelab_packages_21": {
    attributes: {
      advisories: {
        source: "ubuntu/noble",
        published: now() - 3600,
        total: 2,
        findings: [
          ["CVE-2099-9001", "example-lib", "1.2-1", "1.2-2", "high"],
          ["CVE-2099-9002", "example-utils", "2.0-1", "2.0-2", "medium"],
        ],
      },
      packages: ["curl", "libcurl4", "git", "nano"],
      security: ["curl", "libcurl4"],
      checked: data.checked,
    },
  },
  "sensor.homelab_packages_33": {
    attributes: { packages: ["openssl", "jq"], security: ["openssl"], checked: data.checked },
  },
  "sensor.homelab_images": {
    attributes: {
      containers: [
        [21, "Music library", "stable", "tag changed"],
        [33, "Message broker", "2.0", "same tag"],
      ],
    },
  },
  "input_text.lab_update_schedule": {},
};
for (const key of [...data.allowed, "refresh", "confirm", "cancel"])
  states["input_button.lab_patch_" + key] = {};
function render() {
  states["sensor.homelab_updates"] = {
    state: String(data.hosts.reduce((n, g) => n + (g.count || 0), 0)),
    attributes: structuredClone(data),
  };
  panel.hass = {
    connected: true,
    states: { ...states },
    entities: {
      "update.media_index": { platform: "demo" },
      "update.linux_packages": { platform: "demo" },
    },
    user: { id: "owner", is_admin: true, is_owner: true },
    callService: simulate,
  };
}
function simulate(domain, action, params) {
  let message = "Demo only. Nothing was sent.";
  if (domain === "update") {
    const id = params.entity_id;
    const attrs = states[id].attributes;
    states[id] = {
      state: "on",
      attributes: { ...attrs, in_progress: true, update_percentage: 50 },
    };
    setTimeout(() => {
      states[id] = {
        state: "off",
        attributes: { ...attrs, installed_version: attrs.latest_version },
      };
      render();
    }, 1300);
    message = "Simulated install. Only sample data will change.";
  } else if (domain === "input_text") {
    data.schedule.plan = JSON.parse(params.value);
    message = "Sample schedule saved for this page only.";
  } else {
    const key = params.entity_id.slice("input_button.lab_patch_".length);
    if (data.allowed.includes(key)) {
      data.pending = key;
      data.expires = now() + 180;
    } else {
      if (key === "confirm") {
        const restart = data.pending.startsWith("restart_");
        const id = data.pending.replace(/^restart_/, "");
        const name = data.hosts.find((host) => String(host.id) === id)?.name;
        if (!restart && /^\d+$/.test(id)) {
          const started = now();
          data.pending = "";
          data.busy = true;
          data.active = id;
          data.message = "Simulating guest update…";
          setTimeout(() => {
            const guest = data.hosts.find((g) => String(g.id) === id);
            data.security -= guest.security;
            guest.count = guest.security = 0;
            data.checked = now();
            data.allowed = data.allowed.filter((k) => k !== id);
            data.active = "";
            data.busy = false;
            data.message = "Ready";
            data.history.unshift({
              job: "Update " + id,
              code: "OK",
              status: "Demo completed",
              started,
              trigger: "owner",
              time: data.checked,
            });
            for (const key of ["21", "33"])
              states["sensor.homelab_packages_" + key].attributes.checked = data.checked;
            render();
          }, 1600);
        } else
          data.history.unshift({
            job: (restart ? "Restart " : "Update ") + name,
            status: "Simulated",
            time: now(),
          });
      }
      data.pending = "";
    }
  }
  feedback.textContent = message;
  setTimeout(render, 150);
}
panel.addEventListener("hass-more-info", () => {
  feedback.textContent = "The installed version opens the device provider’s update dialog here.";
  feedback.scrollIntoView({ block: "nearest" });
});
panel.panel = {
  config: {
    controls: true,
    demo: true,
    sources: {
      docker: ["update.media_index"],
      linux: ["update.linux_packages"],
      installs: ["update.media_index", "update.linux_packages"],
    },
  },
};
render();
setInterval(() => {
  data.heartbeat = now();
  render();
}, 120000);
