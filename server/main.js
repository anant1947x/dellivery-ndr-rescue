import { phoneProvider } from "./phone.js";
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
  pilotToken: env.VOICE_PILOT_TOKEN,
  pilotTo: env.VOICE_TEST_TO,
  enableEval: env.ENABLE_EVAL === "true",
  key,
  opsToken: env.OPS_TOKEN,
  cost: Number(env.COST_PER_MESSAGE || 0.6),
});
const port = Number(env.PORT || 3000);
const server = app.listen(port, env.HOST || "127.0.0.1", () =>
  console.log("Relay listening on port " + server.address().port),
);
setInterval(
  () =>
    service.work().catch(() => console.error("Background worker unavailable")),
  5000,
).unref();
setInterval(() => store.prune(Date.now()), 3600000).unref();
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
