// Isolated process, disk and hosted sandbox tenant. Never starts a phone provider.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Tms } from "../server/tms.js";
import { nextDate } from "../agent/schedule.js";

const key = process.env.SMOKE_KEY;
assert.ok(key, "Provide a fresh disposable Dellivery SMOKE_KEY");
const api = new Tms(key);
const created = await api.request(
  "/sandbox/ndr",
  {
    reason_code: "CUSTOMER_NOT_REACHABLE",
    language: "hi",
    customer_name: "Relay polling check",
  },
  randomUUID(),
);
const awb = created.awb ?? created.ndr?.awb ?? created.data?.awb;
assert.ok(awb);
const token = randomUUID();
const dir = mkdtempSync(join(tmpdir(), "relay-feed-"));
let child, base;
async function start() {
  child = spawn(process.execPath, ["server/main.js"], {
    env: {
      PATH: process.env.PATH,
      DATA_DIR: dir,
      HOST: "127.0.0.1",
      PORT: "0",
      TMS_API_KEY: key,
      OPS_TOKEN: token,
      ENABLE_EVAL: "false",
      VOICE_ENABLED: "false",
      REMINDER_MINUTES: "0.1",
      HANDOFF_MINUTES: "0.1",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const [started] = await once(child.stdout, "data", {
    signal: AbortSignal.timeout(10000),
  });
  const port = Number(started.toString().match(/listening on port (\d+)/)?.[1]);
  assert.ok(port, "Worker failed to bind");
  base = "http://127.0.0.1:" + port + "/api/";
}
async function stop() {
  if (child && child.exitCode === null) {
    const exited = once(child, "exit");
    child.kill("SIGTERM");
    await exited;
  }
}
async function request(path, body) {
  const headers = { "Content-Type": "application/json" };
  if (path.startsWith("desk")) headers.Authorization = "Bearer " + token;
  const r = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers,
    body: JSON.stringify(body),
  });
  assert.equal(r.status, 200);
  return r.json();
}
async function waitFor(read, done, limit = 180000) {
  const until = Date.now() + limit;
  do {
    const data = await read();
    if (done(data)) return data;
    await delay(1800);
  } while (Date.now() < until);
  assert.fail("Timed out waiting for live feed or worker");
}
try {
  await start();
  assert.equal((await fetch(base + "desk")).status, 401);
  assert.equal(
    (await fetch(base + "eval/conversations", { method: "POST" })).status,
    404,
  );
  const feed = await waitFor(
    () => request("desk"),
    (d) => d.feed.state === "connected" && d.cases.some((c) => c.awb === awb),
  );
  assert.equal(feed.mode, "live");
  assert.equal(new Set(feed.cases.map((c) => c.id)).size, feed.cases.length);
  console.log(
    "Authenticated polling loaded",
    feed.cases.length,
    "distinct incidents including the newly created shipment",
  );
  const id = feed.cases.find((c) => c.awb === awb).id;
  const detail = () => request("desk/" + id);
  const silent = await waitFor(detail, (d) => d.status === "human", 120000);
  assert.equal(
    silent.timeline.filter((e) => e.label === "One reminder sent").length,
    1,
  );
  assert.equal(
    silent.timeline.filter((e) => e.label === "No reply · assigned to desk")
      .length,
    1,
  );
  assert.equal(silent.timeline.filter((e) => e.role === "agent").length, 2);
  assert.equal((await api.shipment(awb)).timeline.length, 1);
  console.log(
    "Automatic reminder fired once. Silence went to the desk without a TMS mutation.",
  );
  await request("desk/" + id, { op: "release" });
  const say = (text) => request("chat/" + id, { text });
  const date = nextDate(Date.now());
  await say(date + " शाम");
  const before = await detail();
  assert.equal(before.proposal?.body.slot, "evening");
  assert.equal(before.proposal.body.date, date);
  await stop();
  await start();
  const recovered = await detail();
  assert.deepEqual(recovered.proposal, before.proposal);
  assert.equal(recovered.id, id);
  console.log(
    "Restart recovered the encrypted pending proposal and original customer link",
  );
  await Promise.all([say("हाँ"), say("हाँ")]);
  const final = await api.shipment(awb);
  assert.equal(final.next_attempt?.slot, "evening");
  assert.equal(final.next_attempt.date, date);
  assert.equal(
    final.timeline.filter((e) => e.event === "REATTEMPT_SCHEDULED").length,
    1,
  );
  const saved = await detail();
  assert.equal(saved.status, "resolved");
  assert.equal(saved.outcome, "reattempt");
  assert.equal(
    saved.timeline.filter((e) => e.label === "One reminder sent").length,
    1,
  );
  console.log(
    "Concurrent Hindi confirmations created one matching re-attempt in the hosted TMS",
  );
} finally {
  await stop();
  rmSync(dir, { recursive: true, force: true });
}
