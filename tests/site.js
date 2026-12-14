import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1050, height: 1100 } });
  const violations = [];
  page.setDefaultTimeout(4000);
  page.on("pageerror", (e) => violations.push(e.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (
      url.origin !== "http://demo.invalid" ||
      !/^\/(?:index\.html|[a-z]+\.(?:css|png|js))$/.test(url.pathname)
    ) {
      violations.push(url.origin);
      return route.abort();
    }
    return route.fulfill({ path: "_site" + url.pathname });
  });
  await page.goto("http://demo.invalid/index.html");
  const click = (name) => page.getByRole("button", { name, exact: true }).first().click();
  await page.locator("summary").first().click();
  await page.getByText("Security · curl, libcurl4").waitFor();
  if (process.env.DOC_CAPTURE)
    await page.locator("section[aria-label]").screenshot({ path: "docs/preview.png" });
  await click("Restart");
  await click("Review");
  await click("Restart now");
  await page.getByText("Demo only. Nothing was sent.").waitFor();
  await click("Activity");
  await page.getByText("Simulated").waitFor();
  await page.setViewportSize({ width: 375, height: 810 });
  await click("Automatic Updates");
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  assert.deepEqual(violations, []);
  console.log("Demo passed with no external requests.");
} finally {
  await browser.close();
}
