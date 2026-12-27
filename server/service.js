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
import { normalizeNumber } from "./numbers.js";
import { randomUUID } from "node:crypto";

export function contactId(scope, event) {
  const number = normalizeNumber(event.customer.phone);
  return digest(
    scope.replace(/^live:/, "eval:") +
      ":" +
      (number?.replace(/^\+91(?=[6-9]\d{9}$)/, "") ||
        event.customer.phone ||
        event.ndr_id),
  );
}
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
    this.versions = new Map();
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
    if (c.callAt && !eligible(c)) {
      delete c.callAt;
      delete c.destination;
      record(c, "Scheduled phone call cancelled", this.clock());
    }
    if (
      !inCall(c) &&
      (c.responded || c.suppressed || c.status !== "active" || c.voice)
    )
      delete c.destination;
    const due =
      c.callAt ??
      c.voice?.hangAt ??
      (c.pending
        ? c.pending.retryAt
        : inCall(c)
          ? c.voice.deadline
          : c.status === "active" && !c.responded && !c.voice
            ? c.reminded
              ? c.reminded + this.handoff
              : c.created + this.reminder
            : null);
    this.store.save(c, due);
    this.versions.set(c.scope, randomUUID());
  };
  open(scope, event, key, identity) {
    const old = this.store.byIncident(scope, event.ndr_id);
    if (old) {
      if (!old.suppressed && this.store.silenced(old.contact))
        throw new TmsError(410);
      return old;
    }
    const contact = identity || contactId(scope, event);
    if (this.store.silenced(contact)) throw new TmsError(410);
    const c = begin(event, this.clock());
    if (
      scope.startsWith("live:") &&
      this.phone?.allowed(event.customer.phone)
    ) {
      c.destination = normalizeNumber(event.customer.phone);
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
  transport(c) {
    if (c.key) return this.client(c.key);
    throw new TmsError(409);
  }
  async pilot(id, number, tenant, arm = false) {
    const initial = this.store.get(id);
    if (!initial?.scope.startsWith("desk:" + tenant + ":") || !initial.key)
      throw new TmsError(404);
    if (
      !["azure", "exotel"].includes(this.phone?.name) ||
      !this.phone.allowed(number)
    )
      throw new TmsError(403);
    return this.lock(initial.contact, async () => {
      const c = this.store.get(id);
      if (c.callAt || !eligible(c, true) || this.store.silenced(c.contact))
        throw new TmsError(409);
      c.destination = normalizeNumber(number);
      if (arm) {
        if (!this.phone.testAllowed?.(c.destination)) throw new TmsError(403);
        const now = this.clock();
        if (!c.reminded) tick(c, now, 0, this.handoff);
        c.callAt = now + 60000;
        record(c, "Exotel call scheduled after 60 seconds of silence", now);
        this.save(c);
        return "armed";
      }
      await this.launch(c, this.clock(), "phone", true);
      this.save(c);
      if (!c.voice?.sid) throw new TmsError(c.voice ? 503 : 409);
      return c.voice.state;
    });
  }
  async launch(c, now, channel, manual = false) {
    let route;
    if (!eligible(c, manual)) throw new TmsError(409);
    if (channel === "phone") {
      if (!this.phone?.allowed(c.destination)) throw new TmsError(403);
      if (this.phone.ready && !(await this.phone.ready(c, manual))) {
        c.status = "human";
        delete c.destination;
        record(
          c,
          "Carrier endpoint unavailable before dial · assigned to desk",
          now,
        );
        this.save(c);
        return;
      }
      route = this.store.reserveNumber(c.destination, now);
      if (!route) {
        c.status = "human";
        delete c.destination;
        record(
          c,
          "Phone contact blocked or called within 24 hours · assigned to desk",
          now,
        );
        this.save(c);
        return;
      }
    }
    if (!makeCall(c, now, channel, manual)) throw new TmsError(409);
    if (channel === "phone") {
      Object.assign(c.voice, {
        route,
        provider: this.phone.name,
        pilot: manual,
      });
      if (this.phone.name === "azure")
        record(c, "Azure Call Automation · Teams Phone", now);
      if (this.phone.name === "exotel")
        record(c, "Exotel · outbound phone call", now);
    }
    // Persist before the provider call. An ambiguous dial result must never redial.
    this.save(c);
    if (channel === "phone") {
      try {
        c.voice.sid = await this.phone.dial(c);
      } catch {
        finish(c, now, "provider unverified", "desk", true);
      } finally {
        if (this.phone.name !== "azure" || !inCall(c)) delete c.destination;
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
  async drainVoice() {
    if (this.phone?.name !== "exotel" || this.processingVoice) return;
    this.processingVoice = true;
    try {
      for (;;) {
        const batch = this.store.pendingVoice();
        if (!batch.length) break;
        await Promise.all(
          batch.map(async ({ id, step }) => {
            await this.phoneEvent(
              step.id,
              step.leg,
              step.sid,
              step.input,
              step.status,
            );
            this.store.completeVoice(id);
          }),
        );
      }
    } finally {
      this.processingVoice = false;
    }
  }
  async phoneEvent(id, leg, sid, input, status) {
    const first = this.store.get(id);
    if (!first || first.voice?.channel !== "phone") return null;
    return this.lock(first.contact, async () => {
      const c = this.store.get(id);
      const v = c.voice;
      if (
        !v ||
        v.id !== leg ||
        v.sid !== sid ||
        (v.provider && v.provider !== this.phone?.name)
      )
        return null;
      if (v.hangAt && (input === "hangup" || input === "end")) {
        if (input === "hangup") {
          // Keep the scheduled termination if the first request failed.
          try {
            await this.phone.cancel(sid);
          } catch {
            return c;
          }
        }
        delete v.hangAt;
        this.save(c);
        return c;
      }
      if (!inCall(c) || input === "hangup" || this.store.silenced(c.contact))
        return null;
      if (
        this.phone?.prompt &&
        ((input === "answer" && v.state !== "ringing") ||
          (typeof input === "object" &&
            (v.state !== "connected" || input.seq !== v.seq)))
      )
        return null;
      const now = this.clock();
      if (this.phone?.listen && typeof input === "object") {
        if (input.phase) {
          if (v.listening === v.seq) return null;
          if (input.phase === "listen" && now < v.deadline) {
            v.listening = v.seq;
            this.save(c);
            try {
              await this.phone.listen(c);
              return c;
            } catch {
              // An unknown response must never restart the prompt.
            }
          }
          finish(c, now, "Exotel prompt unavailable", "desk", true);
          this.save(c);
          await this.phone.cancel(sid).catch(() => {});
          return c;
        }
        if (v.listening !== input.seq) return null;
        delete v.listening;
      }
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
          api: this.transport(c),
        });
      if (this.phone?.prompt && input !== "end") {
        if (!inCall(c)) v.hangAt = this.clock() + 15000;
        this.save(c);
        try {
          await this.phone.prompt(c);
        } catch {
          if (inCall(c))
            finish(c, this.clock(), "voice prompt failed", "desk", true);
          record(
            c,
            this.phone.name === "exotel"
              ? "Exotel media unavailable"
              : "Azure media unavailable",
            this.clock(),
          );
          await this.phone.cancel(sid).catch(() => {});
          delete v.hangAt;
        }
      }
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
        api: this.transport(c),
      };
      if (this.store.silenced(c.contact) && !c.suppressed) {
        await this.suppress(c, now);
      }
      if (
        op === "call" &&
        (c.scope.startsWith("desk:") || c.scope.startsWith("eval:"))
      ) {
        await this.launch(c, now, "browser", true);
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
        op === "remind" &&
        !c.reminded &&
        !c.voice &&
        c.scope.startsWith("desk:") &&
        c.status === "active" &&
        !c.responded
      ) {
        tick(c, now, 0, this.handoff);
      } else if (op === "worker") {
        if (c.voice?.hangAt && c.voice.hangAt <= now) {
          if (c.voice.provider === this.phone?.name)
            await this.phone.cancel(c.voice.sid).catch(() => {});
          delete c.voice.hangAt;
        }
        if (c.callAt && now >= c.callAt && eligible(c)) {
          const current =
            now <= c.callAt + 60000 && this.phone?.testAllowed?.(c.destination);
          delete c.callAt;
          if (current) await this.launch(c, now, "phone", true);
          else {
            c.status = "human";
            record(c, "Phone call expired or disabled · assigned to desk", now);
          }
        } else if (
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
          !c.callAt &&
          eligible(c) &&
          now >= c.reminded + this.handoff &&
          (c.scope.startsWith("desk:") || this.phone?.allowed(c.destination))
        ) {
          await this.launch(
            c,
            now,
            c.scope.startsWith("desk:") ? "browser" : "phone",
          );
        } else if (!c.callAt) tick(c, now, this.reminder, this.handoff);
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
      await this.drainVoice();
      for (const { id } of this.store.due(this.clock())) {
        const c = this.store.get(id);
        if (c?.key) await this.change(c.scope, id, "worker");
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
