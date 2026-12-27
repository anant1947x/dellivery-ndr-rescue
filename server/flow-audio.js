import { createHash } from "node:crypto";
import { inCall, voiceView } from "../agent/voice.js";

// Verify actual audio bytes through the public origin before reserving a
// destination. HTTP 200 alone could be an HTML fallback or stale proxy.
export async function checkPrompt(url) {
  const r = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(4000),
  });
  const size = Number(r.headers.get("content-length"));
  if (
    r.status !== 200 ||
    !/^audio\/(?:x-)?wav(?:e)?\b/.test(r.headers.get("content-type") || "") ||
    !(size > 8044 && size < 2000000)
  ) {
    await r.body?.cancel();
    return false;
  }
  const audio = Buffer.from(await r.arrayBuffer());
  return (
    audio.length === size &&
    audio.toString("ascii", 0, 4) === "RIFF" &&
    audio.toString("ascii", 8, 12) === "WAVE" &&
    audio.readUInt16LE(20) === 1 &&
    audio.readUInt16LE(22) === 1 &&
    audio.readUInt32LE(24) === 8000 &&
    audio.readUInt16LE(34) === 16 &&
    audio.readUInt32LE(40) === size - 44 &&
    audio.subarray(44).some((byte) => byte !== 0)
  );
}

// Calls can only propose the next service day within three days. Its weekday
// identifies it unambiguously and keeps the entire audio catalog finite.
export function flowAudio(c) {
  const v = c.voice;
  const view = voiceView(c, true);
  const lang = view.locale.split("-")[0];
  const pilot = v.stage === "menu" && v.pilot && inCall(c);
  const intro = {
    en: "This is an automated Relay test call. ",
    hi: "यह रिले की स्वचालित परीक्षण कॉल है। ",
    ta: "இது ரிலே சேவையின் தானியங்கி சோதனை அழைப்பு. ",
  };
  // No customer data can enter the renderer. All clips are built offline.
  let text = (pilot ? intro[lang] : "") + (view.spoken || view.prompt);
  if (lang === "en" && inCall(c)) {
    const labels = {
      "Schedule another attempt": "For another delivery",
      "Get a prepaid payment link": "For a payment link",
      "Correct your address in chat": "To correct your address in chat",
      "Get help from the desk": "For help",
      "Stop all contact": "To stop all contact",
      Confirm: "To confirm",
      "Change selection": "For help changing your choice",
    };
    text =
      (pilot ? intro.en : view.prompt + " ") +
      view.options
        .map(
          ({ digit, label }) =>
            (labels[label] || "For " + label) + ", press " + digit + ".",
        )
        .join(" ");
  }
  const tag = createHash("sha256").update(text).digest("hex").slice(0, 12);
  return {
    lang,
    text,
    path:
      "/ivr/" +
      lang +
      "-" +
      (inCall(c) ? v.stage : v.closing) +
      "-" +
      tag +
      ".wav",
  };
}
