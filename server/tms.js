import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const origin = "https://d2fx6o52qv8n2b.cloudfront.net/v1";
export const digest = (s) => createHash("sha256").update(s).digest("hex");
export class TmsError extends Error {
  constructor(status, hint) {
    super("Transport system request failed");
    this.status = status;
    this.hint = hint;
  }
}

// Synchronous reservation before yielding prevents concurrent sends from exceeding the window.
export class Window {
  constructor(now = Date.now, wait = sleep) {
    Object.assign(this, { now, wait, hits: [], until: 0 });
  }
  async take() {
    for (;;) {
      const t = this.now();
      this.hits = this.hits.filter((x) => x > t - 60050);
      const delay = Math.max(
        this.until - t,
        this.hits.length >= 30 ? this.hits[0] + 60050 - t : 0,
      );
      if (delay <= 0) {
        this.hits.push(t);
        return;
      }
      await this.wait(delay);
    }
  }
}
const windows = new Map();
function sharedWindow(id) {
  for (const [k, w] of windows)
    if (w.until < Date.now() && w.hits.at(-1) < Date.now() - 61000)
      windows.delete(k);
  if (!windows.has(id)) windows.set(id, new Window());
  return windows.get(id);
}
const endpoints = {
  reattempt: "reattempt",
  address_update: "address",
  prepaid: "payment-mode",
  rto: "rto",
  opt_out: "opt-out",
};
export class Tms {
  #key;
  constructor(key, { send = fetch, wait = sleep, limit } = {}) {
    this.#key = key;
    this.id = digest(key);
    this.limit = limit ?? sharedWindow(this.id);
    Object.assign(this, { send, wait });
  }
  async request(path, body, idem, trace = () => {}) {
    if (body && !idem) throw new Error("Missing idempotency key");
    const headers = { Authorization: "Bearer " + this.#key };
    if (body)
      Object.assign(headers, {
        "Content-Type": "application/json",
        "Idempotency-Key": idem,
      });
    for (let n = 0; n < 5; n++) {
      await this.limit.take();
      let status = 0;
      try {
        const res = await this.send(origin + path, {
          headers,
          method: body ? "POST" : "GET",
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(8000),
          redirect: "error",
        });
        status = res.status;
        if (res.ok) return status === 204 ? {} : await res.json();
        if (status === 429) {
          const retry = res.headers.get("retry-after") ?? "2";
          const delay = Number.isFinite(+retry)
            ? Number(retry) * 1000
            : Date.parse(retry) - Date.now();
          this.limit.until = Math.max(
            this.limit.until,
            Date.now() + (delay > 0 ? delay : 2000),
          );
        } else if (status < 500 && status !== 408) throw new TmsError(status);
      } catch (e) {
        if (e instanceof TmsError) throw e;
        status = 0;
      }
      trace("TMS " + (status || "response lost") + " · attempt " + (n + 1));
      if (n === 4) throw new TmsError(status || 503);
      await this.wait(250 * 2 ** n + Math.floor(Math.random() * 180));
    }
  }
  async *pages() {
    let page = 1;
    const seen = new Set();
    while (page !== null) {
      if (!Number.isInteger(page) || seen.has(page)) throw new TmsError(502);
      seen.add(page);
      const result = await this.request(
        "/ndr?status=open&per_page=50&page=" + page,
      );
      yield result.data;
      page = result.next_page;
    }
  }
  async lookup(awb) {
    const { data } = await this.request("/ndr?awb=" + encodeURIComponent(awb));
    const event = data.find((e) => e.awb === awb && e.status !== "closed");
    if (!event) throw new TmsError(404);
    return event;
  }
  shipment(awb) {
    return this.request("/shipments/" + encodeURIComponent(awb));
  }
  async check(pin) {
    if (!/^[1-9]\d{5}$/.test(pin)) return false;
    try {
      const r = await this.request("/pincodes/" + pin);
      return r.valid !== false && r.serviceable === true;
    } catch (e) {
      if ([400, 404, 422].includes(e.status)) return false;
      throw e;
    }
  }
  write(awb, action, body, key, trace) {
    if (!Object.hasOwn(endpoints, action))
      throw new Error("Unknown TMS action");
    return this.request(
      "/shipments/" + encodeURIComponent(awb) + "/" + endpoints[action],
      body,
      key,
      trace,
    );
  }
}
