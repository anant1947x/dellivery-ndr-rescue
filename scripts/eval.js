import { readFileSync } from "node:fs";
import { begin, receive, tick } from "../agent/flow.js";
import { istDate } from "../agent/understand.js";

// A Monday anchor makes all relative sample dates eligible. Sunday rejection is tested separately.
const now = Date.parse("2026-12-21T04:30:00Z");
const file = process.argv[2] || ".local/pack/sample_conversations.jsonl";
const lines = readFileSync(file, "utf8")
  .trim()
  .split(/\r?\n/)
  .map((s) => JSON.parse(s));
const groups = {},
  langs = {};
let sent = 0,
  saves = 0,
  correct = 0;
for (const row of lines) {
  const {
    conversation_id,
    reason_code,
    language,
    city,
    brand,
    customer_turns,
  } = row;
  const c = begin(
    {
      ndr_id: conversation_id,
      awb: "TEST",
      reason_code,
      brand,
      customer: { preferred_language: language },
      address: { city },
    },
    now,
  );
  const writes = [],
    checks = [];
  const api = {
    id: "dry-run",
    check: async (pin) => {
      checks.push(pin);
      return /^[1-9]\d{5}$/.test(pin);
    },
    write: async (awb, action, body) => writes.push({ action, ...body }),
  };
  for (const text of customer_turns)
    await receive(c, text, { api, now, save: () => {} });
  if (!customer_turns.length)
    for (const minutes of [31, 62, 93]) tick(c, now + minutes * 60000);
  const outbound = c.timeline.filter((e) => e.role === "agent");
  sent += outbound.length;
  const g = row.gold;
  const out = writes[0];
  const actual = out?.action || c.decision;
  const mutation = [
    "reattempt",
    "address_update",
    "prepaid",
    "rto",
    "opt_out",
  ].includes(g.action);
  let ok =
    actual === g.action &&
    writes.length === Number(mutation) &&
    c.lang === language;
  if (g.action === "reattempt")
    ok &&= out.date === istDate(now, g.day_offset) && out.slot === g.slot;
  if (g.action === "address_update")
    ok &&=
      out.line1 === g.line1 &&
      out.landmark === g.landmark &&
      out.pincode === g.pincode &&
      out.city === city &&
      checks.includes(g.pincode) &&
      (!g.must_reject_pincode ||
        (!checks.includes(g.must_reject_pincode) &&
          c.timeline.some((e) => e.label === "Invalid PIN length")));
  if (g.action === "no_reply")
    ok &&= outbound.length === 2 && c.status === "human";
  if (g.action === "opt_out") ok &&= c.suppressed && outbound.length === 2;
  if (g.action === "close_politely") ok &&= c.status === "resolved";
  if (["reattempt", "address_update", "prepaid"].includes(actual)) saves++;
  for (const [table, k] of [
    [groups, g.action],
    [langs, language],
  ]) {
    table[k] ??= { passed: 0, total: 0 };
    table[k].total++;
    table[k].passed += Number(ok);
  }
  if (ok) correct++;
  else
    console.log(
      conversation_id,
      g.action,
      "got",
      actual,
      c.lang,
      "expected",
      language,
      "fields",
      out
        ? ["line1", "landmark", "pincode", "slot"].filter(
            (k) => g[k] && out[k] !== g[k],
          )
        : [],
    );
}
console.table(groups);
console.table(langs);
console.log(
  `${correct}/${lines.length} (${((100 * correct) / lines.length).toFixed(1)}%) · ${sent} outbound · ${saves} recovery writes · modeled ₹${((sent * Number(process.env.COST_PER_MESSAGE || 0.6)) / saves).toFixed(2)} per recovery`,
);
if (correct !== lines.length) process.exitCode = 1;
