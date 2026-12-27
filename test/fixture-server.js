// Only launched by CI. No credentials or external network needed.
import { Service } from "../server/service.js";
import { Store } from "../server/store.js";
import { Tms } from "../server/tms.js";
import { createApp } from "../server/app.js";
import { DispatchQueue } from "../server/queue.js";
import { example } from "./shipments.js";
// The readiness probe and both Chrome sessions consume separate assignments.
const rows = Array.from({ length: 180 }, (_, i) => ({
  ...example(i, Date.now(), undefined, ["en", "hi", "ta"][i % 3]),
  awb: "DLV" + (784290361 + i * 783),
}));
const actions = new Map();
const send = async (url, { method, headers, body }) => {
  if (url.includes("/ndr?"))
    return Response.json({ data: rows, next_page: null });
  if (url.includes("/pincodes/"))
    return Response.json({ serviceable: !url.endsWith("999999") });
  const [, awb, op] = url.match(/shipments\/([^/]+)\/?(.*)/);
  if (method === "GET")
    return Response.json({
      awb,
      payment_mode: "COD",
      status: actions.has(awb) ? "REATTEMPT_SCHEDULED" : "NDR",
      timeline: [
        {
          event: actions.has(awb) ? "REATTEMPT_SCHEDULED" : "DELIVERY_FAILED",
          at: Date.now(),
        },
      ],
    });
  const key = headers["Idempotency-Key"];
  if (!actions.has(awb)) {
    actions.set(awb, { key, body });
    if (op === "reattempt") throw Error("Lost acknowledgement");
  } else if (actions.get(awb).key !== key || actions.get(awb).body !== body)
    return new Response("", { status: 409 });
  return Response.json({ ok: true });
};
const client = new Tms("fixture", { send, limit: { take: async () => {} } });
const service = new Service(new Store(":memory:"), { client: () => client });
const queue = new DispatchQueue(service, "fixture", 0);
await queue.refresh();
createApp(service, { queue }).listen(
  Number(process.env.PORT || 3000),
  "127.0.0.1",
);
