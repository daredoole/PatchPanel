// Offline rendering benchmark. Compare runs on the same device and browser version.
import assert from "node:assert/strict";
import { chromium, firefox } from "playwright";
for (const engine of [chromium, firefox]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin === "http://bench.invalid") {
        if (url.pathname === "/")
          return route.fulfill({
            contentType: "text/html",
            body: '<!doctype html><style>body{margin:0;height:100vh}</style><ha-patch-panel></ha-patch-panel><script type="module" src="/panel.js"></script>',
          });
        if (/^\/(?:panel\.js|workspace\.js|policy\.js|panel\.css|waves\.svg|update\.svg)$/.test(url.pathname))
          return route.fulfill({ path: "custom_components/patch_panel/frontend" + url.pathname });
      }
      errors.push("Unexpected request");
      return route.abort();
    });
    await page.goto("http://bench.invalid/");
    await page.evaluate(async () => {
      const card = document.querySelector("ha-patch-panel");
      card.panel = { config: { controls: false } };
      card.hass = { user: { is_admin: true, is_owner: false }, states: {} };
      await new Promise((resolve) => {
        const css = card.shadowRoot.querySelector("link");
        if (css.sheet) resolve();
        else css.onload = resolve;
      });
    });
    for (const size of [100, 1000, 5000]) {
      const result = await page.evaluate(async (size) => {
        const card = document.querySelector("ha-patch-panel");
        const states = Object.fromEntries(
          Array.from({ length: size }, (_, i) => [
            "update.app_" + i,
            {
              state: "on",
              attributes: {
                friendly_name: "Example " + i,
                installed_version: "1",
                latest_version: "2",
              },
            },
          ]),
        );
        const h = {
          states,
          user: { is_admin: true, is_owner: false },
          connected: true,
          callService() {
            throw Error("Unexpected service call");
          },
        };
        card.hass = h;
        const rows = () => card.main.querySelectorAll("section .row").length;
        const measure = (view, expected) => {
          const samples = [];
          for (let i = 0; i < 55; i++) {
            const start = performance.now();
            card.change(view);
            void card.main.scrollHeight;
            if (i >= 5) samples.push(performance.now() - start);
            if (rows() !== expected) throw Error("Rendered row limit changed");
          }
          samples.sort((a, b) => a - b);
          return { p50: +samples[24].toFixed(2), p95: +samples[47].toFixed(2) };
        };
        const home = measure("Home Assistant", 60),
          setup = measure("Setup", 12);
        const initial = card.main.firstElementChild;
        const other = { ...h, states: { ...states, "sensor.unrelated": { state: "22" } } };
        for (let i = 0; i < 500; i++) card.hass = i % 2 ? h : other;
        await new Promise((resolve) => setTimeout(resolve, 650));
        if (card.main.firstElementChild !== initial) throw Error("Unrelated state caused redraw");
        return { size, home, setup };
      }, size);
      console.log(JSON.stringify({ engine: engine.name(), version: browser.version(), ...result }));
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
