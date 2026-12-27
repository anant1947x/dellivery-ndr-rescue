import { voiceView } from "../agent/voice.js";
import { registerPhone } from "./phone.js";
import express from "express";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { digest, TmsError } from "./tms.js";
import { replies } from "./service.js";
import { reasons } from "./queue.js";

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
    operatorOnly: c.scope.startsWith("live:"),
    voice: voiceView(c),
    timeline: c.timeline,
    proposal: c.draft,
    pending: c.pending?.action,
    suppressed: c.suppressed,
    reminded: !!c.reminded,
    canRemind:
      c.scope.startsWith("desk:") &&
      !c.reminded &&
      !c.responded &&
      !c.voice &&
      c.status === "active",
    canCall:
      (c.scope.startsWith("desk:") || c.scope.startsWith("eval:")) &&
      !c.responded &&
      !c.voice &&
      c.status === "active",
  };
}
export function createApp(
  service,
  {
    enableEval = false,
    key,
    queue,
    opsToken,
    pilotToken,
    pilotTo,
    cost = 0.6,
  } = {},
) {
  if (key && !opsToken) throw Error("OPS_TOKEN required for live desk");
  const app = express();
  // A verified sandbox key grants a temporary browser session for that tenant alone.
  const sessions = new Map();
  // A customer on another device needs exactly one chat, never the operator
  // session or an evaluator conversation ID. Revoke the link with the session.
  const invitations = new Map();
  function revoke(id) {
    const item = sessions.get(id);
    if (!item) return;
    for (const token of item.chats.values()) invitations.delete(token);
    sessions.delete(id);
  }
  function session(req) {
    const id = req.headers.cookie?.match(
      /(?:^|;\s*)relay_session=([a-f0-9-]{36})(?:;|$)/,
    )?.[1];
    const item = sessions.get(id);
    if (item && item.expires <= Date.now()) revoke(id);
    return item?.expires > Date.now() ? { ...item, id } : null;
  }
  function deskDetail(req, c) {
    const info = detail(c);
    if (!c.scope.startsWith("eval:")) return info;
    const owner = session(req);
    if (owner?.scope !== c.scope) throw new TmsError(404);
    if (!owner.chats.has(c.id)) {
      const token = randomUUID();
      owner.chats.set(c.id, token);
      invitations.set(token, { owner: owner.id, conversation: c.id });
    }
    return { ...info, customerId: owner.chats.get(c.id) };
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
  app.use(
    express.json({
      limit: "8kb",
      type: [
        "application/json",
        "application/cloudevents+json",
        "application/cloudevents-batch+json",
      ],
    }),
  );
  registerPhone(app, service);
  if (
    queue &&
    ["azure", "exotel"].includes(service.phone?.name) &&
    pilotToken?.length >= 32 &&
    service.phone.allowed(pilotTo)
  ) {
    const paths = ["/api/voice/pilot"];
    if (service.phone.name === "exotel") paths.push("/api/voice/arm");
    app.post(paths, async (req, res) => {
      if (!safeEqual(req.get("Authorization") || "", "Bearer " + pilotToken))
        throw new TmsError(403);
      const id = req.body?.conversation_id;
      if (
        typeof id !== "string" ||
        !/^[a-f0-9-]{36}$/.test(id) ||
        Object.keys(req.body).length !== 1
      )
        throw new TmsError(400);
      const state = await service.pilot(
        id,
        pilotTo,
        queue.tenant,
        req.path === "/api/voice/arm",
      );
      res.status(202).json({ state });
    });
  }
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
  if (!key && !opsToken) {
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
      revoke(session(req)?.id);
      for (const [id, s] of sessions) if (s.expires <= Date.now()) revoke(id);
      const id = randomUUID();
      const maxAge = 7200000;
      sessions.set(id, {
        scope: c.scope,
        expires: Date.now() + maxAge,
        chats: new Map(),
      });
      res.cookie("relay_session", id, { ...cookieOptions(req), maxAge });
      res.json({ id: c.id });
    });
    app.post("/api/sandbox/disconnect", (req, res) => {
      revoke(session(req)?.id);
      res.clearCookie("relay_session", cookieOptions(req));
      res.json({ ok: true });
    });
  }
  // A random 122-bit capability is shared in the URL fragment, never an AWB or phone.
  app.all("/api/chat/:id", async (req, res) => {
    const invite = invitations.get(req.params.id);
    const owner = invite && sessions.get(invite.owner);
    if (invite && (!owner || owner.expires <= Date.now())) {
      revoke(invite.owner);
      throw new TmsError(404);
    }
    let c = service.store.get(invite?.conversation ?? req.params.id);
    if (
      !c ||
      !c.key ||
      (c.scope.startsWith("eval:") && owner?.scope !== c.scope)
    )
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
    else if (queue) {
      let visitor = req.headers.cookie?.match(
        /(?:^|;\s*)relay_desk=([a-f0-9-]{36})(?:;|$)/,
      )?.[1];
      if (!visitor) {
        visitor = randomUUID();
        res.cookie("relay_desk", visitor, {
          ...cookieOptions(req),
          maxAge: 14 * 86400000,
        });
      }
      req.scope = "desk:" + queue.tenant + ":" + digest(visitor);
      if (req.method === "GET" && req.path === "/") queue.onboard(req.scope);
    } else if (req.method === "GET" && req.path === "/") {
      return res.json({
        mode: "unlinked",
        cases: [],
        canConnect: true,
        cost,
        feed: { state: "disconnected" },
      });
    } else throw new TmsError(404);
    next();
  });
  app.get("/api/desk", async (req, res) => {
    const linked = !!session(req);
    const feed = key
      ? service.feed
      : linked
        ? { state: "connected" }
        : queue.feed;
    const revision = digest(
      req.scope + (service.versions.get(req.scope) || "initial"),
    );
    if (req.query.since === revision)
      return res.json({ unchanged: true, feed, revision });
    const cases = service.store.all(req.scope).map(summary);
    res.json({
      revision,
      cases,
      cost,
      mode: key ? "live" : linked ? "sandbox" : "assigned",
      canConnect: !key && !opsToken,
      feed,
    });
  });
  app.get("/api/desk/:id/verify", async (req, res) => {
    const c = service.store.get(req.params.id);
    if (!c?.key || c.scope !== req.scope) throw new TmsError(404);
    const r = await service.client(c.key).shipment(c.event.awb);
    if (r.awb !== c.event.awb) throw new TmsError(503);
    const payment = r.payment_mode;
    const next = r.next_attempt;
    const events = (r.timeline || []).map(({ event, at }) => ({ event, at }));
    res.json({
      status: r.status,
      payment,
      next: next && { date: next.date, slot: next.slot },
      events,
      checked: Date.now(),
    });
  });
  app.get("/api/desk/:id", (req, res) => {
    const c = service.store.get(req.params.id);
    if (c?.scope !== req.scope) throw new TmsError(404);
    res.json(deskDetail(req, c));
  });
  app.post("/api/desk", async (req, res) => {
    const { reason, lang } = req.body ?? {};
    if (
      !queue ||
      !req.scope.startsWith("desk:") ||
      !reasons.includes(reason) ||
      !["en", "hi", "ta", "hinglish", null].includes(lang)
    )
      throw new TmsError(400);
    res.json(detail(queue.take(req.scope, reason, lang)));
  });
  app.post("/api/desk/:id", async (req, res) => {
    const { op, text } = req.body ?? {};
    if (key && ["customer", "call", "voice"].includes(op))
      throw new TmsError(403);
    if (
      ![
        "take",
        "release",
        "send",
        "customer",
        "close",
        "remind",
        "call",
        "voice",
      ].includes(op) ||
      (["customer", "send"].includes(op) && !cleanText(text))
    )
      throw new TmsError(400);
    const { c } = await service.change(req.scope, req.params.id, op, text);
    res.json(deskDetail(req, c));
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
        (err instanceof TmsError && err.hint) ||
        {
          400: "Invalid request",
          401: "Authentication required",
          404: "No matching open shipment or conversation",
          409: "Action unavailable or blocked by safety policy",
          410: "Contact opted out",
        }[status] ||
        "Unable to complete this request",
    });
  });
  return app;
}
