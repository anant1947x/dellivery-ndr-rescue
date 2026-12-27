// Opt-in. Uses the hosted TMS, the built desk and separate Chrome profiles.
// Run only against your trusted Relay host with a fresh disposable tenant.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";
import { Tms } from "../server/tms.js";
import { nextDate } from "../agent/schedule.js";

const key = process.env.SMOKE_KEY;
const base = new URL(process.env.BASE_URL);
assert.ok(key, "Supply a disposable SMOKE_KEY");
assert.ok(base.protocol === "https:" || base.hostname === "127.0.0.1");
const tms = new Tms(key);
const shipment = await tms.request(
  "/sandbox/ndr",
  {
    reason_code: "CUSTOMER_NOT_REACHABLE",
    language: "en",
    customer_name: "Relay verification",
  },
  randomUUID(),
);
const awb = shipment.awb ?? shipment.data?.awb ?? shipment.ndr?.awb;
assert.ok(awb);
const initial = await tms.shipment(awb);
assert.equal(initial.status, "NDR");
assert.equal(initial.timeline.length, 1);
console.log("New NDR created and read back directly from the TMS");
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const ops = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  const errors = [];
  for (const page of [ops, mobile]) {
    page.setDefaultTimeout(24000);
    page.on("pageerror", () => errors.push("script error"));
  }
  const click = (page, name) =>
    page.getByRole("button", { name, exact: true }).click();
  const see = (page, text) =>
    page
      .getByText(text, { exact: typeof text === "string" })
      .first()
      .waitFor();
  const say = async (page, text) => {
    await page.getByLabel("Message", { exact: true }).fill(text);
    await click(page, "Send message");
    await page
      .getByRole("log")
      .getByText(text, { exact: false })
      .first()
      .waitFor();
  };
  await ops.goto(base.origin);
  assert.equal(new URL(ops.url()).origin, base.origin);
  await ops.getByRole("button", { name: /Switch tenant|Connect TMS/ }).click();
  await ops.getByLabel("Sandbox API key").fill(key);
  await ops.getByLabel("Open shipment AWB").fill(awb);
  await click(ops, "Open tenant inbox");
  await see(ops, "TMS linked");
  await see(ops, awb);
  const link = await ops
    .getByRole("link", { name: "Open customer chat" })
    .getAttribute("href");
  const chatURL = new URL(link, base);
  assert.equal(chatURL.origin, base.origin);
  assert.ok(!chatURL.href.includes(awb) && !chatURL.href.includes(key));
  const chatPath = "/api/chat/" + chatURL.hash.split("/").pop();
  // Use each page's actual network session and cookies. Avoid a third network
  // stack with different proxy or DNS settings from the two Chrome profiles.
  const read = (page, path) =>
    page.evaluate(async (path) => {
      const response = await fetch(path, {
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
      return { status: response.status, data: await response.json() };
    }, path);
  const desk = (await read(ops, "/api/desk")).data;
  assert.equal(desk.cases.length, 1);
  const id = desk.cases[0].id;
  const detailPath = "/api/desk/" + id;
  await mobile.goto(chatURL.href);
  assert.equal(new URL(mobile.url()).origin, base.origin);
  assert.equal((await read(mobile, detailPath)).status, 404);
  const state = async () => (await read(ops, detailPath)).data;
  const chat = await read(mobile, chatPath);
  assert.equal(
    chat.status,
    200,
    "The mobile customer must not need the operator cookie",
  );
  const publicView = chat.data;
  for (const field of [
    "key",
    "contact",
    "destination",
    "scope",
    "event",
    "awb",
    "pending",
  ])
    assert.ok(!(field in publicView));
  await mobile.getByRole("log").locator(".bubble").first().waitFor();
  console.log(
    "Separate customer browser received the opener without desk access",
  );
  await click(ops, "Take over");
  await see(ops, "Resume AI");
  await say(mobile, "Please check if I can change the date");
  await see(ops, /Please check if I can change the date/);
  await say(ops, "Please choose a time that works for you.");
  await see(mobile, /Please choose a time that works for you/);
  await click(ops, "Resume AI");
  await see(ops, "Take over");
  console.log("Two-way operator handoff and resume passed");
  const date = nextDate(Date.now());
  await say(mobile, date + " morning");
  await see(ops, "Yes, confirm");
  assert.equal((await state()).proposal?.body.slot, "morning");
  await say(mobile, "Instead, make that evening");
  await mobile
    .getByRole("log")
    .locator(".bubble")
    .last()
    .filter({ hasText: /evening/i })
    .waitFor();
  assert.equal((await state()).proposal?.body.slot, "evening");
  assert.equal(
    (await tms.shipment(awb)).timeline.length,
    initial.timeline.length,
  );
  await mobile.reload();
  await mobile
    .getByRole("log")
    .locator(".bubble")
    .last()
    .filter({ hasText: /evening/i })
    .waitFor();
  await say(mobile, "Yes, confirm");
  await see(mobile, /Conversation closed/);
  await see(ops, "Re-attempt scheduled");
  await click(ops, "Check TMS status");
  await see(ops, /REATTEMPT SCHEDULED · COD/);
  const duplicate = await mobile.evaluate(
    async (path) =>
      (
        await fetch(path, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: "yes" }),
          redirect: "error",
        })
      ).status,
    chatPath,
  );
  assert.equal(duplicate, 200);
  const final = await tms.shipment(awb);
  assert.equal(final.next_attempt.date, date);
  assert.equal(final.next_attempt.slot, "evening");
  assert.equal(
    final.timeline.filter((x) => x.event === "REATTEMPT_SCHEDULED").length,
    1,
  );
  assert.equal(
    (await state()).timeline.filter(
      (x) => x.label === "TMS acknowledged · reattempt",
    ).length,
    1,
  );
  console.log(
    "Correction and refresh persisted. Duplicate confirmation resulted in one verified courier booking.",
  );
  await ops.reload();
  await see(ops, "Re-attempt scheduled");
  await see(ops, "1 of 1 resolved");
  await click(ops, "Disconnect");
  await see(ops, /Switch tenant|Connect TMS/);
  assert.equal((await read(ops, detailPath)).status, 404);
  assert.equal((await read(mobile, chatPath)).status, 404);
  await see(mobile, "This chat link is no longer active.");
  assert.deepEqual(errors, []);
  console.log(
    "Metrics, refresh, tenant disconnect and customer link revocation passed",
  );
} finally {
  await browser.close();
}
