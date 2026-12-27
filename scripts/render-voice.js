// Build-time only. No call information, microphone or network needed.
import init from "@echogarden/espeak-ng-emscripten";
import { mkdirSync, writeFileSync } from "node:fs";
import { flowAudio } from "../server/flow-audio.js";
import { brands } from "../agent/brands.js";

const engine = await init();
const speaker = new engine.eSpeakNGWorker();
const outputRate = 8000;
function wav(lang, text) {
  if (speaker.set_voice(lang, "") !== 0)
    throw Error("Voice unavailable: " + lang);
  speaker.set_rate(155);
  const raw = [];
  speaker.synthesize(text, (b) => {
    if (b) raw.push(...b);
    return false;
  });
  const ratio = speaker.get_samplerate() / outputRate;
  const count = Math.floor(raw.length / ratio);
  if (count < 1600 || count > outputRate * 40)
    throw Error("Unexpected prompt length");
  const size = 2 * (count + 2400); // Small silent lead and tail to avoid clipped words.
  const data = Buffer.alloc(44 + size);
  data.write("RIFF", 0);
  data.writeUInt32LE(36 + size, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(outputRate, 24);
  data.writeUInt32LE(2 * outputRate, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(size, 40);
  let peak = 0;
  for (let i = 0; i < count; i++) {
    const p = Math.floor(i * ratio);
    const sample = Math.round(
      ((raw[p - 2] || 0) +
        4 * (raw[p - 1] || 0) +
        6 * raw[p] +
        4 * (raw[p + 1] || 0) +
        (raw[p + 2] || 0)) /
        16,
    );
    peak = Math.max(peak, Math.abs(sample));
    data.writeInt16LE(sample, 44 + 2 * (i + 1200));
  }
  if (peak < 750) throw Error("Silent prompt");
  return data;
}
const catalog = new Map();
mkdirSync("dist/ivr", { recursive: true });
for (const lang of ["en", "hi", "ta"]) {
  function add(state, event = {}) {
    const { path, text } = flowAudio({
      lang,
      event,
      voice: { state: "connected", ...state },
    });
    if (catalog.has(path)) return;
    const data = wav(lang, text);
    writeFileSync("dist" + path, data);
    catalog.set(path, data.length);
  }
  for (const brand of [undefined, ...Object.keys(brands)])
    for (const reason_code of [
      "CUSTOMER_NOT_REACHABLE",
      "COD_NOT_READY",
      "ADDRESS_ISSUE",
    ])
      for (const pilot of [false, true])
        add({ stage: "menu", pilot }, { brand, reason_code });
  add({ stage: "confirm", proposal: { action: "prepaid" } });
  for (let day = 1; day <= 6; day++) {
    // Monday through Saturday. Sundays are excluded by validDate.
    const date = "2026-06-0" + day;
    add({ stage: "slot", date });
    for (const slot of ["morning", "afternoon", "evening"])
      add({
        stage: "confirm",
        date,
        proposal: { action: "reattempt", body: { slot } },
      });
  }
  for (const closing of ["stopped", "scheduled", "sent", "chat", "desk"])
    add({ state: "ended", closing });
}
console.log(catalog.size + " verified 8 kHz mono IVR clips");
