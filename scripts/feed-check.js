// Full feed exercise, offline by default. Never sends a write or prints an event.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Tms } from "../server/tms.js";
import { Store } from "../server/store.js";
import { Service } from "../server/service.js";

const live = process.argv.includes("--live");
const key = live
  ? process.env.SMOKE_KEY ||
    JSON.parse(readFileSync(".local/tenant.json")).api_key
  : "offline";
const events = live
  ? null
  : readFileSync(process.argv[2] || ".local/pack/ndr_events.jsonl", "utf8")
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line));
let pages = 0;
const api = new Tms(
  key,
  live
    ? {}
    : {
        limit: { take: async () => {} },
        send: async (url) => {
          const page = Number(new URL(url).searchParams.get("page"));
          pages++;
          const data = events
            .slice((page - 1) * 50, page * 50)
            .map((e) => structuredClone(e));
          return Response.json({
            data,
            next_page: page * 50 < events.length ? page + 1 : null,
          });
        },
      },
);
const store = new Store(":memory:");
const service = new Service(store, { client: () => api });
for (let i = 0; i < (live ? 1 : 2); i++) {
  await service.poll(key);
  assert.equal(service.feed.state, "connected");
  const cases = store.all("live:" + api.id);
  assert.equal(cases.length, live ? service.feed.count : events.length);
  assert.ok(
    cases.every(
      (c) =>
        !c.event.customer.phone &&
        c.timeline.filter((e) => e.role === "agent").length === 1,
    ),
  );
  console.log(
    "Scan",
    i + 1,
    "·",
    service.feed.count,
    "open NDRs ·",
    cases.length,
    "unique threads · one opener each",
  );
}
if (!live) assert.equal(pages, 2 * Math.ceil(events.length / 50));
store.close();
