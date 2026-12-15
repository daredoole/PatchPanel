import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1050, height: 1100 },
    locale: "en-US",
    timezoneId: "America/New_York",
  });
  await page.clock.setFixedTime(new Date("2026-11-16T14:30:00Z"));
  const violations = [];
  page.setDefaultTimeout(4000);
  page.on("pageerror", (e) => violations.push(e.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (
      url.origin !== "http://demo.invalid" ||
      !/^\/(?:images\/)?[a-z-]+\.(?:html|css|png|js|svg)$/.test(url.pathname) ||
      !fs.existsSync("_site" + url.pathname)
    ) {
      violations.push(url.origin);
      return route.abort();
    }
    return route.fulfill({ path: "_site" + url.pathname });
  });
  await page.goto("http://demo.invalid/index.html");
  const releases = "https://github.com/daredoole/PatchPanel/releases";
  const release = await page.getByRole("link", { name: /Get the beta/ }).getAttribute("href");
  const version = release.split("/tag/v").at(-1);
  assert.match(version, /^\d+\.\d+\.\d+b\d+$/);
  assert.equal(release, releases + "/tag/v" + version);
  const downloads = ["patch_panel-" + version + ".zip", "patch_panel_reporter.py", "SHA256SUMS"];
  const projectLinks = [
    release,
    ...downloads.map((name) => releases + "/download/v" + version + "/" + name),
    "https://my.home-assistant.io/redirect/config_flow_start/?domain=patch_panel",
  ];
  for (const width of [320, 390, 1050]) {
    await page.setViewportSize({ width, height: 1100 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  const capture = Boolean(process.env.DOC_CAPTURE);
  const panel = page.locator("ha-patch-panel");
  async function shot(name, subject = panel) {
    if (capture)
      await subject.screenshot({ path: "docs/images/" + name + ".png", animations: "disabled" });
  }
  async function size(width) {
    await page.setViewportSize({ width, height: 1450 });
    await panel.evaluate((p) => {
      const main = p.shadowRoot.querySelector("main");
      main.scrollTop = 0;
      const article = main.querySelector("article");
      p.style.height =
        Math.ceil(
          article.getBoundingClientRect().height +
            parseFloat(getComputedStyle(main).paddingTop) +
            parseFloat(getComputedStyle(main).paddingBottom),
        ) + "px";
    });
  }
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
  // Reproduce first launch using only the same demo's native update entities.
  await panel.evaluate((p) => {
    p.panel = { config: { controls: false } };
    p.tab = undefined;
    p.hass = {
      ...p.h,
      states: Object.fromEntries(
        Object.entries(p.h.states).filter(([id]) => id.startsWith("update.")),
      ),
    };
  });
  assert.equal(await page.getByRole("button", { name: "Machines" }).count(), 0);
  assert.equal(await page.getByText(/Machine report unavailable/).count(), 0);
  await page.getByText("Weather station").waitFor();
  await click("Light");
  await size(930);
  await shot("first-run");
  await click("Dark");
  await page.setViewportSize({ width: 1050, height: 1100 });
  await page.reload();
  await click("Updates");
  await size(1050);
  await shot("updates");
  await panel.evaluate((p) => {
    p.hass = {
      ...p.h,
      states: {
        ...p.h.states,
        "sensor.homelab_backup_progress": {
          state: "running",
          attributes: {
            v: 1,
            store: "Backup drive",
            free: 1740 * 2 ** 30,
            total: 3600 * 2 ** 30,
            checked: Math.floor(Date.now() / 1000),
            jobs: [
              { id: 21, phase: "finished" },
              { id: 33, phase: "copying", percent: 62 },
            ],
          },
        },
      },
    };
  });
  await click("View queue");
  await size(390);
  await shot("backups-phone");
  await page.reload();
  await click("Setup");
  await page
    .locator(".onboarding")
    .getByText(/passed backup and health checks/)
    .waitFor();
  const setupTree = await panel.ariaSnapshot();
  for (const landmark of [
    'heading "Setup"',
    'link "Pairing settings"',
    'link "Provider settings"',
    'searchbox "Find a source"',
    'button "View machines"',
    "status",
  ])
    assert(setupTree.includes(landmark), landmark);
  await size(1020);
  await page.mouse.move(0, 0);
  await shot("setup");
  await click("View machines");
  await page.locator("summary").first().click();
  await page.getByText("Security · curl, libcurl4").waitFor();
  await size(1050);
  await click("Inventory");
  await page.getByText("Studio server", { exact: true }).waitFor();
  await page.locator("summary").first().click();
  await size(980);
  await shot("inventory");
  await click("Machines");
  await size(1050);
  await page.mouse.move(0, 0);
  const layout = () =>
    panel.evaluate((p) => {
      const nav = p.shadowRoot.querySelector("nav").getBoundingClientRect();
      const main = p.shadowRoot.querySelector("main").getBoundingClientRect();
      const last = p.shadowRoot.querySelector(".foot").getBoundingClientRect();
      return {
        side: nav.right <= main.left + 1 && Math.abs(nav.top - main.top) < 1,
        bottom: nav.top > last.bottom && nav.bottom <= main.bottom,
      };
    });
  assert((await layout()).side);
  if (capture) await page.locator("section[aria-label]").screenshot({ path: "docs/preview.png" });
  await click("Security");
  await page.getByText("High · CVE-2099-9001").waitFor();
  await shot("advisories");
  await click("Machines");
  await size(430);
  assert((await layout()).bottom);
  await shot("machines-phone");
  await page.getByRole("button", { name: /Fleet rollout/ }).click();
  await page.getByLabel("Include Automation").check();
  await page.getByText("Canary · Automation").waitFor();
  await size(1024);
  await shot("rollout");
  await click("Review rollout");
  await click("Review canary");
  await click("Install now");
  await page.clock.setFixedTime(new Date("2026-11-16T14:30:03Z"));
  await page.getByText("All rollout installs verified.").waitFor();
  await page.clock.setFixedTime(new Date("2026-11-16T14:30:00Z"));
  await page.reload();
  await size(430);
  await click("Docker");
  await page.getByText("Music library").waitFor();
  await size(430);
  await shot("docker-phone");
  await click("Install Media indexer · update.media_index");
  await click("Confirm install");
  await page.getByText(/Installing 50%/).waitFor();
  await page.getByText(/updated to 4.3.2/).waitFor();
  assert.equal(await page.getByText("Media indexer", { exact: true }).count(), 0);
  await click("Machines");
  await size(1050);
  await page.locator("summary").first().click();
  await click("Restart");
  await click("Review");
  await shot("restart", page.getByRole("dialog"));
  await click("Restart now");
  await page.getByText("Demo only. Nothing was sent.").waitFor();
  await click("Activity");
  await page.getByText("Simulated").waitFor();
  await size(430);
  await shot("activity-phone");
  await page.setViewportSize({ width: 375, height: 810 });
  await click("Automatic Updates");
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  await page.getByLabel("Automatic installs", { exact: true }).check();
  await page.getByLabel("Automatic installs 21").check();
  await page.getByLabel("Restart reminders", { exact: true }).check();
  await page.getByLabel("Restart reminders 21").check();
  await click("Add blackout");
  await page.getByLabel("Blackout 1 Start").fill("2026-12-24");
  await page.getByLabel("Blackout 1 End").fill("2026-12-27");
  await page.getByLabel("Maintenance notifications").selectOption("2");
  await size(985);
  await click("Review changes");
  const review = page.getByRole("dialog");
  assert.match(await review.innerText(), /03:00.*05:00.*Media server/);
  await shot("schedule-review", review);
  await click("Enable schedule");
  await page.getByText("Schedule saved.").waitFor();
  await page.getByText("Automatic installs on").waitFor();
  await size(985);
  await shot("schedule");
  await page.reload();
  await click("Automatic Updates");
  await page.getByText("Automatic installs off").waitFor();
  for (const title of ["Getting started", "Maintenance", "Troubleshooting"]) {
    await page.getByRole("link", { name: title, exact: true }).first().click();
    await page.locator("body.guide h1").waitFor();
    assert.equal(await page.locator("nav [aria-current=page]").innerText(), title);
    for (const width of [320, 390, 1024]) {
      await page.setViewportSize({ width, height: 810 });
      assert(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        title + " at " + width,
      );
    }
    for (const src of await page
      .locator("a[href]")
      .evaluateAll((links) => links.map((a) => a.getAttribute("href"))))
      if (!src.startsWith("https://")) assert(fs.existsSync("_site/" + src.split("#")[0]), src);
    await page.locator("main img").evaluateAll(async (images) => {
      for (const img of images) {
        img.loading = "eager";
        await img.decode();
        if (!img.alt || !img.naturalWidth) throw Error(img.src);
      }
    });
    await page.getByRole("link", { name: "Try the demo" }).click();
    await page.locator("#demo").waitFor();
  }
  const readme = fs.readFileSync("README.md", "utf8");
  for (const link of projectLinks) {
    assert(readme.includes(link), "Missing README link " + link);
    for (const file of ["_site/getting-started.html", "_site/PatchPanel-guide.html"]) {
      assert(
        fs.readFileSync(file, "utf8").includes('href="' + link + '"'),
        file + " missing " + link,
      );
    }
  }
  const local = [...readme.matchAll(/(?:\]\(|(?:src|href)=")([^)"#]+)/g)]
    .map((m) => m[1])
    .filter((s) => !s.startsWith("https://"));
  assert(local.filter((s) => s.endsWith(".png")).length >= 6);
  for (const path of local) assert(fs.existsSync(path), "Missing README target " + path);
  const offline = await browser.newPage({ viewport: { width: 390, height: 840 } });
  await offline.context().setOffline(true);
  await offline.goto(new URL("../_site/PatchPanel-guide.html", import.meta.url).href);
  assert.equal(await offline.locator("article").count(), 3);
  assert.equal(await offline.locator("main img").count(), 13);
  await offline.locator("main img").evaluateAll(async (images) => {
    for (const img of images) {
      if (!img.src.startsWith("data:image/png;base64,"))
        throw Error("External image in standalone guide");
      img.loading = "eager";
      await img.decode();
    }
  });
  await offline.getByRole("navigation").getByText("Maintenance").click();
  assert(offline.url().endsWith("#maintenance"));
  await offline.getByRole("link", { name: "native container updates" }).click();
  assert(offline.url().endsWith("#docker-and-linux-providers"));
  assert.equal(await offline.locator("#docker-and-linux-providers").count(), 1);
  assert(await offline.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await offline.close();
  assert.deepEqual(violations, []);
  console.log("Demo, README links and illustrated guides passed with no external requests.");
} finally {
  await browser.close();
}
