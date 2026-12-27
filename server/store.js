import { DatabaseSync } from "node:sqlite";
import {
  randomBytes,
  createHmac,
  createCipheriv,
  createDecipheriv,
  createHash,
} from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { digest } from "./tms.js";

// One process and one durable volume. Sensitive content, including evaluation credentials,
// lives inside authenticated ciphertext. Only scheduling metadata is indexed in plaintext.
export class Store {
  constructor(dir, secret) {
    if (dir !== ":memory:") {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      if (!secret) {
        const file = dir + "/.state-key";
        if (!existsSync(file))
          writeFileSync(file, randomBytes(32), { mode: 0o600, flag: "wx" });
        secret = readFileSync(file);
      }
    }
    this.key = createHash("sha256")
      .update(secret || randomBytes(32))
      .digest();
    this.db = new DatabaseSync(
      dir === ":memory:" ? dir : dir + "/rescue.sqlite",
    );
    this.db.exec(`
   PRAGMA journal_mode=WAL;
   CREATE TABLE IF NOT EXISTS cases (
    id TEXT PRIMARY KEY, scope TEXT, incident TEXT UNIQUE, contact TEXT, suppressed INTEGER,
    due REAL, updated REAL, payload BLOB
   );
   CREATE INDEX IF NOT EXISTS by_scope ON cases(scope,updated);
   CREATE INDEX IF NOT EXISTS by_contact ON cases(contact,suppressed);
   CREATE INDEX IF NOT EXISTS by_due ON cases(due);
   CREATE TABLE IF NOT EXISTS phone_routes (
     route TEXT PRIMARY KEY, lastAttempt INTEGER NOT NULL, blocked INTEGER DEFAULT 0
   );
   CREATE TABLE IF NOT EXISTS voice_events (
     id TEXT PRIMARY KEY, created INTEGER NOT NULL, payload BLOB
   );
   CREATE INDEX IF NOT EXISTS voice_pending ON voice_events(created) WHERE payload IS NOT NULL;
  `);
    this.upsert = this.db.prepare(`INSERT INTO cases VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET suppressed=excluded.suppressed, due=excluded.due, updated=excluded.updated,payload=excluded.payload`);
  }
  enqueueVoice(event, step, now) {
    const id = digest(step.leg + "/" + event);
    this.db
      .prepare("INSERT OR IGNORE INTO voice_events VALUES (?,?,?)")
      .run(id, now, this.encode({ id, step }));
  }
  pendingVoice() {
    return this.db
      .prepare(
        "SELECT id,payload FROM voice_events WHERE payload IS NOT NULL ORDER BY created,rowid LIMIT 64",
      )
      .all()
      .map((row) => this.decode(row));
  }
  completeVoice(id) {
    this.db.prepare("UPDATE voice_events SET payload=NULL WHERE id=?").run(id);
  }
  reserveNumber(number, now) {
    const route = createHmac("sha256", this.key).update(number).digest("hex");
    const reserved = this.db
      .prepare(
        `INSERT INTO phone_routes(route,lastAttempt) VALUES (?,?)
      ON CONFLICT(route) DO UPDATE SET lastAttempt=excluded.lastAttempt
      WHERE blocked=0 AND lastAttempt<=?`,
      )
      .run(route, now, now - 86400000);
    return reserved.changes ? route : null;
  }
  encode(c) {
    const iv = randomBytes(12),
      aes = createCipheriv("aes-256-gcm", this.key, iv);
    aes.setAAD(Buffer.from(c.id));
    return Buffer.concat([
      iv,
      aes.update(JSON.stringify(c)),
      aes.final(),
      aes.getAuthTag(),
    ]);
  }
  decode(row) {
    if (!row) return null;
    const b = Buffer.from(row.payload),
      dec = createDecipheriv("aes-256-gcm", this.key, b.subarray(0, 12));
    dec.setAAD(Buffer.from(row.id));
    dec.setAuthTag(b.subarray(-16));
    return JSON.parse(
      Buffer.concat([dec.update(b.subarray(12, -16)), dec.final()]),
    );
  }
  get(id) {
    return this.decode(
      this.db.prepare("SELECT id,payload FROM cases WHERE id=?").get(id),
    );
  }
  byIncident(scope, ndr) {
    return this.decode(
      this.db
        .prepare("SELECT id,payload FROM cases WHERE incident=?")
        .get(digest(scope + ":" + ndr)),
    );
  }
  all(scope) {
    return this.db
      .prepare(
        "SELECT id,payload FROM cases WHERE scope=? ORDER BY updated DESC",
      )
      .all(scope)
      .map((row) => this.decode(row));
  }
  silenced(contact) {
    return !!this.db
      .prepare("SELECT 1 FROM cases WHERE contact=? AND suppressed=1 LIMIT 1")
      .get(contact);
  }
  related(c, since = 0) {
    return this.db
      .prepare(
        "SELECT id,payload FROM cases WHERE contact=? AND id<>? AND updated>=?",
      )
      .all(c.contact, c.id, since)
      .map((row) => this.decode(row));
  }
  due(now) {
    return this.db
      .prepare(
        "SELECT id FROM cases WHERE due<=? AND scope NOT LIKE 'demo:%' ORDER BY due LIMIT 250",
      )
      .all(now);
  }
  save(c, due) {
    if (c.voice?.route && c.suppressed)
      this.db
        .prepare("UPDATE phone_routes SET blocked=1 WHERE route=?")
        .run(c.voice.route);
    this.upsert.run(
      c.id,
      c.scope,
      digest(c.scope + ":" + c.event.ndr_id),
      c.contact,
      +!!c.suppressed,
      due ?? null,
      c.updated,
      this.encode(c),
    );
  }
  prune(now) {
    this.db
      .prepare("DELETE FROM voice_events WHERE created<?")
      .run(now - 86400000);
    this.db
      .prepare("DELETE FROM cases WHERE scope LIKE 'demo:%' AND updated<?")
      .run(now - 86400000 * 2);
  }
  close() {
    this.db.close();
  }
}
