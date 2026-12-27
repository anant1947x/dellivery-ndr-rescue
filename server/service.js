import { digest, Tms, TmsError } from "./tms.js";
import {
  begin,
  receive,
  operator,
  tick,
  flush,
  record,
} from "../agent/flow.js";
import { inCall, eligible, makeCall, finish, respond } from "../agent/voice.js";
import { normalizeNumber } from "./phone.js";
import { transportFor, seed, example } from "./demo.js";

export class Service {
  constructor(
    store,
    {
      phone = null,
      client = (key) => new Tms(key),
      clock = Date.now,
      reminder = 1800000,
      handoff = 1800000,
    } = {},
  ) {
    Object.assign(this, { store, client, clock, reminder, handoff, phone });
    this.locks = new Map();
    this.feed = { state: "idle", count: 0 };
  }
  async lock(key, fn) {
    const previous = this.locks.get(key) ?? Promise.resolve();
    const task = previous.catch(() => {}).then(fn);
    this.locks.set(key, task);
    try {
      return await task;
    } finally {
      if (this.locks.get(key) === task) this.locks.delete(key);
    }
  }
  save = (c) => {
    const due = c.pending
      ? c.pending.retryAt
      : inCall(c)
        ? c.voice.deadline
        : c.status === "active" && !c.responded && !c.voice
          ? c.reminded
            ? c.reminded + this.handoff
            : c.created + this.reminder
          : null;
    this.store.save(c, due);
  };
  open(scope, event, key) {
    const old = this.store.byIncident(scope, event.ndr_id);
    if (old) {
      if (!old.suppressed && this.store.silenced(old.contact))
        throw new TmsError(410);
      return old;
    }
    // Preserve the pilot's ten-digit IDs across domestic and international formats.
    const number = normalizeNumber(event.customer.phone);
    const contact = digest(
      scope.replace(/^live:/, "eval:") +
        ":" +
        (number?.replace(/^\+91(?=[6-9]\d{9}$)/, "") ||
          event.customer.phone ||
          event.ndr_id),
    );
    if (this.store.silenced(contact)) throw new TmsError(410);
    const c = begin(event, this.clock());
    if (
      scope.startsWith("live:") &&
      this.phone?.allowed(event.customer.phone)
    ) {
      c.destination = number;
    }
    delete event.customer.phone;
    Object.assign(c, { scope, contact, key });
    this.save(c);
    return c;
  }
  async startEval(awb, key) {
    const api = this.client(key);
    const event = await api.lookup(awb);
    return this.open("eval:" + api.id, event, key);
  }
  async demo(scope) {
    await this.lock(scope, async () => {
      if (
        !this.store.db
          .prepare("SELECT 1 FROM cases WHERE scope=? LIMIT 1")
          .get(scope)
      )
        await seed(scope, this.save, this.clock());
    });
  }
  example(scope, reason, lang) {
    return this.open(
      scope,
      example(
        100 + Math.floor(Math.random() * 5000),
        this.clock(),
        reason,
        lang,
      ),
    );
  }
  async launch(c, now, channel) {
    if (channel === "phone") {
      const since = now - 86400000;
      if (
        this.store
          .related(c, since)
          .some((x) => x.voice?.channel === "phone" && x.voice.started >= since)
      ) {
        c.status = "human";
        delete c.destination;
        record(c, "Another call within 24 hours · assigned to desk", now);
        this.save(c);
        return;
      }
    }
    if (!makeCall(c, now, channel)) throw new TmsError(409);
    // Persist before the provider call. An ambiguous dial result must never redial.
    this.save(c);
    if (channel === "phone") {
      try {
        c.voice.sid = await this.phone.dial(c);
      } catch {
        finish(c, now, "provider unverified", "desk", true);
      } finally {
        delete c.destination;
      }
    }
  }
  async suppress(c, now) {
    if (c.suppressed) return;
    c.suppressed = true;
    delete c.destination;
    delete c.draft;
    delete c.partial;
    if (c.status !== "resolved") {
      c.status = "resolved";
      c.outcome = "opt_out";
      c.resolved = now;
    }
    if (c.pending) {
      c.priorOperation = c.pending;
      delete c.pending;
    }
    record(c, "Opt-out on another shipment · contact blocked", now);
    this.save(c);
    await this.interrupt(c, now);
  }
  stopRelated = async (c, now) => {
    for (const other of this.store.related(c)) {
      await this.suppress(other, now);
    }
  };
  async phoneEvent(id, leg, sid, input, status) {
    const first = this.store.get(id);
    if (!first || first.voice?.channel !== "phone") return null;
    return this.lock(first.contact, async () => {
      const c = this.store.get(id);
      if (
        !inCall(c) ||
        c.voice.id !== leg ||
        c.voice.sid !== sid ||
        this.store.silenced(c.contact)
      )
        return null;
      const now = this.clock();
      if (input === "end") {
        finish(
          c,
          now,
          ["busy", "no-answer", "failed", "canceled"].includes(status)
            ? status
            : "ended",
          "desk",
          true,
        );
      } else
        await respond(c, input, {
          now,
          save: this.save,
          onStop: this.stopRelated,
          api: c.key ? this.client(c.key) : transportFor(c, now),
        });
      this.save(c);
      return c;
    });
  }
  async interrupt(c, now) {
    if (!inCall(c)) return;
    finish(c, now, "cancelled by chat");
    this.save(c);
    if (c.voice.channel === "phone" && c.voice.sid)
      await this.phone?.cancel(c.voice.sid).catch(() => {});
  }
  async change(scope, id, op, text) {
    const first = this.store.get(id);
    if (
      !first ||
      (scope === "eval"
        ? !first.scope.startsWith("eval:")
        : first.scope !== scope)
    )
      throw new TmsError(404);
    return this.lock(first.contact, async () => {
      const c = this.store.get(id),
        now = this.clock(),
        start = c.timeline.length;
      const ctx = {
        now,
        save: this.save,
        onStop: this.stopRelated,
        api: c.key ? this.client(c.key) : transportFor(c, now),
      };
      if (this.store.silenced(c.contact) && !c.suppressed) {
        await this.suppress(c, now);
      }
      if (op === "call" && c.scope.startsWith("demo:")) {
        await this.launch(c, now, "browser");
      } else if (op === "voice") {
        if (c.voice?.channel !== "browser" || !inCall(c))
          throw new TmsError(409);
        if (
          !["answer", "end"].includes(text) &&
          !(
            Number.isInteger(text?.seq) &&
            typeof text?.digit === "string" &&
            /^[0-9]$/.test(text.digit)
          )
        )
          throw new TmsError(400);
        await respond(c, text, ctx);
      } else if (
        op === "advance" &&
        !inCall(c) &&
        c.scope.startsWith("demo:") &&
        c.status === "active" &&
        !c.responded
      ) {
        tick(c, now, 0, 0);
      } else if (op === "worker") {
        if (
          c.pending &&
          (!c.suppressed || c.pending.action === "opt_out") &&
          c.pending.retryAt !== null &&
          c.pending.retryAt <= now
        )
          await flush(c, ctx);
        else if (inCall(c)) {
          if (now >= c.voice.deadline) {
            await respond(c, "end", ctx);
            if (c.voice.channel === "phone" && c.voice.sid)
              await this.phone?.cancel(c.voice.sid).catch(() => {});
          }
        } else if (
          eligible(c) &&
          now >= c.reminded + this.handoff &&
          (c.scope.startsWith("demo:") || this.phone?.allowed(c.destination))
        ) {
          await this.launch(
            c,
            now,
            c.scope.startsWith("demo:") ? "browser" : "phone",
          );
        } else tick(c, now, this.reminder, this.handoff);
      } else {
        if (op === "customer" || op === "take") await this.interrupt(c, now);
        if (op === "customer") await receive(c, text, ctx);
        else if (!operator(c, op, text, now)) throw new TmsError(409);
      }
      this.save(c);
      return { c, messages: replies(c, start) };
    });
  }
  async work() {
    if (this.working) return;
    this.working = true;
    try {
      for (const { id } of this.store.due(this.clock())) {
        const c = this.store.get(id);
        if (c) await this.change(c.scope, id, "worker");
      }
    } finally {
      this.working = false;
    }
  }
  async poll(key) {
    if (this.feed.state === "syncing") return;
    this.feed = { state: "syncing", count: 0 };
    try {
      const api = this.client(key);
      for await (const page of api.pages()) {
        for (const event of page) {
          try {
            this.open("live:" + api.id, event, key);
          } catch (e) {
            if (e.status !== 410) throw e;
          }
          this.feed.count++;
        }
      }
      this.feed.state = "connected";
      this.feed.last = this.clock();
    } catch {
      this.feed.state = "degraded";
    }
  }
}
export function replies(c, start = 0) {
  return c.timeline
    .slice(start)
    .filter((m) => m.role === "agent")
    .map(({ text }) => ({ text }));
}
