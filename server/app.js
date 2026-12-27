import express from "express";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { digest, TmsError } from "./tms.js";
import { replies } from "./service.js";
import { reasons } from "./demo.js";

const cleanText = (t) =>
  typeof t === "string" && t.trim().length > 0 && t.length <= 1200;
const safeEqual = (a, b) =>
  timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));
function summary(c) {
  const {
    id,
    status,
    created,
    updated,
    lang,
    outcome,
    resolved,
    responded,
    event,
  } = c;
  const {
    awb,
    brand,
    reason_code,
    cod_amount,
    attempt_no,
    attempted_at,
    address,
    items,
    customer,
  } = event;
  const last = c.timeline.findLast((e) => e.role);
  return {
    id,
    status,
    created,
    updated,
    lang,
    outcome,
    resolved,
    responded,
    awb,
    brand,
    reason: reason_code,
    amount: cod_amount,
    attempt: attempt_no,
    attempted: Date.parse(attempted_at),
    city: address.city,
    item: items?.[0]?.name,
    name: customer.name,
    preview: last?.text,
    outbound: c.timeline.filter((e) => e.role && e.role !== "customer").length,
    draft: c.draft?.action,
  };
}
function detail(c) {
  return {
    ...summary(c),
    timeline: c.timeline,
    proposal: c.draft,
    pending: c.pending?.action,
    suppressed: c.suppressed,
  };
}
export function createApp(
  service,
  { enableEval = false, key, opsToken, cost = 0.6 } = {},
) {
  if (key && !opsToken) throw Error("OPS_TOKEN required for live desk");
  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy":
        "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    });
    if (req.path.startsWith("/api/")) res.set("Cache-Control", "no-store");
    next();
  });
  app.use(express.json({ limit: "8kb" }));
  app.get("/health", (_, res) => res.json({ ok: true }));
  if (enableEval) {
    app.post("/api/eval/conversations", async (req, res) => {
      const { awb, tms_api_key: k } = req.body ?? {};
      if (
        typeof awb !== "string" ||
        !/^[-A-Za-z0-9_]{1,80}$/.test(awb) ||
        typeof k !== "string" ||
        !/^\S{1,512}$/.test(k)
      )
        throw new TmsError(400);
      const c = await service.startEval(awb, k);
      res.json({
        conversation_id: c.id,
        messages: c.suppressed ? [] : replies(c).slice(0, 1),
      });
    });
    app.post("/api/eval/conversations/:id/messages", async (req, res) => {
      const text = req.body?.text;
      if (!cleanText(text)) throw new TmsError(400);
      const { messages } = await service.change(
        "eval",
        req.params.id,
        "customer",
        text,
      );
      res.json({ messages });
    });
  }
  // A random 122-bit capability is shared in the URL fragment, never an AWB or phone.
  app.all("/api/chat/:id", async (req, res) => {
    let c = service.store.get(req.params.id);
    if (!c || c.scope.startsWith("eval:")) throw new TmsError(404);
    if (req.method === "POST") {
      if (!cleanText(req.body?.text)) throw new TmsError(400);
      c = (await service.change(c.scope, c.id, "customer", req.body.text)).c;
    } else if (req.method !== "GET") throw new TmsError(400);
    res.json({
      brand: c.event.brand,
      status: c.status,
      lang: c.lang,
      reason: c.event.reason_code,
      draft: c.draft?.action,
      timeline: c.timeline.filter((e) => e.role),
    });
  });
  app.use("/api/desk", async (req, res, next) => {
    if (
      opsToken &&
      !safeEqual(req.get("Authorization") || "", "Bearer " + opsToken)
    )
      throw new TmsError(401);
    if (req.method === "POST" && !req.is("application/json"))
      throw new TmsError(400);
    if (key) req.scope = "live:" + digest(key);
    else {
      let visitor = req.headers.cookie?.match(
        /(?:^|;\s*)relay=([a-f0-9-]{36})(?:;|$)/,
      )?.[1];
      if (!visitor) {
        visitor = randomUUID();
        res.cookie("relay", visitor, {
          httpOnly: true,
          sameSite: "strict",
          maxAge: 86400000,
        });
      }
      req.scope = "demo:" + visitor;
      await service.demo(req.scope);
    }
    next();
  });
  app.get("/api/desk", async (req, res) => {
    const cases = service.store.all(req.scope).map(summary);
    res.json({
      cases,
      cost,
      mode: key ? "live" : "demo",
      feed: key ? service.feed : { state: "simulated" },
    });
  });
  app.get("/api/desk/:id", (req, res) => {
    const c = service.store.get(req.params.id);
    if (c?.scope !== req.scope) throw new TmsError(404);
    res.json(detail(c));
  });
  app.post("/api/desk", async (req, res) => {
    const { reason, lang } = req.body ?? {};
    if (
      key ||
      !reasons.includes(reason) ||
      !["en", "hi", "hinglish", "ta"].includes(lang)
    )
      throw new TmsError(400);
    res.json(detail(service.example(req.scope, reason, lang)));
  });
  app.post("/api/desk/:id", async (req, res) => {
    const { op, text } = req.body ?? {};
    if (
      !["take", "release", "send", "customer", "close"].includes(op) ||
      (["customer", "send"].includes(op) && !cleanText(text))
    )
      throw new TmsError(400);
    const { c } = await service.change(req.scope, req.params.id, op, text);
    res.json(detail(c));
  });
  app.use("/api", (_, res) => res.status(404).json({ error: "Unknown route" }));
  app.use(express.static("dist"));
  app.use((err, req, res, next) => {
    const status = [400, 401, 403, 404, 409, 410, 413, 422, 429].includes(
      err.status,
    )
      ? err.status
      : 503;
    res.status(status).json({
      error:
        {
          400: "Invalid request",
          401: "Authentication required",
          404: "No matching open shipment or conversation",
          409: "Action unavailable or blocked by safety policy",
          410: "Contact opted out",
        }[status] || "Unable to complete this request",
    });
  });
  return app;
}
