import { setTimeout as delay } from "node:timers/promises";
import { digest, TmsError } from "./tms.js";
import { record } from "../agent/flow.js";
import { contactId } from "./service.js";

export const reasons = [
  "CUSTOMER_NOT_REACHABLE",
  "ADDRESS_ISSUE",
  "COD_NOT_READY",
  "FUTURE_DELIVERY_REQUESTED",
  "CUSTOMER_REFUSED",
];

// One dedicated sandbox tenant. Store only encrypted, unclaimed NDRs and
// tombstones for claimed ones. A desk can never see a different desk's replies.
export class DispatchQueue {
  constructor(service, key, pace = 3600) {
    this.service = service;
    this.store = service.store;
    this.api = service.client(key);
    this.key = key;
    this.tenant = this.api.id;
    this.pace = pace;
    this.state = "syncing";
    const db = this.store.db;
    db.exec(`
      CREATE TABLE IF NOT EXISTS dispatch (
        id TEXT PRIMARY KEY, tenant TEXT NOT NULL, reason TEXT, lang TEXT,
        seen INTEGER, claimed INTEGER DEFAULT 0, payload BLOB
      );
      CREATE INDEX IF NOT EXISTS dispatch_available ON dispatch(tenant,claimed,reason,lang);
    `);
    this.put =
      db.prepare(`INSERT INTO dispatch(id,tenant,reason,lang,seen,payload)
        VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET seen=excluded.seen,
        reason=excluded.reason,lang=excluded.lang,payload=excluded.payload WHERE claimed=0`);
    this.next =
      db.prepare(`SELECT id,payload FROM dispatch WHERE tenant=? AND claimed=0
        AND (? IS NULL OR reason=?) AND (? IS NULL OR lang=? OR lang='unknown') ORDER BY rowid LIMIT 1`);
    this.claim = db.prepare(
      "UPDATE dispatch SET claimed=1,payload=NULL WHERE id=? AND claimed=0",
    );
    this.total = db.prepare(
      "SELECT count(*) AS n FROM dispatch WHERE tenant=? AND claimed=0",
    );
  }
  get feed() {
    return {
      state: this.state,
      count: this.total.get(this.tenant).n,
      last: this.last,
    };
  }
  async refresh() {
    if (this.running) return;
    this.running = true;
    const scan = Date.now();
    try {
      for await (const page of this.api.pages()) {
        this.store.db.exec("BEGIN IMMEDIATE");
        try {
          for (const raw of page) {
            const event = structuredClone(raw);
            const id = digest(this.tenant + "/" + event.ndr_id);
            const contact = contactId("eval:" + this.tenant, event);
            delete event.customer.phone;
            const lang = event.customer.preferred_language;
            this.put.run(
              id,
              this.tenant,
              event.reason_code,
              lang || "unknown",
              scan,
              this.store.encode({ id, event, contact }),
            );
          }
          this.store.db.exec("COMMIT");
        } catch (e) {
          this.store.db.exec("ROLLBACK");
          throw e;
        }
        this.state = "connected";
        this.last = Date.now();
        // Reserve quota for customer replies, pincode checks and TMS reads.
        if (this.pace) await delay(this.pace);
      }
      this.store.db
        .prepare("DELETE FROM dispatch WHERE tenant=? AND claimed=0 AND seen<?")
        .run(this.tenant, scan);
    } catch {
      this.state = "degraded";
    } finally {
      this.running = false;
    }
  }
  assign(scope, reason = null, language = null) {
    const db = this.store.db;
    // Assignment and creation of the first message must survive or roll back together.
    db.exec("BEGIN IMMEDIATE");
    try {
      let c;
      for (;;) {
        // Hinglish is an operator-selected language when no preference was supplied.
        const row = this.next.get(
          this.tenant,
          reason,
          reason,
          language,
          language,
        );
        if (!row) break;
        const { event, contact } = this.store.decode(row);
        this.claim.run(row.id);
        if (this.store.silenced(contact)) continue;
        if (language) event.customer.preferred_language = language;
        c = this.service.open(scope, event, this.key, contact);
        record(c, "Assigned from Dellivery TMS", this.service.clock());
        this.service.save(c);
        break;
      }
      db.exec("COMMIT");
      return c;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  onboard(scope) {
    if (
      this.store.db
        .prepare("SELECT 1 FROM cases WHERE scope=? LIMIT 1")
        .get(scope)
    )
      return;
    for (const reason of [...reasons].reverse()) {
      this.assign(
        scope,
        reason,
        reason === "CUSTOMER_NOT_REACHABLE" ? "en" : null,
      ) || this.assign(scope, reason);
    }
  }
  take(scope, reason, language) {
    const c = this.assign(scope, reason, language);
    if (!c)
      throw new TmsError(
        409,
        "No matching open shipment. Try another language or reason.",
      );
    return c;
  }
}
