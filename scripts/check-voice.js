// Read-only deployment probe. No operator token and no carrier API requests.
import assert from "node:assert/strict";
import { checkPrompt, flowAudio } from "../server/flow-audio.js";
import { istDate } from "../agent/schedule.js";
const base = process.env.BASE_URL || "http://127.0.0.1:3000";
const next = istDate(Date.now(), 1);
const date = new Date(next).getUTCDay() ? next : istDate(Date.now(), 2);
for (const lang of ["en", "hi", "ta"]) {
  for (const v of [
    { stage: "menu", pilot: true },
    { stage: "slot", date },
    {
      stage: "confirm",
      date,
      proposal: { action: "reattempt", body: { slot: "afternoon" } },
    },
    { state: "ended", closing: "scheduled" },
  ]) {
    const { path } = flowAudio({
      lang,
      event: { reason_code: "CUSTOMER_NOT_REACHABLE" },
      voice: { state: "connected", ...v },
    });
    const ok = await checkPrompt(base + path);
    assert.ok(ok, "Missing or invalid prompt " + path);
  }
  console.log(
    lang + " · menu, slot, confirmation and receipt served as 8 kHz mono PCM",
  );
}
