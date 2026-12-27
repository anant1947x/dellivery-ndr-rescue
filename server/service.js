import { digest, Tms, TmsError } from "./tms.js";
import { begin, receive, operator, tick, flush } from "../agent/flow.js";
import { transportFor, seed, example } from "./demo.js";

export class Service {
  constructor(
    store,
    {
      client = (key) => new Tms(key),
      clock = Date.now,
      reminder = 1800000,
      handoff = 1800000,
    } = {},
  ) {
    Object.assign(this, { store, client, clock, reminder, handoff });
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
      : c.status === "active" && !c.responded
        ? c.reminded
          ? c.reminded + this.handoff
          : c.created + this.reminder
        : null;
    this.store.save(c, due);
  };
  open(scope, event, key) {
    const old = this.store.byIncident(scope, event.ndr_id);
    if (old) return old;
    const contact = digest(
      scope.replace(/^live:/, "eval:") +
        ":" +
        (event.customer.phone || event.ndr_id),
    );
    if (this.store.silenced(contact)) throw new TmsError(410);
    const c = begin(event, this.clock());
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
        api: c.key ? this.client(c.key) : transportFor(c, now),
      };
      if (this.store.silenced(c.contact) && !c.suppressed) {
        c.suppressed = true;
        c.status = "resolved";
        c.outcome = "opt_out";
        c.resolved = now;
        if (c.pending) {
          c.priorOperation = c.pending;
          delete c.pending;
        }
        this.save(c);
      }
      if (
        op === "advance" &&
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
        else tick(c, now, this.reminder, this.handoff);
      } else if (op === "customer") await receive(c, text, ctx);
      else if (!operator(c, op, text, now)) throw new TmsError(409);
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
