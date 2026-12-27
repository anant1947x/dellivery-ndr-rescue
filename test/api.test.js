import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { Store } from "../server/store.js";
import { Service } from "../server/service.js";
import { createApp } from "../server/app.js";
import { digest } from "../server/tms.js";
const now = Date.parse("2026-12-21T09:00:00Z");
async function fixture(t, enableEval = true) {
  const store = new Store(":memory:");
  const writes = [];
  const client = (key) => ({
    id: digest(key),
    async lookup(awb) {
      return {
        awb,
        customer: { name: "Example", phone: "redacted-phone" },
        ndr_id: awb,
        brand: "Test",
        reason_code: "CUSTOMER_NOT_REACHABLE",
      };
    },
    async write(...args) {
      writes.push(args);
    },
  });
  const svc = new Service(store, { client, clock: () => now });
  const server = createApp(svc, { enableEval }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    store.close();
  });
  const api = async (path, body, cookie) => {
    const r = await fetch(
      "http://127.0.0.1:" + server.address().port + "/api/" + path,
      {
        method: body ? "POST" : "GET",
        headers: { "Content-Type": "application/json", Cookie: cookie || "" },
        body: body ? JSON.stringify(body) : undefined,
      },
    );
    return {
      status: r.status,
      cookie: r.headers.get("set-cookie")?.split(";")[0],
      json: await r.json(),
    };
  };
  return { api, writes, store };
}
const start = { awb: "DLV1", tms_api_key: "secret-credential" };
const path = "eval/conversations";
test("eval endpoints are disabled by default", async (t) => {
  const { api } = await fixture(t, false);
  assert.equal((await api(path, start)).status, 404);
});
test("exact hook contract, tenant isolation, encrypted credentials, one write on concurrent messages", async (t) => {
  const { api, writes, store } = await fixture(t);
  const { json } = await api(path, start);
  assert.equal(json.messages.length, 1);
  assert.deepEqual(Object.keys(json.messages[0]), ["text"]);
  const row = store.db.prepare("SELECT payload FROM cases").get();
  assert.equal(Buffer.from(row.payload).includes("secret-credential"), false);
  const id = json.conversation_id;
  assert.equal((await api(path, start)).json.conversation_id, id);
  assert.notEqual(
    (await api(path, { ...start, tms_api_key: "other" })).json.conversation_id,
    id,
  );
  assert.equal((await api("desk/" + id)).status, 404);
  const send = (text) => api(path + "/" + id + "/messages", { text });
  const reply = await send("कल सुबह");
  assert.match(reply.json.messages[0].text, /सुबह/);
  assert.equal(writes.length, 0);
  await Promise.all([send("हाँ"), send("हाँ")]);
  assert.equal(writes.length, 1);
  assert.equal(writes[0][2].date, "2026-12-22");
});
test("suppression extends across incidents for same tenant and phone", async (t) => {
  const { api, writes } = await fixture(t);
  const { json } = await api(path, start);
  const p = path + "/" + json.conversation_id + "/messages";
  assert.equal((await api(p, { text: "STOP" })).json.messages.length, 1);
  assert.deepEqual((await api(p, { text: "ok" })).json.messages, []);
  assert.equal((await api(path, { ...start, awb: "DLV2" })).status, 410);
  assert.equal(writes[0][1], "opt_out");
});
test("two demo visitors cannot control one another’s threads", async (t) => {
  const { api } = await fixture(t);
  const { cookie, json } = await api("desk");
  const p = "desk/" + json.cases[0].id;
  assert.equal((await api(p)).status, 404);
  assert.equal((await api(p, { op: "take" }, cookie)).json.status, "human");
  assert.equal(
    (
      await api(p, { op: "send", text: "We can help" }, cookie)
    ).json.timeline.at(-1).role,
    "operator",
  );
});
test("demo failure drill runs the retry path with one logical mutation", async (t) => {
  const { api } = await fixture(t);
  const { cookie, json } = await api("desk", {
    reason: "CUSTOMER_NOT_REACHABLE",
    lang: "en",
    dropAck: true,
  });
  const p = "desk/" + json.id;
  await api(p, { op: "customer", text: "tomorrow morning" }, cookie);
  const result = await api(p, { op: "customer", text: "yes" }, cookie);
  assert.equal(result.json.writes, 1);
  assert.equal(result.json.attempts, 2);
  assert.equal(result.json.outcome, "reattempt");
});
test("sandbox desk requires the key, cannot leak into demo, disconnect revokes the session", async (t) => {
  const { api } = await fixture(t);
  const { cookie, json } = await api("sandbox", start);
  const p = "desk/" + json.id;
  assert.equal((await api(p)).status, 404);
  assert.equal((await api("chat/" + json.id)).status, 404);
  const list = await api("desk", null, cookie);
  assert.equal(list.json.mode, "sandbox");
  assert.equal(list.json.cases.length, 1);
  assert.equal((await api(p, { op: "advance" }, cookie)).status, 409);
  assert.equal((await api(p, null, cookie)).status, 200);
  await api("sandbox/disconnect", {}, cookie);
  assert.equal((await api(p, null, cookie)).status, 404);
});
test("skip wait demonstrates a single nudge then human ownership", async (t) => {
  const { api } = await fixture(t);
  const { cookie, json } = await api("desk", {
    reason: "ADDRESS_ISSUE",
    lang: "en",
  });
  const skip = () => api("desk/" + json.id, { op: "advance" }, cookie);
  assert.equal((await skip()).json.reminded, true);
  assert.equal((await skip()).json.status, "human");
  assert.equal((await skip()).status, 409);
});
