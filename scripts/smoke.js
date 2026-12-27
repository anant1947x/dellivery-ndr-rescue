// Run against a disposable sandbox tenant only. Creates fresh NDRs and changes them.
import { readFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Tms } from "../server/tms.js";
import { nextDate } from "../agent/schedule.js";
import assert from "node:assert/strict";

const base = process.env.BASE_URL || "http://127.0.0.1:3000";
const key =
  process.env.SMOKE_KEY ||
  (existsSync(".local/tenant.json") &&
    JSON.parse(readFileSync(".local/tenant.json")).api_key);
if (!key) throw Error("Set SMOKE_KEY to a disposable sandbox API key");
const tms = new Tms(key);
async function send(path, payload) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await post(path, payload);
    } catch (err) {
      if (err.cause?.code !== "UND_ERR_CONNECT_TIMEOUT" || attempt === 3)
        throw err;
    }
  }
}
async function post(path, payload) {
  const r = await fetch(base + "/api/eval/conversations" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    redirect: "error",
  });
  assert.equal(r.status, 200);
  return r.json();
}
const date = nextDate(Date.now());
for (const [reason, turns] of [
  ["CUSTOMER_NOT_REACHABLE", [date + " evening", "yes", "yes"]],
  ["ADDRESS_ISSUE", ["House 8, Oak Street, near Blue Cafe, 560038", "yes"]],
  ["COD_NOT_READY", ["UPI link bhejo", "haan"]],
  ["CUSTOMER_REFUSED", ["நான் இதை ஆர்டர் செய்யவில்லை. ரத்து செய்யுங்கள்.", "ஆம்"]],
  ["FUTURE_DELIVERY_REQUESTED", ["STOP", "tomorrow afternoon"]],
]) {
  const event = await tms.request(
    "/sandbox/ndr",
    { reason_code: reason, language: "en", customer_name: "Pilot Test" },
    randomUUID(),
  );
  const awb = event.awb ?? event.data?.awb ?? event.ndr?.awb;
  if (!awb)
    throw Error("Unexpected event shape " + Object.keys(event).join(","));
  const opened = await send("", { awb, tms_api_key: key });
  assert.ok(opened.messages[0].text);
  for (const text of turns) {
    const result = await send("/" + opened.conversation_id + "/messages", {
      text,
    });
    assert.ok(Array.isArray(result.messages));
  }
  const check = await tms.shipment(awb);
  console.log(
    reason,
    check.status,
    check.payment_mode,
    check.opted_out,
    check.timeline.map((e) => e.event),
  );
  if (reason === "CUSTOMER_NOT_REACHABLE") {
    assert.equal(check.next_attempt?.date, date);
    assert.equal(check.next_attempt?.slot, "evening");
    assert.equal(check.timeline.length, 2);
  }
  if (reason === "ADDRESS_ISSUE")
    assert.equal(check.address.line1, "House 8, Oak Street");
  if (reason === "COD_NOT_READY") {
    assert.equal(check.payment_mode, "PREPAID_PENDING");
    assert.ok(check.timeline.some((e) => e.event === "PAYMENT_LINK_SENT"));
  }
  if (reason === "CUSTOMER_REFUSED") assert.match(check.status, /rto|return/i);
  if (reason === "FUTURE_DELIVERY_REQUESTED")
    assert.equal(check.opted_out, true);
}
