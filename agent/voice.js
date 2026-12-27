import { randomUUID } from "node:crypto";
import { commit, record } from "./flow.js";
import { istDate, validDate } from "./understand.js";
import { profile } from "./brands.js";

// Each voice choice has its own sequence. A callback replay cannot double as
// confirmation of the next prompt, even if both choices use the same digit.
const copy = {
  welcome: [
    "Hello, this is Dellivery calling about a missed delivery.",
    "नमस्ते, डिलीवरी की ओर से आपके पार्सल के बारे में कॉल है।",
    "வணக்கம். இது டெல்லிவரி நிறுவனத்தின் அழைப்பு. உங்கள் பார்சலை வழங்க முடியவில்லை.",
  ],
  plan: ["Schedule another attempt", "दोबारा डिलीवरी चुनें", "மீண்டும் டெலிவரி செய்ய"],
  prepaid: [
    "Get a prepaid payment link",
    "ऑनलाइन भुगतान लिंक लें",
    "கட்டண இணைப்பு பெற",
  ],
  edit: [
    "Correct your address in chat",
    "चैट में पता सुधारें",
    "அரட்டையில் முகவரியை மாற்ற",
  ],
  help: ["Get help from the desk", "सहायता टीम से मदद लें", "உதவி பெற"],
  stop: ["Stop all contact", "सभी संदेश और कॉल बंद करें", "அனைத்து தொடர்பையும் நிறுத்த"],
  slot: [
    "Choose a delivery time for",
    "डिलीवरी का समय चुनें",
    "டெலிவரி நேரத்தை தேர்வு செய்யவும்",
  ],
  morning: ["Morning", "सुबह", "காலை"],
  afternoon: ["Afternoon", "दोपहर", "மதியம்"],
  evening: ["Evening", "शाम", "மாலை"],
  verify: ["Schedule delivery for", "डिलीवरी तय करें", "டெலிவரி பதிவு செய்ய"],
  link: [
    "Switch to prepaid and send a payment link?",
    "प्रीपेड करें और भुगतान लिंक भेजें?",
    "முன்பணமாக மாற்றி இணைப்பை அனுப்பவா?",
  ],
  confirm: ["Confirm", "पुष्टि करें", "உறுதி செய்ய"],
  change: ["Change selection", "विकल्प बदलें", "மாற்ற"],
  press: ["Press", "दबाएँ", "அழுத்தவும்"],
  stopped: [
    "You have opted out. Goodbye.",
    "संपर्क बंद कर दिया गया है। धन्यवाद।",
    "தொடர்பு நிறுத்தப்பட்டது. நன்றி.",
  ],
  scheduled: [
    "Your delivery is scheduled. Thank you.",
    "डिलीवरी तय हो गई। धन्यवाद।",
    "டெலிவரி பதிவு செய்யப்பட்டது. நன்றி.",
  ],
  sent: [
    "The payment link was sent. Never share your OTP.",
    "भुगतान लिंक भेजा गया। ओटीपी न बताएं।",
    "இணைப்பு அனுப்பப்பட்டது. ஓ.டி.பி. பகிர வேண்டாம்.",
  ],
  chat: [
    "Please send your corrected address in the chat.",
    "कृपया चैट में सही पता भेजें।",
    "சரியான முகவரியை அரட்டையில் அனுப்பவும்.",
  ],
  desk: [
    "Our desk will review this delivery. Goodbye.",
    "हमारी टीम मदद करेगी। धन्यवाद।",
    "எங்கள் குழு உதவும். நன்றி.",
  ],
  invalid: [
    "That choice was not available.",
    "यह विकल्प उपलब्ध नहीं है।",
    "அந்தத் தேர்வு இல்லை.",
  ],
};
export const inCall = (c) => ["ringing", "connected"].includes(c.voice?.state);
export function eligible(c, manual = false) {
  return (
    c.status === "active" &&
    (manual || !!c.reminded) &&
    !c.responded &&
    !c.suppressed &&
    !c.pending &&
    !c.voice
  );
}
export function makeCall(c, now, channel, manual = false) {
  if (!eligible(c, manual)) return false;
  c.voice = {
    channel,
    id: randomUUID(),
    state: "ringing",
    stage: "menu",
    seq: 0,
    deadline: now + 60000,
    started: now,
  };
  record(c, "Outbound " + channel + " call · ringing", now);
  return true;
}
export function finish(c, now, state, closing, assign = false) {
  if (!inCall(c)) return;
  Object.assign(c.voice, { state, closing, ended: now, deadline: null });
  delete c.voice.proposal;
  delete c.destination;
  if (assign && c.status === "active") {
    c.status = "human";
    c.decision = "no_reply";
  }
  record(
    c,
    "Voice call · " + state + (assign ? " · assigned to desk" : ""),
    now,
  );
}
function presentation(c, weekdayOnly = false) {
  const index = c.lang === "ta" ? 2 : c.lang === "en" ? 0 : 1;
  const locale = ["en-IN", "hi-IN", "ta-IN"][index];
  const t = (k) => copy[k]?.[index] ?? "";
  const v = c.voice;
  if (!inCall(c)) return { locale, prompt: t(v.closing), options: [] };
  const options = [];
  const add = (digit, label) => options.push({ digit, label: t(label) });
  const date =
    v.date &&
    new Date(v.date + "T00:00:00Z").toLocaleDateString(locale, {
      ...(!weekdayOnly && { day: "numeric", month: "long" }),
      weekday: "long",
      timeZone: "Asia/Kolkata",
    });
  let prompt = t("welcome");
  if (v.stage === "menu") {
    const rules = profile(c.event.brand).actions;
    if (c.event.reason_code === "ADDRESS_ISSUE") add("1", "edit");
    else if (rules.includes("reattempt")) add("1", "plan");
    if (c.event.reason_code === "COD_NOT_READY" && rules.includes("prepaid"))
      add("2", "prepaid");
  } else if (v.stage === "slot") {
    prompt = t("slot") + " " + date + ".";
    add("1", "morning");
    add("2", "afternoon");
    add("3", "evening");
  } else {
    prompt =
      v.proposal.action === "prepaid"
        ? t("link")
        : t("verify") + " " + date + ", " + t(v.proposal.body.slot) + ".";
    add("1", "confirm");
    add("2", "change");
  }
  add("0", "help");
  add("9", "stop");
  if (v.invalid) prompt = t("invalid") + " " + prompt;
  const spoken =
    prompt +
    " " +
    options
      .map(({ digit, label }) =>
        index === 0
          ? t("press") + " " + digit + ". " + label + "."
          : label + ", " + digit + " " + t("press") + "।",
      )
      .join(" ");
  return { locale, prompt, options, spoken };
}
export function voiceView(c, weekdayOnly = false) {
  if (!c.voice) return;
  const { state, stage, seq, channel, started, ended } = c.voice;
  return {
    state,
    stage,
    seq,
    channel,
    started,
    ended,
    ...presentation(c, weekdayOnly),
  };
}
export async function respond(c, input, ctx) {
  const v = c.voice,
    { now } = ctx;
  if (!inCall(c) || c.suppressed || c.status !== "active" || c.pending) return;
  if (input === "end" || now >= v.deadline)
    return finish(
      c,
      now,
      v.state === "ringing" ? "unanswered" : "ended",
      "desk",
      true,
    );
  if (input === "answer") {
    if (v.state === "ringing") {
      v.state = "connected";
      v.deadline = now + 120000;
      record(c, "Voice call answered", now);
    }
    return;
  }
  if (v.state !== "connected" || v.seq !== input.seq) return;
  const digit = input.digit;
  const option = presentation(c).options.find((x) => x.digit === digit);
  v.seq++;
  if (!option) {
    v.invalid = true;
    if (v.seq >= 6 || digit === "") finish(c, now, "no input", "desk", true);
    return;
  }
  v.invalid = false;
  c.responded = true;
  record(c, "Keypad · " + option.label, now);
  if (digit === "9") {
    finish(c, now, "opted out", "stopped");
    return commit(c, { action: "opt_out", body: {} }, ctx);
  }
  if (digit === "0" || v.seq > 12)
    return finish(c, now, "requested help", "desk", true);
  if (v.stage === "menu") {
    if (digit === "2") {
      v.proposal = { action: "prepaid", body: { mode: "prepaid" } };
      v.stage = "confirm";
    } else if (c.event.reason_code === "ADDRESS_ISSUE")
      return finish(c, now, "returned to chat", "chat");
    else {
      v.date = [1, 2, 3]
        .map((i) => istDate(now, i))
        .find((d) => validDate(d, now));
      v.stage = "slot";
    }
  } else if (v.stage === "slot") {
    const slot = ["morning", "afternoon", "evening"][Number(digit) - 1];
    v.proposal = {
      action: "reattempt",
      body: { date: v.date, slot, note: "Customer confirmed by voice keypad" },
    };
    v.stage = "confirm";
  } else if (digit === "2") {
    delete v.proposal;
    v.stage = "menu";
  } else {
    const proposal = v.proposal;
    if (proposal.action === "reattempt" && !validDate(proposal.body.date, now))
      return finish(c, now, "expired choice", "desk", true);
    finish(c, now, "confirmed", "desk");
    await commit(c, proposal, ctx);
    if (c.status === "resolved")
      v.closing = c.outcome === "prepaid" ? "sent" : "scheduled";
  }
  if (v.stage === "confirm" && v.proposal)
    record(c, "Voice read-back · " + presentation(c).prompt, now);
}
