import { test } from "node:test";
import assert from "node:assert/strict";
import { Tms, Window } from "../server/tms.js";

test("committed POST with a dropped response is retried with identical key and bytes", async () => {
  const seen = new Map(),
    requests = [];
  const api = new Tms("fixture", {
    wait: async () => {},
    send: async (url, init) => {
      requests.push(init);
      assert.ok(url.endsWith("/shipments/XYZ/reattempt"));
      seen.set(init.headers["Idempotency-Key"], init.body);
      if (requests.length === 1) throw Error("lost ack");
      return Response.json({ ok: true });
    },
  });
  await api.write("XYZ", "reattempt", { slot: "morning" }, "stable-key");
  assert.equal(seen.size, 1);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].headers["Idempotency-Key"], "stable-key");
  assert.equal(requests[0].body, requests[1].body);
});
test("feed follows next_page, backs off once on 500, and stops at null", async () => {
  let n = 0,
    backoff = [];
  const client = new Tms("test", {
    wait: async (ms) => backoff.push(ms),
    send: async (url) => {
      if (!n++) return new Response("", { status: 500 });
      const page = +new URL(url).searchParams.get("page");
      return Response.json({ data: [page], next_page: page === 1 ? 7 : null });
    },
  });
  assert.deepEqual(await Array.fromAsync(client.pages()), [[1], [7]]);
  assert.ok(backoff.length === 1 && backoff[0] >= 250);
});
test("31st request waits for a full rolling window", async () => {
  let now = 0;
  const limit = new Window(
    () => now,
    async (d) => {
      now += d;
    },
  );
  for (let i = 0; i < 30; i++) await limit.take();
  assert.equal(now, 0);
  await limit.take();
  assert.ok(now >= 60000);
});
test("retry-after cools down the whole key, 422 is final", async () => {
  let n = 0;
  const limit = new Window(Date.now, async (d) => {
    assert.ok(d > 9000);
    limit.until = 0;
  });
  const api = new Tms("x", {
    limit,
    wait: async () => {},
    send: async () =>
      ++n === 1
        ? new Response("", { status: 429, headers: { "Retry-After": "10" } })
        : new Response("", { status: 422 }),
  });
  await assert.rejects(api.lookup("X"), { status: 422 });
  assert.equal(n, 2);
});
