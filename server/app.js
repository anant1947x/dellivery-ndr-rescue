import { voiceView } from "../agent/voice.js";
import { registerPhone } from "./phone.js";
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
    amount: cod_amount ?? 0,
    attempt: attempt_no,
    attempted: attempted_at ? Date.parse(attempted_at) : created,
    city: address?.city ?? "Unknown",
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
    voice: voiceView(c),
    timeline: c.timeline,
    proposal: c.draft,
    pending: c.pending?.action,
    suppressed: c.suppressed,
    demo: c.scope.startsWith("demo:"),
    reminded: !!c.reminded,
    dropAck: !!c.dropAck,
    attempts: c.attempts,
    writes: c.bookings?.length,
  };
}
export function createApp(
  service,
  { enableEval = false, key, opsToken, cost = 0.6 } = {},
) {
  if (key && !opsToken) throw Error("OPS_TOKEN required for live desk");
  const app = express();
  // A verified sandbox key grants a temporary browser session for that tenant alone.
  const sessions = new Map();
  function session(req) {
    const id = req.headers.cookie?.match(
      /(?:^|;\s*)relay_session=([a-f0-9-]{36})(?:;|$)/,
    )?.[1];
    const item = sessions.get(id);
    return item?.expires > Date.now() ? { ...item, id } : null;
  }
  const cookieOptions = (req) => ({
    httpOnly: true,
    sameSite: "strict",
    secure: req.secure || req.get("X-Forwarded-Proto") === "https",
  });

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
  registerPhone(app, service);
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
  if (enableEval && !key && !opsToken) {
    app.post("/api/sandbox", async (req, res) => {
      const { awb, tms_api_key: k } = req.body ?? {};
      if (
        typeof k !== "string" ||
        !/^\S{1,512}$/.test(k) ||
        typeof awb !== "string" ||
        !/^[-A-Za-z0-9_]{1,80}$/.test(awb)
      )
        throw new TmsError(400);
      const c = await service.startEval(awb, k);
      for (const [id, s] of sessions)
        if (s.expires < Date.now()) sessions.delete(id);
      const id = randomUUID();
      const maxAge = 7200000;
      sessions.set(id, { scope: c.scope, expires: Date.now() + maxAge });
      res.cookie("relay_session", id, { ...cookieOptions(req), maxAge });
      res.json({ id: c.id });
    });
    app.post("/api/sandbox/disconnect", (req, res) => {
      sessions.delete(session(req)?.id);
      res.clearCookie("relay_session", cookieOptions(req));
      res.json({ ok: true });
    });
  }
  // A random 122-bit capability is shared in the URL fragment, never an AWB or phone.
  app.all("/api/chat/:id", async (req, res) => {
    let c = service.store.get(req.params.id);
    if (!c || (c.scope.startsWith("eval:") && session(req)?.scope !== c.scope))
      throw new TmsError(404);
    if (req.method === "POST") {
      if (req.body?.voice !== undefined)
        c = (await service.change(c.scope, c.id, "voice", req.body.voice)).c;
      else {
        if (!cleanText(req.body?.text)) throw new TmsError(400);
        c = (await service.change(c.scope, c.id, "customer", req.body.text)).c;
      }
    } else if (req.method !== "GET") throw new TmsError(400);
    res.json({
      brand: c.event.brand,
      suppressed: !!c.suppressed,
      voice: voiceView(c),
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
    else if (session(req)) req.scope = session(req).scope;
    else {
      let visitor = req.headers.cookie?.match(
        /(?:^|;\s*)relay=([a-f0-9-]{36})(?:;|$)/,
      )?.[1];
      if (!visitor) {
        visitor = randomUUID();
        res.cookie("relay", visitor, {
          ...cookieOptions(req),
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
      mode: key ? "live" : session(req) ? "sandbox" : "demo",
      canConnect: enableEval && !key && !opsToken,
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
      !req.scope.startsWith("demo:") ||
      !reasons.includes(reason) ||
      !["en", "hi", "hinglish", "ta"].includes(lang)
    )
      throw new TmsError(400);
    const c = service.example(req.scope, reason, lang);
    if (req.body.dropAck === true) {
      c.dropAck = true;
      c.bookings = [];
      service.save(c);
    }
    if (req.body.voiceDemo === true) {
      await service.change(c.scope, c.id, "advance");
      return res.json(detail((await service.change(c.scope, c.id, "call")).c));
    }
    res.json(detail(c));
  });
  app.post("/api/desk/:id", async (req, res) => {
    const { op, text } = req.body ?? {};
    if (
      ![
        "take",
        "release",
        "send",
        "customer",
        "close",
        "advance",
        "call",
        "voice",
      ].includes(op) ||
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
