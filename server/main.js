import { phoneProvider } from "./phone.js";
import { tick } from "../agent/flow.js";
import { DispatchQueue } from "./queue.js";
import { Store } from "./store.js";
import { Service } from "./service.js";
import { createApp } from "./app.js";
const env = process.env;
const key = env.TMS_API_KEY;
const store = new Store(env.DATA_DIR || "./data", env.STATE_SECRET);
const service = new Service(store, {
  phone: phoneProvider(env),
  reminder: Number(env.REMINDER_MINUTES || 30) * 60000,
  handoff: Number(env.HANDOFF_MINUTES || 30) * 60000,
});
const queue =
  !key && env.DESK_TMS_KEY
    ? new DispatchQueue(service, env.DESK_TMS_KEY)
    : null;
if (queue) {
  queue.refresh();
  setInterval(() => queue.refresh(), 300000).unref();
}
const app = createApp(service, {
  queue,
  enableEval: env.ENABLE_EVAL === "true",
  key,
  opsToken: env.OPS_TOKEN,
  cost: Number(env.COST_PER_MESSAGE || 0.6),
});
const port = Number(env.PORT || 3000);
const server = app.listen(port, env.HOST || "127.0.0.1", () =>
  console.log("Relay listening on port " + port),
);
setInterval(
  () =>
    service.work().catch(() => console.error("Background worker unavailable")),
  5000,
).unref();
setInterval(() => store.prune(Date.now()), 3600000).unref();
// A one-shot smoke call is possible only through private server configuration.
if (
  env.VOICE_TEST_RUN &&
  env.VOICE_TEST_TO &&
  service.phone?.allowed(env.VOICE_TEST_TO)
) {
  const fixture = {
    reason_code: "COD_NOT_READY",
    brand: "Relay",
    customer: { preferred_language: "en" },
    awb: "VOICE-CHECK",
  };
  fixture.customer.phone = env.VOICE_TEST_TO;
  fixture.ndr_id = "smoke-" + env.VOICE_TEST_RUN;
  try {
    const c = service.open("live:phone-test", fixture);
    if (!c.voice && !c.reminded)
      await service.lock(c.contact, async () => {
        tick(c, Date.now(), 0, 0);
        await service.launch(c, Date.now(), "phone");
        service.save(c);
      });
  } catch (e) {
    // A previous opt-out blocks the test even under a new run ID.
    if (e.status !== 410) throw e;
    console.warn("Skipped voice test for an opted-out contact");
  }
}
if (key) {
  service.poll(key);
  setInterval(() => service.poll(key), 180000).unref();
}
process.on("SIGTERM", () =>
  server.close(() => {
    store.close();
    process.exit(0);
  }),
);
