// Exercise real UI roles in an isolated synthetic inbox. No external phone calls.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000";
const dir = ".local/ci";
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 850 } });
const button = (name, p = page) =>
  p.getByRole("button", { name, exact: typeof name === "string" });
const click = (name, p) => button(name, p).click();
const see = (text, p = page) =>
  p
    .getByText(text, { exact: typeof text === "string" })
    .first()
    .waitFor({ state: "visible" });
const errors = [];
const screenshot = async (name) => {
  if (name !== "failure")
    await page
      .locator(".call-actions button:disabled")
      .first()
      .waitFor({ state: "hidden" });
  await page.screenshot({ path: dir + "/" + name + ".png" });
};
const send = async (text, p = page) => {
  await p.getByRole("textbox", { name: "Message", exact: true }).fill(text);
  await click("Send message", p);
};
const open = async (
  voice = false,
  reason = "CUSTOMER_NOT_REACHABLE",
  lang = "en",
) => {
  await click("Next shipment");
  await page.getByLabel("Failure reason").selectOption(reason);
  await page.getByLabel("Starting language").selectOption(lang);
  await click("Open shipment");
  await page.locator("dialog").waitFor({ state: "hidden" });
  if (voice) await click("Browser call");
  await button(voice ? "Answer" : "Send reminder").waitFor({
    state: "visible",
  });
};
const checkLayout = async () => {
  const widths = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    window.innerWidth,
  ]);
  assert.ok(widths[0] <= widths[1], JSON.stringify(widths));
};
function capture(p) {
  p.setDefaultTimeout(base.startsWith("https:") ? 25000 : 10000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("response", (r) => {
    if (r.status() >= 500) errors.push("HTTP " + r.status());
  });
}
capture(page);
try {
  await page.goto(base);
  await see(/TMS sandbox · .* available/);
  await see("Browser call");
  assert.doesNotMatch(await page.locator("body").innerText(), /demo|simulat/i);
  await page.getByLabel("Search conversations").fill("nothing-zzzz");
  await see(/No conversations/);
  await click("Clear search");
  await click("Filter conversations");
  await page.getByLabel("Language", { exact: false }).selectOption("en");
  await click("Done");
  assert.ok((await page.locator(".case").count()) > 0);
  await click("Filter conversations");
  await click("Clear filters");
  await click("Done");
  await click("Change sort order");
  await click("Change sort order");
  await click("Take over");
  await see("Resume AI");
  await click(/Needs you/);
  await page.locator(".case").first().click();
  await see("Resume AI");
  await click("All");
  console.log("Search, reset, language filter, sorting and desk queue passed");
  await open(true);
  await screenshot("incoming");
  await click("Answer");
  await see(/Schedule another attempt/);
  await click("Mute");
  await click("Unmute");
  await click("Replay");
  await click(/Schedule another attempt/);
  await see(/Choose a delivery time/);
  await page.setViewportSize({ width: 1366, height: 768 });
  await checkLayout();
  const callFits = () =>
    page
      .locator(".call-area")
      .evaluate(
        (el) =>
          el.scrollHeight <= el.clientHeight + 1 &&
          el.scrollWidth <= el.clientWidth + 1,
      );
  assert.ok(await callFits(), "Keypad and hang up should fit on a laptop");
  await page.setViewportSize({ width: 1366, height: 850 });
  await click(/Evening/);
  await see(/Schedule delivery for/);
  await click(/Change selection/);
  await click(/Schedule another attempt/);
  await click(/Afternoon/);
  await see(/Schedule delivery for .*Afternoon/);
  await screenshot("voice");
  await click(/^1\s*Confirm$/);
  await see("Re-attempt scheduled");
  await click("Check TMS status");
  await see(/REATTEMPT SCHEDULED · COD/);
  await click("All events");
  await see(/Voice read-back/);
  console.log(
    "Voice, mute, replay, changed slot, confirmed delivery and timeline passed",
  );
  await open(true, "ADDRESS_ISSUE");
  await click("Decline");
  await see("Resume AI");
  await click("Resume AI");
  await see("Take over");
  await click("Take over");
  const [customer] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("link", { name: "Open customer chat" }).click(),
  ]);
  capture(customer);
  await send("Can we check my location?", customer);
  await see(/Can we check my location/);
  await send("We can offer free delivery");
  await see(/blocked by safety policy/);
  await send("What is your closest landmark?");
  await see(/What is your closest landmark/, customer);
  await send("STOP", customer);
  await see("Conversation closed", customer);
  await see("Opted out");
  await customer.close();
  console.log("Two-tab takeover, blocked promise and customer STOP passed");
  await open(false, "ADDRESS_ISSUE");
  // Delay the inbox refresh beyond the agent's response. A fast typist must
  // not lose their second answer when the first send finishes.
  const slowInbox = async (route) => {
    if (route.request().method() === "GET")
      await new Promise((resolve) => setTimeout(resolve, 650));
    await route.continue();
  };
  await page.route("**/api/desk", slowInbox);
  await send("Flat 45, Garden Road, near Green Library, pin 999999");
  await see(/don’t serve/);
  await send("560038");
  await page.unroute("**/api/desk", slowInbox);
  await see("Yes, confirm");
  await click("Yes, confirm");
  await see("Address updated");
  if (base.startsWith("https:")) {
    await click("Check TMS status");
    await see(/ADDRESS UPDATED ·/);
  }
  await open();
  await send("  <b>Hello</b>  ");
  await see(/<b>Hello<\/b>/);
  assert.equal(await page.locator(".thread b").count(), 0);
  await click("STOP");
  await see("Opted out");
  console.log("Unserviceable PIN correction and safe rendering passed");
  for (const width of [320, 390, 735, 768, 1024, 1280, 1536]) {
    await page.setViewportSize({ width, height: 844 });
    await checkLayout();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await click("Back to conversations");
  await page.setViewportSize({ width: 320, height: 680 });
  await checkLayout();
  await open(true);
  await click("Stop all messages and calls");
  await page.locator(".closed").filter({ hasText: "Opted out" }).waitFor();
  await click("Back to conversations");
  await page.setViewportSize({ width: 390, height: 844 });
  await open(true, "COD_NOT_READY", "ta");
  await click("Answer");
  await see(/கட்டண இணைப்பு பெற/);
  await click(/கட்டண இணைப்பு பெற/);
  await page
    .locator(".phone-panel")
    .getByText(/முன்பணமாக மாற்றி/)
    .waitFor();
  assert.ok(await callFits(), "Mobile Tamil keypad should fit");
  await screenshot("voice-mobile");
  await click(/உறுதி செய்ய/);
  await see("Payment link sent");
  await click("Shipment details");
  await see("Shipment details");
  await page.getByRole("button", { name: "Close shipment details" }).click();
  await click("Back to conversations");
  await open(true, "CUSTOMER_NOT_REACHABLE", "hi");
  await click("Answer");
  await click(/सभी संदेश और कॉल बंद करें/);
  await see("Opted out");
  await click("Back to conversations");
  await click("Insights");
  await see("Recovery by language");
  await checkLayout();
  assert.deepEqual(errors, []);
  console.log(
    "Responsive widths, mobile details, Tamil prepaid and Hindi opt-out passed",
  );
} catch (err) {
  await screenshot("failure");
  throw err;
} finally {
  await browser.close();
}
