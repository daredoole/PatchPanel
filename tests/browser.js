import { chromium, firefox } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
const browser = await (process.env.BROWSER === "firefox" ? firefox : chromium).launch();
try {
  const errors = [],
    outbound = [];
  const page = await browser.newPage({ viewport: { width: 1150, height: 850 } });
  page.setDefaultTimeout(6000);
  await page.clock.install();
  const measure = browser.browserType().name() === "chromium";
  if (measure) await page.coverage.startJSCoverage({ resetOnNavigation: false });
  page.on("pageerror", (e) => {
    console.error(e);
    errors.push(e.message);
  });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "http://test.invalid") {
      outbound.push(url.origin);
      return route.abort();
    }
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: '<style>body{margin:0;height:100vh}</style><ha-patch-panel></ha-patch-panel><script type="module" src="/panel.js"></script>',
      });
    const path = url.pathname.slice(1);
    if (
      !["panel.js", "policy.js", "workspace.js", "panel.css", "waves.svg", "update.svg"].includes(
        path,
      )
    )
      return route.abort();
    return route.fulfill({
      contentType: path.endsWith("js")
        ? "text/javascript"
        : path.endsWith("svg")
          ? "image/svg+xml"
          : "text/css",
      body: fs.readFileSync("custom_components/patch_panel/frontend/" + path),
    });
  });
  await page.goto("http://test.invalid/");
  const click = async (name) => {
    const button = page.getByRole("button", { name, exact: true }).first();
    if (
      ["Automatic Updates", "Security", "Tools", "Docker", "Inventory", "Home Assistant"].includes(
        name,
      ) &&
      !(await button.count())
    )
      await page.getByRole("button", { name: "More", exact: true }).click();
    await button.click();
  };
  const field = (name) => page.getByLabel(name, { exact: true });
  const patch = (diff) => page.evaluate((diff) => setReport(diff), diff);
  await page.evaluate(() => {
    window.card = document.querySelector("ha-patch-panel");
    window.calls = [];
    window.opened = [];
    document.addEventListener("hass-more-info", (e) => opened.push(e.detail.entityId));
    const states = {};
    for (let n = 1; n <= 5000; n++)
      states["update.app_" + n] = {
        state: n <= 100 ? "on" : "off",
        attributes: {
          friendly_name: n === 1 ? "<b>Example</b>" : "Service " + n,
          installed_version: "1.0",
          latest_version: "1.1",
        },
      };
    window.h = {
      connected: true,
      states,
      user: { id: "owner", is_admin: true, is_owner: true },
      callService: async (...args) => calls.push(args),
    };
    card.hass = h;
  });
  assert.equal(await page.locator("section .row").count(), 60);
  assert.equal(await page.locator("b").count(), 0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const setup = page.getByRole("button", { name: "Setup", exact: true });
  await setup.focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => card.shadowRoot.activeElement.tagName), "H1");
  assert.equal(await page.locator(".sources .row").count(), 8);
  assert.equal(await page.locator(".sources b").count(), 0);
  assert.match(await page.locator(".visually-hidden").textContent(), /5000/);
  await click("Next");
  await click("Previous");
  const stableSearch = async (box, query) => {
    await box.focus();
    const prior = await box.elementHandle();
    await box.pressSequentially(query);
    await page.evaluate(() => card.draw());
    assert(await prior.evaluate((n) => n.isConnected && n.matches(":focus")));
    assert.equal(await box.inputValue(), query);
    await prior.dispose();
  };
  await stableSearch(field("Find a source"), "Service 4999");
  assert.equal(await page.locator(".sources .row").count(), 1);
  await page.evaluate(() => {
    card.draw();
  });
  assert(await field("Find a source").evaluate((e) => e.matches(":focus")));
  await field("Find a source").fill("no matching source");
  await page.getByText("No matching sources", { exact: true }).waitFor();
  await page.evaluate(() => {
    card.hass = { ...h, language: "es-MX", connected: false };
  });
  await page
    .locator("main")
    .getByText(/Sin conexión/)
    .waitFor();
  await field("Buscar una fuente").fill("");
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 830 });
    assert(await page.evaluate(() => card.main.scrollWidth <= card.main.clientWidth + 1));
  }
  await click("Volver");
  await page.evaluate(() => {
    card.hass = h;
  });
  assert.deepEqual(await page.evaluate(() => calls), []);
  await click("Review <b>Example</b> · update.app_1");
  assert.deepEqual(await page.evaluate(() => opened), ["update.app_1"]);
  await click("Show more");
  assert.equal(await page.locator("section .row").count(), 100);
  await click("Show all");
  await stableSearch(field("Search updates"), "Service 4999");
  assert.equal(await page.locator("section .row").count(), 1);
  const timing = await page.evaluate(async () => {
    let draws = 0;
    const draw = card.draw.bind(card);
    card.draw = () => {
      draws++;
      draw();
    };
    const start = performance.now();
    const a = { ...h.states },
      b = { ...a, "sensor.temperature": { state: "20" } };
    for (let i = 0; i < 500; i++) card.hass = { ...h, states: i % 2 ? a : b };
    const elapsed = performance.now() - start;
    await new Promise((r) => setTimeout(r, 650));
    return { draws, elapsed };
  });
  console.log("500 unrelated assignments, 5000 updates", timing);
  assert.equal(timing.draws, 0);
  await page.evaluate(() => {
    card.hass = {
      ...h,
      states: {
        "update.offline": { state: "unavailable", attributes: { friendly_name: "Service 4999" } },
      },
    };
  });
  await page.getByText(/Unavailable ·/).waitFor();
  await click("Unavailable");
  await page.getByText(/Unavailable ·/).waitFor();
  await click("Clear filter");
  await click("Inventory");
  await page.getByText("Add your first Linux machine").waitFor();
  assert.equal(
    await page.getByRole("link", { name: "Configure pairing" }).getAttribute("href"),
    "/config/integrations/integration/patch_panel",
  );
  await page.evaluate(() => {
    const attributes = {
      patch_panel_machine: "Office PC",
      reported: Math.floor(Date.now() / 1000),
      manager: "apt",
      os: "Debian",
      count: 1,
      security: 1,
      packages: ["sample"],
      reboot: true,
    };
    card.hass = {
      ...h,
      states: {
        "sensor.paired": { attributes },
        "sensor.pending": { attributes: { patch_panel_machine: "Waiting" } },
      },
    };
  });
  await page.getByText("1 package update", { exact: true }).waitFor();
  await page.getByText("Waiting for first report").waitFor();
  await click("Setup");
  await page.getByText(/recent reports/).waitFor();
  assert.equal(
    await page.getByRole("link", { name: "Pairing settings" }).getAttribute("href"),
    "/config/integrations/integration/patch_panel",
  );
  await click("Back");
  await page.locator("summary").first().click();
  await page.getByText("sample", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Restart", exact: true }).count(), 0);
  await page.evaluate(() => {
    const a = card.h.states["sensor.paired"].attributes;
    card.hass = { ...h, states: { "sensor.paired": { attributes: { ...a, stale: true } } } };
  });
  await page.getByText("Report delayed", { exact: true }).waitFor();
  assert.equal(await page.getByText("sample", { exact: true }).count(), 0);
  await page.evaluate(() => {
    card.hass = { ...h, states: {} };
  });
  await page.getByText("Add your first Linux machine").waitFor();
  await page.evaluate(() => {
    window.providerCalls = [];
    window.source = "update.wud_music";
    window.config = {
      docker: [source],
      linux: ["update.linux"],
      installs: [source, "update.linux"],
    };
    window.provider = (attributes = {}, state = "on", options = {}) => {
      card.hass = {
        ...h,
        entities: {
          [source]: { platform: "mqtt", device_id: "demo" },
          "update.linux": { platform: "sample" },
        },
        states: {
          [source]: {
            last_updated: "2026-01-01T00:00:00Z",
            state,
            attributes: {
              friendly_name: "Music",
              installed_version: "1",
              latest_version: "2",
              supported_features: 11,
              ...attributes,
            },
          },
          "update.linux": {
            last_updated: "2026-01-01T00:00:00Z",
            state: "on",
            attributes: {
              friendly_name: "Packages",
              installed_version: "1",
              latest_version: "2",
              supported_features: 1,
            },
          },
        },
        callService: async (...args) => providerCalls.push(args),
        ...options,
      };
    };
    provider();
  });
  await click("Docker");
  await page.getByText("Music", { exact: true }).waitFor();
  const installs = () => page.getByRole("button", { name: /^Install .+ · update\./ }).count();
  assert.equal(await installs(), 0);
  await click("Review Music · update.wud_music");
  assert.equal(await page.evaluate(() => opened.at(-1)), "update.wud_music");
  await page.evaluate(() => {
    card.panel = { config: { sources: config } };
  });
  await click("Setup");
  assert.equal(await installs(), 0);
  await field("Find a source").fill("mqtt");
  await page.locator(".sources").getByText("Docker", { exact: true }).waitFor();
  await page.evaluate(() => {
    card.panel = { config: { sources: { ...config, linux: ["update.missing"] } } };
  });
  await page.getByText("update.missing", { exact: true }).waitFor();
  await page.evaluate(() => {
    card.panel = { config: { sources: config } };
  });
  await click("Back");
  const trigger = page.getByRole("button", {
    name: "Install Music · update.wud_music",
    exact: true,
  });
  await trigger.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Cancel", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => card.shadowRoot.activeElement.textContent), "Cancel");
  await page.evaluate(() => card.draw());
  await page.keyboard.press("Tab");
  assert.equal(
    await page.evaluate(() => card.shadowRoot.activeElement.textContent),
    "Confirm install",
  );
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => card.shadowRoot.activeElement?.dataset?.install === source);
  assert.deepEqual(await page.evaluate(() => providerCalls), []);
  await click("Install Music · update.wud_music");
  await click("Cancel");
  await page.waitForFunction(() => card.shadowRoot.activeElement?.dataset?.install === source);
  await click("Install Music · update.wud_music");
  await page.evaluate(() =>
    provider({}, "on", { user: { id: "new-owner", is_admin: true, is_owner: true } }),
  );
  assert.equal(await page.locator("dialog[open]").count(), 0);
  await page.evaluate(() => provider());
  for (const change of ["device", "entry", "timestamp"]) {
    await click("Install Music · update.wud_music");
    await page.evaluate((change) => {
      const current = card.h;
      const entity = { ...current.entities[source] };
      const state = { ...current.states[source] };
      if (change === "device") entity.device_id = "replacement";
      if (change === "entry") entity.config_entry_id = "replacement";
      if (change === "timestamp") state.last_updated = "2026-01-02T00:00:00Z";
      card.hass = {
        ...current,
        entities: { ...current.entities, [source]: entity },
        states: { ...current.states, [source]: state },
      };
    }, change);
    await click("Confirm install");
    await page.getByText(/permissions changed/).waitFor();
    await page.evaluate(() => provider());
  }
  assert.deepEqual(await page.evaluate(() => providerCalls), []);
  await click("Install Music · update.wud_music");
  await page.evaluate(() => provider({ latest_version: "3" }));
  await click("Confirm install");
  await page.getByText(/permissions changed/).waitFor();
  await click("Install Music · update.wud_music");
  await page.clock.fastForward(121000);
  await click("Confirm install");
  assert.deepEqual(await page.evaluate(() => providerCalls), []);
  await page.evaluate(() => {
    for (const override of [
      { device_class: "firmware" },
      { in_progress: true },
      { skipped_version: "2" },
      { supported_features: 0 },
      { latest_version: "1" },
      { installed_version: null },
    ]) {
      provider(override);
      if (card.offer(source)) throw Error("Unsafe offer");
    }
    for (const options of [
      { connected: false },
      { user: { is_admin: true, is_owner: false } },
      { entities: {} },
      { entities: { [source]: { platform: "hassio" } } },
    ]) {
      provider({}, "on", options);
      if (card.offer(source)) throw Error("Unexpected permission");
    }
    provider();
  });
  await click("Install Music · update.wud_music");
  await click("Confirm install");
  assert.deepEqual(await page.evaluate(() => providerCalls), [
    ["update", "install", { entity_id: "update.wud_music", version: "2", backup: true }],
  ]);
  await page.evaluate(() => provider({ in_progress: true, update_percentage: 34 }));
  await page.getByText(/Installing 34%/).waitFor();
  assert.equal(await installs(), 0);
  await page.evaluate(() => provider({ installed_version: "2" }, "off"));
  await page.getByText(/updated to 2/).waitFor();
  assert.equal(await page.getByText("Music", { exact: true }).count(), 0);
  await click("Show all");
  await page.getByText(/Current · 2/).waitFor();
  await click("Inventory");
  await page.evaluate(() =>
    provider({}, "on", {
      callService: async () => {
        throw Error("private details");
      },
    }),
  );
  await click("Install Packages · update.linux");
  await click("Confirm install");
  await page.getByText(/Unable to confirm installation/).waitFor();
  await page.evaluate(() => provider());
  await click("Install Packages · update.linux");
  await click("Confirm install");
  assert.deepEqual(await page.evaluate(() => providerCalls.at(-1)), [
    "update",
    "install",
    { entity_id: "update.linux" },
  ]);
  await page.clock.fastForward(930000);
  await page.getByText(/Installation unverified/).waitFor();
  await page.clock.setSystemTime(Date.now());
  await page.evaluate(() => {
    card.panel = { config: {} };
  });
  await page.evaluate(() => {
    const t = (Date.now() / 1000) | 0;
    window.states = {};
    for (const k of ["7", "restart_7", "confirm", "cancel", "refresh", "immich", "scrypted"])
      states["input_button.lab_patch_" + k] = {};
    states["input_text.lab_update_schedule"] = {};
    states["sensor.homelab_packages_7"] = {
      attributes: { packages: ["libsample"], security: ["libsample"], checked: t },
    };
    states["sensor.homelab_images"] = {
      attributes: { containers: [[7, "Example image", "latest", "tag changed"]] },
    };
    window.report = {
      heartbeat: t,
      checked: t,
      max_age: 25200,
      pending: "",
      allowed: ["7", "restart_7", "scrypted"],
      security: 1,
      failed: false,
      busy: false,
      hosts: [
        {
          id: 7,
          name: "Media server",
          status: "running",
          policy: "apply",
          count: 2,
          security: 1,
          reboot: true,
        },
        { id: 9, name: "Backup", status: "stopped", policy: "audit_only" },
      ],
      history: [{ job: "Guest 7", status: "Complete", time: t }],
      npm: { tools: [["Example", "1", "2", "held"]] },
      schedule: {
        plan: {
          v: 0,
          c: 6,
          u: [false, "7", "03:00", "05:00", []],
          r: [false, "7", "05:00", "07:00", []],
        },
      },
    };
    window.setReport = (diff) => {
      Object.assign(report, diff);
      states["sensor.homelab_updates"] = { state: "2", attributes: { ...report } };
      h = { ...h, states: { ...states } };
      card.hass = h;
    };
    setReport({});
  });
  await click("Setup");
  await page.locator(".onboarding").getByText("0 / 1 passed backup and health checks").waitFor();
  await patch({ failed: true });
  await page
    .locator(".onboarding")
    .getByText(/Bridge report unavailable/)
    .waitFor();
  await patch({ failed: false });
  await click("View machines");
  await page.evaluate(() => {
    window.previousHosts = report.hosts;
    window.previousHistory = report.history;
    const safety = {
      backup: "offline",
      connected: true,
      dependencies: false,
      services: false,
      containers: false,
      free_pct: 12,
    };
    setReport({
      protection: { v: 1, online: false },
      hosts: [{ ...report.hosts[0], safety }, report.hosts[1]],
      history: [
        {
          job: "Guest 7",
          time: report.checked,
          code: "BLOCKED",
          status: "Stopped",
          duration: 3,
          backup_at: report.checked - 300,
        },
      ],
    });
  });
  await page.getByText(/Backup storage offline/).waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Select update for Media server" }).count(),
    0,
  );
  await page.locator("summary").first().click();
  await page.getByText(/Check package dependencies/).waitFor();
  await page.locator("summary").first().click();
  await click("Updates");
  assert.equal(await page.locator("nav button").count(), 4);
  await page.getByText("Waiting for backup", { exact: true }).waitFor();
  await click("Backups");
  await page.getByText(/does not report live backup jobs/).waitFor();
  await page.evaluate(() => {
    window.feedProgress = (phase, percent, age = 0) => {
      const t = Math.floor(Date.now() / 1000);
      card.hass = {
        ...card.h,
        states: {
          ...card.h.states,
          "sensor.homelab_backup_progress": {
            state: phase === "finished" ? "idle" : "running",
            attributes: {
              v: 1,
              store: "Archive 1",
              total: 2000000000000,
              free: 1000000000000,
              checked: t - age,
              jobs: [
                { id: 7, phase, percent },
                { id: 9, phase: "failed" },
              ],
            },
          },
        },
      };
    };
    feedProgress("copying", 12);
  });
  await page.locator("progress[value='12']").waitFor();
  await page.locator("details[data-recovery] summary").first().click();
  await page.evaluate(() => feedProgress("copying", 62));
  await page.locator("progress[value='62']").waitFor();
  assert.equal(await page.locator("details[data-recovery][open]").count(), 1);
  await click("Updates");
  await click("Media server · Backing up · 62%");
  await click("Updates");
  await click("View queue");
  await page.getByText("Backup failed", { exact: true }).waitFor();
  await page.evaluate(() => feedProgress("queued", null));
  await page.getByText("Backup queued", { exact: true }).waitFor();
  await page.evaluate(() => feedProgress("copying", 83, 400));
  await page.getByText(/Backup progress unavailable/).waitFor();
  await page.evaluate(() => feedProgress("finished", null));
  await page.getByText("Copy finished").waitFor();
  await click("Updates");
  assert.equal(await page.getByText("Ready to install").count(), 0);
  await page.evaluate(() => {
    window.saveReport = structuredClone(report);
    window.saveHass = card.h;
    card.panel = { config: { controls: true } };
    const t = Math.floor(Date.now() / 1000);
    window.good = {
      ...report.hosts[0],
      safety: {
        ready: true,
        backup: "fresh",
        backup_at: t - 60,
        free_pct: 60,
        connected: true,
        services: true,
        containers: true,
        dependencies: true,
      },
    };
    setReport({ hosts: [good], heartbeat: t, checked: t, protection: { v: 1, online: true } });
    card.hass = {
      ...card.h,
      user: { is_owner: true, is_admin: true, id: "owner" },
      connected: true,
    };
  });
  await page.getByText("Ready to install").waitFor();
  await click("Backups");
  await page.locator("details[data-recovery] summary").first().click();
  await page.getByText(/^Expires /).waitFor();
  await click("Updates");
  await click("Media server · Review update");
  await page.locator("details[open]").first().waitFor();
  await click("Updates");
  await page.evaluate(() => {
    setReport({
      hosts: [{ ...good, count: 0, reboot: false }],
      allowed: [],
      busy: true,
      active: "refresh",
      message: "Reading inventory",
    });
    card.hass = {
      ...card.h,
      states: {
        ...card.h.states,
        "update.demo": {
          state: "on",
          attributes: { friendly_name: "Example job", in_progress: true, update_percentage: 48 },
        },
      },
    };
  });
  await page.evaluate(() => {
    card.hass = {
      ...card.h,
      states: {
        ...card.h.states,
        "update.manual": { state: "on", attributes: { friendly_name: "Example" } },
      },
    };
  });
  await click("Home Assistant · Review providers");
  await click("Updates");
  await click("Security · Review findings");
  await click("Updates");
  await click("Docker · Review images");
  await click("Updates");
  await click("Automatic updates · View schedule");
  await click("Updates");
  await page.getByText("48%").waitFor();
  await page.getByText("Checking inventory").waitFor();
  assert.equal(await page.getByText("Ready to install").count(), 0);
  await page.evaluate(() => {
    setReport({ security: 0, schedule: { held: true } });
    card.hass = {
      ...card.h,
      states: { ...card.h.states, "sensor.homelab_images": { attributes: { containers: [] } } },
    };
  });
  await page.getByText(/No pending actions reported/).waitFor();
  await page.evaluate(() => {
    card.panel = { config: {} };
    card.hass = saveHass;
    setReport(saveReport);
  });
  await click("Automatic Updates");
  await page.getByText(/Backup storage offline/).waitFor();
  await click("Activity");
  await page.getByText(/No install started/).waitFor();
  await page.evaluate(() => {
    delete report.protection;
    setReport({ hosts: previousHosts, history: previousHistory });
  });
  await click("Machines");
  const searchMachines = field("Find machine by name or ID");
  await stableSearch(searchMachines, "media");
  await searchMachines.fill(" MEDIA ");
  assert.equal(await page.locator("summary").count(), 1);
  await searchMachines.fill("9");
  assert.match(await page.locator("summary").textContent(), /Backup/);
  await click("Security · 0");
  await page.getByText("No machines match these filters.").waitFor();
  await searchMachines.fill("");
  for (const label of ["Packages · 1", "Restarts · 1", "Security · 1"]) {
    await click(label);
    assert.match(await page.locator("summary").textContent(), /Media server/);
  }
  await page.evaluate(() => {
    const sensor = "sensor.homelab_updates";
    card.hass = {
      ...h,
      states: { ...states, [sensor]: { ...states[sensor], state: "unavailable" } },
    };
  });
  await page.getByText(/Machine report unavailable/).waitFor();
  assert.equal(await page.locator("summary").count(), 0);
  await patch({});
  await click("All · 2");
  await click("Offline · 1");
  assert.match(await page.locator("summary").textContent(), /Backup/);
  await click("All · 2");
  await page.evaluate(() => {
    states["sensor.unifi_security_score"] = {
      state: "81",
      attributes: {
        checks: [
          { check: "Example check", status: "warn", detail: "<b>Review this</b>" },
          { check: "Other check", status: "fail", detail: "Review settings" },
          { check: "Passing check", status: "ok" },
        ],
      },
    };
    states["sensor.unifi_threats_24h"] = { state: "2" };
    setReport({
      npm: {
        tools: [["Sample", "1", "2", "eligible"]],
        vulns: { high: 1, moderate: 2, critical: 0 },
      },
      hosts: report.hosts.map((g) => ({
        ...g,
        index: report.checked - 180000,
        review_failed: true,
      })),
    });
  });
  await click("Security");
  await page.getByText(/0 critical · 1 high/).waitFor();
  await page.getByText(/No current results/).waitFor();
  await page.evaluate(() => {
    window.advisory = (age = 0, total = 2) => {
      const pkg = states["sensor.homelab_packages_7"];
      states["sensor.homelab_packages_7"] = {
        ...pkg,
        attributes: {
          ...pkg.attributes,
          advisories: {
            source: "ubuntu/noble",
            published: report.checked - age,
            total,
            findings: [
              ["CVE-2025-1111", "example", "1.0", "2", "unknown"],
              ["CVE-2025-9999", "example", "1.0", "2", "high"],
            ],
          },
        },
      };
      setReport({});
    };
    advisory();
  });
  await page.getByText("High · CVE-2025-9999").waitFor();
  const advisories = page.getByText(/ · CVE-/);
  assert.match(await advisories.first().textContent(), /^High/);
  await page.evaluate(() => advisory(8 * 86400));
  await page.getByText(/1 stale/).waitFor();
  assert.equal(await advisories.count(), 0);
  await page.evaluate(() => advisory(0, 1));
  await page.getByText(/No current results/).waitFor();
  await page.getByText("Example check").waitFor();
  assert.equal(await page.locator("b").count(), 0);
  await click("Details");
  await page.getByText(/Index may be stale/).waitFor();
  await click("Security");
  await click("View tools");
  await page.getByText("Sample", { exact: true }).waitFor();
  await click("Review machines");
  await click("Security");
  await click("Review affected machines");
  await click("All · 2");
  await page.locator("summary").first().click();
  await click("Docker");
  await click("Changes only");
  await click("All containers");
  await click("Machines");
  await page.locator("summary").first().click();
  assert.equal(await page.getByRole("button", { name: "Restart", exact: true }).count(), 0);
  await page.evaluate(() => {
    card.panel = { config: { controls: true } };
    h.user = { is_owner: false, is_admin: true };
    setReport({});
  });
  assert.equal(await page.getByRole("button", { name: "Restart", exact: true }).count(), 0);
  await page.evaluate(() => {
    h.user = { id: "owner", is_owner: true, is_admin: true };
    setReport({});
  });
  await page.evaluate(() => {
    window.originalHosts = report.hosts;
    setReport({ hosts: [{ ...report.hosts[0], bridge_host: true }, report.hosts[1]] });
  });
  await page.getByText(/Restart All skips the update bridge/).waitFor();
  assert.equal(await page.getByRole("button", { name: /^Restart( All)?$/ }).count(), 0);
  await page.evaluate(() => {
    h.panels = {
      "patch-panel-bridge": {
        require_admin: true,
        config: { bridge_id: 7, bridge_name: "Media server" },
      },
    };
    setReport({});
  });
  assert.equal(
    await page.getByRole("link", { name: "Review bridge restart" }).getAttribute("href"),
    "/patch-panel-bridge",
  );
  await page.evaluate(() => {
    states["sensor.patch_panel_guard"] = { state: "verifying" };
    setReport({});
  });
  await page.getByRole("link", { name: "View restart" }).waitFor();
  await page.evaluate(() => {
    delete states["sensor.patch_panel_guard"];
    delete h.panels;
    setReport({ hosts: originalHosts });
  });
  await click("Setup");
  await page.getByText("Owner requests enabled", { exact: true }).waitFor();
  await click("Back");
  await click("Restart");
  const expires = Date.now() / 1000 + 150;
  await patch({ pending: "restart_7", expires });
  await click("Review");
  await patch({ pending: "7" });
  await click("Restart now");
  assert.equal(await page.evaluate(() => calls.length), 1);
  await patch({ pending: "restart_7", expires });
  await click("Review");
  await click("Cancel");
  await click("Cancel request");
  await patch({ pending: "" });
  await click("Update");
  await patch({ pending: "7", expires });
  await click("Review");
  await click("Install now");
  assert.deepEqual(
    await page.evaluate(() => calls.map((c) => c[2].entity_id)),
    ["restart_7", "cancel", "7", "confirm"].map((k) => "input_button.lab_patch_" + k),
  );
  await patch({ pending: "", busy: true });
  await click("Packages · 1");
  await page.evaluate(() => {
    // HA may reuse the state map while sending an updated report.
    const summary = h.states["sensor.homelab_updates"];
    summary.last_updated = new Date().toISOString();
    summary.state = "0";
    Object.assign(summary.attributes, {
      busy: false,
      checked: report.checked + 1,
      allowed: ["restart_7"],
      security: 0,
      npm: { tools: [] },
      hosts: [
        { ...report.hosts[0], count: 0, security: 0, held: ["kernel-extra"], held_security: 1 },
        report.hosts[1],
      ],
    });
    card.hass = h;
  });
  await page.getByText("No machines match these filters.").waitFor();
  await click("Security · 1");
  await click("Held · 1");
  const machine = page.locator("details[open]").first();
  assert.match(
    await machine.textContent(),
    /1 held for review.*Restart required.*kernel-extra.*No eligible OS packages/,
  );
  assert.doesNotMatch(await machine.textContent(), /libsample/);
  assert.equal(await page.getByText("Command-line tools").count(), 0);
  assert.equal(await page.getByRole("button", { name: "Update", exact: true }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "Restart", exact: true }).count(), 1);
  await click("All · 2");
  await patch({ busy: false });
  for (const tab of ["Automatic Updates", "Activity", "Machines"]) {
    await click(tab);
    await page.evaluate(() => {
      const copy = { ...states };
      delete copy["sensor.homelab_updates"];
      card.hass = { ...h, states: copy };
    });
    await page.getByText(/Machine report unavailable/).waitFor();
    await patch({});
    assert.equal(await page.getByText(/Machine report unavailable/).count(), 0);
  }
  await click("Automatic Updates");
  await field("Automatic installs").check();
  await click("Review changes");
  assert.equal(await page.locator("dialog[open]").count(), 0);
  await field("Automatic installs 7").check();
  await field("Automatic installs Start").fill("23:00");
  await field("Restart reminders").check();
  await field("Restart reminders 7").check();
  await click("Review changes");
  assert.match(await page.locator("dialog").textContent(), /next day/);
  await click("Enable schedule");
  const saved = await page.evaluate(() => JSON.parse(calls.at(-1)[2].value));
  assert.deepEqual(saved.u, [true, "7", "23:00", "05:00", ["7"]]);
  assert.equal(saved.r[0], true);
  await patch({ schedule: { plan: saved } });
  assert.equal(await page.getByText("Schedule saved.", { exact: true }).count(), 1);
  assert(await field("Automatic installs").isChecked());
  assert(await field("Restart reminders").isEnabled());
  assert.equal(await field("Maintenance notifications").count(), 0);
  await patch({
    schedule: {
      plan: saved,
      automation: 1,
      zone: "America/New_York",
      digest: {
        start: 100,
        end: 200,
        selected: 3,
        checked: 2,
        blocked: 1,
        updated: 1,
        failures: 1,
        restarts: 1,
        done: true,
      },
      delivery: "Summary sent.",
    },
  });
  await click("Add blackout");
  await click("Review changes");
  assert.equal(await page.locator("dialog[open]").count(), 0);
  await field("Blackout 1 Start").fill("2026-12-24");
  await field("Blackout 1 End").fill("2026-12-27");
  await field("Maintenance notifications").selectOption("2");
  await click("Add blackout");
  await click("Remove range 2");
  await click("Review changes");
  assert.match(
    await page.locator("dialog").textContent(),
    /2026-12-24.*Failures and summaries.*Next windows/,
  );
  await click("Cancel");
  await click("Light");
  await click("Dark");
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    for (const tab of [
      "Home Assistant",
      "Updates",
      "Backups",
      "Machines",
      "Docker",
      "Automatic Updates",
      "Activity",
      "Security",
      "Tools",
      "Inventory",
    ]) {
      await click(tab);
      const bad = await page.evaluate(() =>
        Array.from(card.shadowRoot.querySelectorAll("main,section,.row,button,.line"))
          .filter((e) => e.scrollWidth > e.clientWidth + 2)
          .map((e) => e.tagName),
      );
      assert.deepEqual(bad, [], width + " " + tab + " " + bad);
      if (width === 1280 && tab === "Automatic Updates" && process.env.SCREENSHOT)
        await page.screenshot({ path: process.env.SCREENSHOT });
    }
  }
  await page.evaluate(() => {
    card.narrow = true;
    document.addEventListener("hass-toggle-menu", () => (window.menu = true));
  });
  await click("Menu");
  assert(await page.evaluate(() => window.menu));
  await click("Automatic Updates");
  await field("Check interval").selectOption("12");
  await field("Restart reminders Sun").uncheck();
  await field("Restart reminders Thu").check();
  await field("Restart reminders 7").uncheck();
  await click("Discard draft");
  await field("Automatic installs").uncheck();
  await click("Review changes");
  await click("Cancel");
  await patch({ schedule: { plan: { ...saved, v: 2 }, held: true } });
  assert(await field("Restart reminders").isDisabled());
  await click("Discard draft");
  await patch({ schedule: {} });
  assert.equal(await field("Automatic installs").count(), 0);
  await patch({
    schedule: { plan: saved, reminders: ["7"], restart: [1, Date.now() / 1000 + 200] },
  });
  assert.equal(await page.getByText("Select for restart").count(), 1);
  await click("Machines");
  await patch({ heartbeat: 1 });
  assert.equal(await page.getByRole("button", { name: "Refresh" }).count(), 0);
  await patch({ heartbeat: Math.floor(Date.now() / 1000), failed: true });
  assert.equal(await page.getByRole("button", { name: "Restart", exact: true }).count(), 0);
  await patch({ failed: false });
  await page.locator("summary").first().click();
  await patch({ pending: "scrypted", expires: Date.now() / 1000 + 120 });
  await click("Review");
  await click("Cancel");
  await patch({ pending: "removed" });
  await click("Cancel pending request");
  await patch({ pending: "" });
  await click("Refresh");
  await page.clock.fastForward(61000);
  await page.getByText(/No acknowledgement/).waitFor();
  await click("Automatic Updates");
  await click("Discard draft");
  await click("Review changes");
  await click("Enable schedule");
  await patch({ schedule: { plan: { ...saved, c: 12, v: 2 } } });
  await page.getByText(/Settings changed. Check/).waitFor();
  await click("Machines");
  await page.evaluate(() => {
    h.callService = async () => {
      throw Error("Unavailable");
    };
    setReport({});
  });
  await click("Refresh");
  assert.equal(await page.getByText("Unavailable", { exact: true }).count(), 1);
  await page.evaluate(() => {
    h.connected = false;
    setReport({});
  });
  assert.equal(await page.getByRole("button", { name: "Refresh" }).count(), 0);
  await page.evaluate(() => {
    h.user = { is_admin: false, is_owner: false };
    setReport({});
  });
  assert.equal(await page.locator("button").count(), 0);
  assert.equal(await page.evaluate(() => calls.length), 8);
  await page.evaluate(() => {
    card.tab = "Machines";
    card.message = "";
    card.waiting = null;
  });
  // Restart All only selects the next guest. Every confirm must follow a user click.
  await page.evaluate(
    ([first, second]) => {
      window.starts = [];
      window.t = Math.floor(Date.now() / 1000) - 70;
      const hosts = [first, second, 99, 98, 97, 96, 95].map((id, i) => ({
        id,
        kind: "lxc",
        name: "Machine " + id,
        reboot: i !== 6,
        status: i === 2 ? "stopped" : "running",
        policy: i === 3 ? "audit_only" : "apply",
        count: 0,
        security: 0,
      }));
      const keys = [first, second, 99, 98, 97, 95].map((id) => "restart_" + id);
      const states = {};
      for (const key of [
        ...keys.filter((k) => k !== "restart_97"),
        "restart_96",
        "7",
        "8",
        "confirm",
        "cancel",
      ])
        states["input_button.lab_patch_" + key] = {
          entity_id: "input_button.lab_patch_" + key,
          state: "unknown",
        };
      window.pushReport = (diff = {}) => {
        Object.assign(window.current, diff);
        states["sensor.homelab_updates"] = {
          entity_id: "sensor.homelab_updates",
          state: "0",
          attributes: { ...current },
        };
        card.hass = {
          states: { ...states },
          user: { id: "owner", is_owner: true, is_admin: true },
          connected: true,
          callService: async (d, s, v) =>
            starts.push(v.entity_id.replace("input_button.lab_patch_", "")),
        };
      };
      window.resetReport = () => {
        window.current = {
          hosts: structuredClone(hosts),
          heartbeat: t,
          checked: t,
          max_age: 3600,
          active: "",
          busy: false,
          history: [],
          allowed: keys,
          failed: false,
          pending: "",
          expires: 0,
        };
        starts.length = 0;
        pushReport();
      };
      resetReport();
    },
    [7, 8],
  );
  const reportStep = (diff) => page.evaluate((d) => pushReport(d), diff);
  const queueCalls = () => page.evaluate(() => starts.slice());
  const selectAll = async () => {
    await click("Restart All");
    assert.match(await page.locator("dialog").textContent(), /Excluded/);
    await click("Review first");
  };
  const pendingStep = async (id) =>
    page.evaluate((id) => pushReport({ pending: "restart_" + id, expires: t + 180 }), id);
  const runningStep = async (id) => {
    await pendingStep(id);
    await click("Restart now");
    await reportStep({ pending: "", busy: true, active: "restart_" + id });
    await reportStep({ active: "refresh" });
  };
  const finishStep = async (id, code = "OK", flag = false) =>
    page.evaluate(
      ([id, code, flag]) => {
        const checked = current.checked + 5;
        pushReport({
          busy: false,
          active: "",
          checked,
          history: [{ job: "Restart " + id, time: checked - 1, code }],
          hosts: current.hosts.map((g) => (g.id === id ? { ...g, reboot: flag } : g)),
        });
      },
      [id, code, flag],
    );
  const resetQueue = () => page.evaluate(() => resetReport());
  await click("Restart All");
  await reportStep({ failed: true });
  await click("Review first");
  assert.deepEqual(await queueCalls(), []);
  await resetQueue();
  await selectAll();
  assert.deepEqual(await queueCalls(), ["restart_7"]);
  await runningStep(7);
  assert.deepEqual(await queueCalls(), ["restart_7", "confirm"]);
  await finishStep(7);
  assert.deepEqual(await queueCalls(), ["restart_7", "confirm", "restart_8"]);
  await runningStep(8);
  await finishStep(8);
  assert.deepEqual(await queueCalls(), ["restart_7", "confirm", "restart_8", "confirm"]);
  await page.getByText("All queued restarts verified.", { exact: false }).first().waitFor();
  await click("Dismiss");
  for (const [code, flag] of [
    ["FAILED", false],
    ["OK", true],
  ]) {
    await resetQueue();
    await selectAll();
    await runningStep(7);
    await finishStep(7, code, flag);
    assert.deepEqual(await queueCalls(), ["restart_7", "confirm"]);
    assert.equal(await page.evaluate(() => !!card.batch), false);
  }
  await resetQueue();
  await selectAll();
  await pendingStep(7);
  await click("Cancel");
  await page.waitForFunction(() => starts.at(-1) === "cancel");
  await reportStep({ pending: "" });
  assert.deepEqual(await queueCalls(), ["restart_7", "cancel"]);
  await resetQueue();
  await selectAll();
  await pendingStep(7);
  await reportStep({ allowed: [] });
  assert.equal(await page.locator("dialog[open]").count(), 0);
  assert.deepEqual(await queueCalls(), ["restart_7"]);
  await resetQueue();
  await selectAll();
  await runningStep(7);
  await click("Stop queue");
  await finishStep(7);
  assert.deepEqual(await queueCalls(), ["restart_7", "confirm"]);
  await resetQueue();
  await selectAll();
  await runningStep(7);
  await reportStep({ allowed: ["restart_7"] });
  await finishStep(7);
  assert.deepEqual(await queueCalls(), ["restart_7", "confirm"]);
  assert.equal(await page.evaluate(() => !!card.batch), false);
  await resetQueue();
  await selectAll();
  await pendingStep(7);
  await page.evaluate(() => {
    const h = card.h;
    card.hass = { ...h, connected: false };
  });
  assert.equal(await page.locator("dialog[open]").count(), 0);
  assert.deepEqual(await queueCalls(), ["restart_7"]);
  console.log("Restart queue checks passed");
  await page.evaluate(() => {
    window.rollout = () => {
      resetReport();
      const safety = {
        ready: true,
        services: true,
        containers: true,
        dependencies: true,
        connected: true,
        free_pct: 50,
        backup: "fresh",
        backup_at: t - 10,
      };
      pushReport({
        protection: { v: 1, online: true },
        hosts: current.hosts.slice(0, 3).map((g) => ({ ...g, reboot: false, count: 2, safety })),
        allowed: ["7", "8"],
      });
      card.change("Machines");
    };
    rollout();
  });
  const planner = () => page.getByRole("button", { name: /Fleet rollout/ }).click();
  await planner();
  await click("Edit service for Machine 7");
  await field("Service group").fill("Photos");
  await field("Service impact").selectOption({ index: 0 });
  await field("Requires Machine 8").check();
  await click("Save service");
  await field("Filter by service").selectOption("Photos");
  await click("Select updates");
  await page.getByText("Dependency only · Machine 8").waitFor();
  await page.getByText("Canary · Machine 7").waitFor();
  await click("Clear");
  await field("Filter by service").selectOption("");
  await click("Edit service for Machine 8");
  await field("Requires Machine 7").check();
  await click("Save service");
  await click("Select updates");
  await page.getByText(/Dependency cycle/).waitFor();
  assert.deepEqual(await queueCalls(), []);
  await click("Edit service for Machine 8");
  await field("Requires Machine 7").uncheck();
  await click("Save service");
  await page.getByText("Canary · Machine 8").waitFor();
  await page.getByText("Step 2 · Machine 7").waitFor();
  await field("Canary guest").selectOption({ index: 1 });
  await page.getByText(/Choose a canary/).waitFor();
  await field("Canary guest").selectOption({ index: 2 });
  await page.getByText("Canary · Machine 8").waitFor();
  await field("Include Machine 7").uncheck();
  await page.getByText("May be interrupted · Machine 7").waitFor();
  await field("Include Machine 7").check();
  for (const width of [320, 390, 1150]) {
    await page.setViewportSize({ width, height: 850 });
    assert(await page.locator("main").evaluate((n) => n.scrollWidth <= n.clientWidth + 1));
  }
  const startFleet = async () => {
    await click("Review rollout");
    await click("Review canary");
    assert.deepEqual(await queueCalls(), ["8"]);
  };
  const approveGuest = async (id) => {
    await page.evaluate((id) => pushReport({ pending: String(id), expires: t + 180 }), id);
    await click("Install now");
    await reportStep({ pending: "", busy: true, active: String(id) });
    await reportStep({ active: "refresh" });
  };
  const completeGuest = async (id, change = "") =>
    page.evaluate(
      ([id, change]) => {
        const checked = current.checked + 10;
        const history = [
          {
            job: "Update " + id,
            started: checked - 5,
            time: checked - 1,
            trigger: change === "other" ? "schedule" : "owner",
            code: change === "failure" ? "UNVERIFIED" : "OK",
          },
        ];
        pushReport({
          checked,
          history,
          busy: false,
          active: "",
          hosts: current.hosts.map((g) =>
            g.id === id
              ? { ...g, reboot: change === "reboot", count: change === "remaining" ? 2 : 0 }
              : g,
          ),
        });
      },
      [id, change],
    );
  await startFleet();
  await approveGuest(8);
  await completeGuest(8);
  assert.deepEqual(await queueCalls(), ["8", "confirm", "7"]);
  await approveGuest(7);
  await completeGuest(7);
  await page.getByText("All rollout installs verified.").waitFor();
  assert.deepEqual(await queueCalls(), ["8", "confirm", "7", "confirm"]);
  for (const reason of ["reboot", "failure", "other", "remaining"]) {
    await page.evaluate(() => rollout());
    await planner();
    await click("Select updates");
    await startFleet();
    await approveGuest(8);
    await completeGuest(8, reason);
    await page.getByText(/Rollout stopped/).waitFor();
    assert.deepEqual(await queueCalls(), ["8", "confirm"]);
  }
  await page.evaluate(() => rollout());
  await planner();
  await click("Select updates");
  await click("Review rollout");
  await reportStep({ protection: { v: 1, online: false } });
  await click("Review canary");
  await page.getByText(/Fleet changed/).waitFor();
  assert.deepEqual(await queueCalls(), []);
  await page.evaluate(() => rollout());
  await planner();
  await startFleet();
  await page.evaluate(() => pushReport({ pending: "8", expires: t + 180 }));
  await click("Cancel");
  await page.waitForFunction(() => starts.at(-1) === "cancel");
  assert.deepEqual(await queueCalls(), ["8", "cancel"]);
  await reportStep({ pending: "" });
  await click("‹ Machines");
  await page.evaluate(() => {
    card.fleetKey = null;
    rollout();
  });
  await planner();
  await field("Filter by service").selectOption("Photos");
  await click("Select updates");
  await page.getByText("Dependency only · Machine 8").waitFor();
  await page.evaluate(() => pushReport({ hosts: current.hosts.filter((g) => g.id !== 8) }));
  await page.getByText(/selected machine or dependency has changed/).waitFor();
  await click("Edit service for Machine 7");
  await field("Missing dependency").uncheck();
  await field("Service group").fill(" ");
  await click("Save service");
  assert.equal(await page.locator("dialog[open]").count(), 1);
  await click("Cancel");
  await page.evaluate(() => {
    localStorage.setItem(card.fleetKey, JSON.stringify([{ ref: "invalid" }]));
    card.fleetKey = null;
    rollout();
  });
  await planner();
  await page.getByText(/Could not read saved services/).waitFor();
  await page.evaluate(() => localStorage.removeItem(card.fleetKey));
  await click("‹ Machines");
  console.log("Fleet review, explicit confirmations and safety stops passed");
  // Exercise the Core action with a synthetic service only.
  await page.evaluate(() => {
    resetReport();
    window.coreCalls = [];
    card.hass = {
      ...card.h,
      services: { homeassistant: { restart: {} } },
      callService: async (...args) => coreCalls.push(args),
    };
    card.change("Home Assistant");
  });
  await click("Restart Core");
  await click("Cancel");
  await click("Restart Core");
  await page.evaluate(() => {
    card.hass = { ...card.h, user: { id: "owner", is_admin: true, is_owner: false } };
  });
  assert.equal(await page.locator("dialog[open]").count(), 0);
  assert.deepEqual(await page.evaluate(() => coreCalls), []);
  assert.equal(await page.getByRole("button", { name: "Restart Core", exact: true }).count(), 0);
  await page.evaluate(() => {
    card.hass = { ...card.h, user: { id: "owner", is_admin: true, is_owner: true } };
  });
  await click("Restart Core");
  await page.clock.fastForward(61000);
  await click("Restart Core now");
  assert.deepEqual(await page.evaluate(() => coreCalls), []);
  await click("Restart Core");
  await click("Restart Core now");
  assert.deepEqual(await page.evaluate(() => coreCalls), [["homeassistant", "restart", {}]]);
  await page.evaluate(() => card.remove());
  assert.deepEqual(errors, []);
  assert.deepEqual(outbound, []);
  if (measure) {
    const coverage = await page.coverage.stopJSCoverage();
    for (const asset of ["panel.js", "workspace.js"]) {
      const record = coverage.find((x) => x.url.includes("/" + asset));
      const mask = new Uint8Array(record.source.length);
      const ranges = record.functions
        .flatMap((f) => f.ranges)
        .sort((a, b) => b.endOffset - b.startOffset - (a.endOffset - a.startOffset));
      for (const r of ranges) mask.fill(Number(r.count > 0), r.startOffset, r.endOffset);
      const used = mask.reduce((n, v) => n + v, 0) / mask.length;
      if (process.env.REPORT) {
        let i = 0;
        for (const [n, l] of record.source.split("\n").entries()) {
          if (!mask[i + l.search(/\S/)] && l.trim().length > 2)
            console.log(n + 1, l.trim().slice(0, 55));
          i += l.length + 1;
        }
      }
      console.log("Chromium " + asset + " executed source ranges", (used * 100).toFixed(1) + "%");
      assert(used >= 0.95);
    }
  }
  console.log("Panel scenarios passed");
} finally {
  await browser.close();
}
