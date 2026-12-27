// CI launches a clean Chrome context against the local synthetic inbox only.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const dir = ".local/ci";
mkdirSync(dir, { recursive: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const seen = (text) =>
    page.getByText(text, { exact: true }).first().waitFor({ state: "visible" });
  await page.goto("http://127.0.0.1:3000");
  await seen("Browser call");
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ animations: "disabled", path: dir + "/desk.png" });
  await click("Next shipment");
  await page.getByLabel("Starting language").selectOption("en");
  await click("Open shipment");
  await page.locator("dialog").waitFor({ state: "hidden" });
  await seen("Browser call");
  // Use the next eligible day, including when CI happens to run on a Saturday.
  const day =
    new Date(Date.now() + 19800000).getUTCDay() === 6
      ? "day after tomorrow"
      : "tomorrow";
  await page.getByLabel("Message", { exact: true }).fill(day + " evening");
  await click("Send message");
  await click("Yes, confirm");
  await seen("Re-attempt scheduled");
  await seen("TMS response lost · attempt 1");
  await click("Check TMS status");
  await seen("REATTEMPT SCHEDULED · COD");
  await page.screenshot({ animations: "disabled", path: dir + "/retry.png" });
  await click("Next shipment");
  await click("Open shipment");
  await page.locator("dialog").waitFor({ state: "hidden" });
  await click("Send reminder");
  await click("Take over");
  await seen("Human desk");
  await page
    .getByLabel("Message", { exact: true })
    .fill("I can help with this delivery.");
  await click("Send message");
  await seen("Desk agent");
  await click("Insights");
  await seen("Recovery by language");
  await page.screenshot({
    animations: "disabled",
    path: dir + "/insights.png",
  });
  await click("Back to inbox");
  await page.setViewportSize({ width: 390, height: 844 });
  await click("Next shipment");
  await page.getByLabel("Failure reason").selectOption("COD_NOT_READY");
  await page.getByLabel("Starting language").selectOption("ta");
  await click("Open shipment");
  await page.locator("dialog").waitFor({ state: "hidden" });
  await click("ஆன்லைனில் செலுத்தலாமா?");
  await seen("ஆம், சரி");
  await page.screenshot({ animations: "disabled", path: dir + "/tamil.png" });
  await click("ஆம், சரி");
  await seen("Payment link sent");
  assert.deepEqual(errors, []);
  console.log(
    "Passed desktop, lost acknowledgement, handoff, insights and Tamil mobile chat.",
  );
} finally {
  await browser.close();
}
