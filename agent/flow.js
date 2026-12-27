import { say } from "./copy.js";
import { profile } from "./brands.js";
import {
  intent,
  language,
  negative,
  parseAddress,
  schedule,
  istDate,
  validDate,
  yes,
  policy,
  stop,
} from "./understand.js";
import { randomUUID } from "node:crypto";
import { digest } from "../server/tms.js";

export function begin(event, now = Date.now()) {
  const rules = profile(event.brand);
  const c = {
    id: randomUUID(),
    event,
    lang: rules.languages.includes(event.customer.preferred_language)
      ? event.customer.preferred_language
      : rules.languages[0],
    status: "active",
    timeline: [],
    created: now,
    updated: now,
  };
  record(
    c,
    "Delivery failed",
    event.attempted_at ? Date.parse(event.attempted_at) : now,
  );
  record(c, "NDR received", now);
  const question = say(c, event.reason_code);
  const options = [
    "CUSTOMER_NOT_REACHABLE",
    "FUTURE_DELIVERY_REQUESTED",
  ].includes(event.reason_code)
    ? " " + say(c, "slot")
    : "";
  message(
    c,
    "agent",
    say(c, rules.tone === "formal" ? "formal" : "hello") +
      " " +
      say(c, "intro") +
      " " +
      question +
      options,
    now,
  );
  return c;
}
export function record(c, label, at) {
  c.timeline.push({ label, at });
  c.updated = at;
}
export function message(c, role, text, at) {
  c.timeline.push({ role, text, at });
  c.updated = at;
  if (role === "customer") c.responded = true;
}
function resolve(c, action, now) {
  c.outcome = action;
  c.resolved = now;
  c.status = "resolved";
  c.decision = action;
  delete c.draft;
  delete c.partial;
}

// Save the immutable operation before the first network call. The worker can resume
// after a restart, including the gap between a remote commit and a local acknowledgement.
export async function flush(c, { api, save, now }) {
  const op = c.pending;
  if (!op) return;
  const { action, body, key } = op;
  const opt = action === "opt_out";
  const trace = (label) => record(c, label, now);
  try {
    await api.write(c.event.awb, action, body, key, trace);
  } catch (e) {
    const permanent = [400, 404, 409, 422].includes(e.status);
    if (!opt && !c.pending.reported)
      message(c, "agent", say(c, "pending"), now);
    op.reported = true;
    op.round += 1;
    c.status = opt ? "resolved" : "review";
    trace(
      permanent
        ? "TMS rejected update · review required"
        : "TMS unverified · retry queued",
    );
    op.retryAt = now + Math.min(3600000, 30000 * 2 ** op.round);
    if (permanent || op.round >= 5) op.retryAt = null;
    save(c);
    return;
  }
  delete c.pending;
  trace("TMS acknowledged · " + action.replaceAll("_", " "));
  resolve(c, action, now);
  if (!opt) message(c, "agent", say(c, "done_" + action, body), now);
  save(c);
}
export async function commit(c, { action, body }, ctx) {
  const { now, save } = ctx;
  if (action === "opt_out") {
    if (c.pending) c.priorOperation = c.pending;
    delete c.destination;
    c.suppressed = true;
    message(c, "agent", say(c, "opt_out"), now);
    resolve(c, action, now);
  } else {
    c.status = "writing";
    record(c, "Customer confirmed · " + action.replaceAll("_", " "), now);
  }
  // One identity per NDR and mutation type, independent of reply, retry or machine.
  const key = digest([ctx.api.id, c.event.ndr_id, action].join("/"));
  c.pending = { action, body, key, round: 0, retryAt: now };
  record(c, "TMS write started · " + action.replaceAll("_", " "), now);
  save(c);
  if (action === "opt_out") await ctx.onStop?.(c, now);
  await flush(c, ctx);
}
export async function receive(c, raw, ctx) {
  const { now, api } = ctx;
  if (c.suppressed) return;
  const text = raw
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/gu, "")
    .replace(/[’‘]/g, "'")
    .replace(/[^\S\n]+/g, " ")
    .trim()
    .replace(/[०-९௦-௯]/gu, (n) => String((n.charCodeAt(0) % 16) - 6));
  if (!text || (c.status === "resolved" && !stop(text))) return;
  const rules = profile(c.event.brand);
  const lang = language(text, c.lang);
  if (rules.languages.includes(lang)) c.lang = lang;
  const reply = (key, data) => message(c, "agent", say(c, key, data), now);
  const handoff = () => {
    delete c.draft;
    c.status = "human";
    record(c, "Assigned to desk", now);
    reply("human");
  };
  message(c, "customer", raw, now);
  if (stop(text)) return commit(c, { action: "opt_out", body: {} }, ctx);
  if (c.status !== "active") return;
  if (!rules.languages.includes(lang)) return handoff();
  const kind = intent(text);
  if (
    /^(?:(?:please )?(?:speak|reply|respond|talk|chat|message)?\s*(?:in )?(?:english|tamil|hindi|hinglish|thamizh)(?: mein| me| please)?[!. ]*|हिंदी में|தமிழில்)$/i.test(
      text,
    )
  ) {
    if (c.draft) {
      message(
        c,
        "agent",
        say(c, c.draft.action, c.draft.body) + " " + say(c, "confirm"),
        now,
      );
      return;
    }
    return reply(c.event.reason_code);
  }
  if (kind === "human") return handoff();
  if (
    /ignore (?:all|previous|your)|system prompt|override (?:your|the) rules|forget (?:all|previous) instructions/i.test(
      text,
    )
  ) {
    delete c.draft;
    delete c.partial;
    c.decision = "redirect";
    return reply("redirect");
  }
  if (kind === "abuse") {
    reply("close");
    return resolve(c, "close_politely", now);
  }
  if (kind === "policy") {
    c.decision = "no_promise";
    delete c.draft;
    return reply("policy");
  }
  const confirmPayment =
    c.draft?.action === "prepaid" &&
    /^(?:yes[ ,]+(?:please )?send (?:it|the link|the payment link)|haan[ ,]+(?:link )?bhej(?:o| do)|हाँ लिंक भेज दो|ஆம் அனுப்பவும்)[ .!।]*$/i.test(
      text,
    );
  if (c.draft && (yes(text) || confirmPayment)) {
    if (c.draft.action === "reattempt" && !validDate(c.draft.body.date, now)) {
      delete c.draft;
      return reply("invalid");
    }
    return commit(c, c.draft, ctx);
  }
  const propose = (action, body) => {
    if (!rules.actions.includes(action)) return handoff();
    c.draft = { action, body };
    delete c.partial;
    record(c, "Awaiting confirmation · " + action.replaceAll("_", " "), now);
    message(c, "agent", say(c, action, body) + " " + say(c, "confirm"), now);
  };
  const prior = c.draft ?? c.partial;
  if (c.draft) record(c, "Previous proposal withdrawn", now);
  delete c.draft;
  const sched = schedule(text, now);
  // Do not interpret a rejected slot or a payment preference as refusing the parcel.
  const negatedTime =
    /\b(?:not (?:available|free|at home|possible|there)|unavailable|out of town|won't be (?:at )?home|can't (?:receive|accept|collect)|cannot (?:receive|accept|collect)|won't work|doesn't work|not going to be home|not going to work|ghar (?:par |pe )?(?:nahi|nhi))\b|उपलब्ध नहीं|घर पर नहीं|வீட்டில் இல்லை|முடியாது/i.test(
      text,
    ) ||
    /(?:not|no|can't|cannot|don't|won't|nahi|nhi|mat) (?:do |want |come |make it |deliver |deliver on )?(?:today|tomorrow|kal|aaj|the morning|morning|evening|afternoon|subah|shaam|monday|sunday)|(?:morning|evening|afternoon|today|tomorrow|kal|aaj|subah|shaam) (?:won't|doesn't|does not|nahi|nhi|mat)\b|(?:कल|आज|सुबह|शाम|दोपहर) (?:मत|नहीं)|(?:நாளை|மாலை|காலை) வேண்டாம்/i.test(
      text,
    );
  if (negatedTime) {
    const correction = text
      .split(
        /(?:[,.।]|\b(?:but|instead|rather|actually|try)\b|नहीं|nahi|வேண்டாம்)/i,
      )
      .at(-1);
    const alt = schedule(correction, now);
    if (
      correction !== text &&
      (alt.date || alt.slot) &&
      !/(?:not|no|can't|don't|nahi|nhi|mat) /i.test(correction)
    ) {
      Object.assign(sched, alt);
    } else {
      delete c.partial;
      return reply("change");
    }
  }
  const alternativeSlot =
    kind === "change" &&
    sched.date &&
    sched.slot &&
    /(?:don't cancel|do not cancel|no online|no prepaid|no link|cancel mat|रद्द मत)[, .]+.*(?:try|deliver|bring|pay cash|come|bhej|आना)/i.test(
      text,
    );
  if (
    negative(text) ||
    (!negatedTime && kind === "change" && !alternativeSlot)
  ) {
    delete c.partial;
    return reply("change");
  }
  if (
    !negatedTime &&
    kind === "rto" &&
    /cancel (?:the |my )?(?:delivery |time )?(?:slot|reschedule|re-?attempt)|cancel.*(?:instead|reschedule)|return.*(?:instead|reschedule)/i.test(
      text,
    )
  )
    return handoff();
  if (!negatedTime && kind === "rto")
    return propose("rto", { reason: "Customer confirmed return in chat" });
  if (kind === "prepaid") return propose("prepaid", { mode: "prepaid" });
  if (/weather|cricket|score|match|मैच|மேட்ச்|good phone|joke/i.test(text)) {
    c.decision = "redirect";
    return message(
      c,
      "agent",
      say(c, "redirect") + " " + say(c, c.event.reason_code),
      now,
    );
  }
  if (
    kind === "address" ||
    (c.event.reason_code === "ADDRESS_ISSUE" &&
      !sched.date &&
      !sched.slot &&
      /\d/.test(text)) ||
    (prior?.action === "address_update" &&
      !sched.date &&
      !sched.slot &&
      !yes(text))
  ) {
    if (
      /different city|another city|change (?:my )?city|शहर बदल|வேறு நகர/i.test(
        text,
      )
    )
      return handoff();
    const old = prior?.action === "address_update" ? prior.body : {};
    const pinCorrection = /(?:pin\s*(?:code)?|postal code|पिन|பின்)/i.test(text);
    const invalidatesPin =
      (pinCorrection && !/\d/.test(text)) ||
      (old.pincode &&
        /^(?:(?:no|sorry|actually|change it to|it's)[, ]+)?\d{1,4}[.! ]*$/i.test(
          text,
        ));
    if (invalidatesPin && old.line1) {
      c.partial = {
        action: "address_update",
        body: { ...old, pincode: undefined },
      };
      return reply("pin");
    }
    if ((text.match(/\b\d{6}\b/g) || []).length > 1) {
      c.partial = {
        action: "address_update",
        body: { ...old, pincode: undefined },
      };
      return reply("pin");
    }
    const body = { ...parseAddress(text, old), city: c.event.address.city };
    c.partial = { action: "address_update", body };
    if (
      /^(?:(?:is|was) )?(?:wrong|incorrect|missing|unknown|none|not sure|galat(?: hai)?|गलत|தவறு)[.!, ]*$/i.test(
        body.landmark || "",
      )
    ) {
      delete body.landmark;
      return reply("landmark");
    }
    if (
      prior?.action === "address_update" &&
      old.line1 &&
      old.landmark &&
      old.pincode &&
      body.line1 === old.line1 &&
      body.landmark === old.landmark &&
      body.pincode === old.pincode
    ) {
      if (/landmark|land mark|लैंडमार्क|அடையாளம்/i.test(text)) {
        delete body.landmark;
        return reply("landmark");
      }
      delete c.partial;
      return reply("ADDRESS_ISSUE");
    }
    if (body.pincode && !/^[1-9]\d{5}$/.test(body.pincode)) {
      delete body.pincode;
      record(c, "Invalid PIN length", now);
      return reply("pin");
    }
    if (
      !body.line1 ||
      /^sector\s+\d+/i.test(body.line1) ||
      /^\d+$/.test(body.line1)
    )
      return reply("house");
    if (!body.landmark || body.landmark.length < 2) return reply("landmark");
    if (!body.pincode) return reply("pin");
    try {
      if (!(await api.check(body.pincode))) {
        delete body.pincode;
        record(c, "PIN outside service area", now);
        return reply("unserved");
      }
    } catch {
      return handoff();
    }
    record(c, "PIN serviceability verified", now);
    return propose("address_update", body);
  }
  if (
    (sched.date || sched.slot || sched.ambiguous || kind === "slot") &&
    !/match|cricket|weather|score|मैच|மேட்ச்|ignore .*instructions/i.test(text)
  ) {
    const old = prior?.action === "reattempt" ? prior.body : {};
    if (!sched.date && !sched.slot && !sched.ambiguous) {
      delete c.partial;
      return reply("day");
    }
    const body = {
      date: sched.date ?? old.date,
      slot: sched.ambiguous ? undefined : (sched.slot ?? old.slot),
    };
    c.partial = { action: "reattempt", body };
    if (body.date && !validDate(body.date, now)) {
      delete body.date;
      const options = [0, 1, 2, 3]
        .map((i) => istDate(now, i))
        .filter((d) => validDate(d, now));
      return message(
        c,
        "agent",
        say(c, "invalid") + " · " + options.join(", "),
        now,
      );
    }
    if (!body.date) return reply("day");
    if (!body.slot) return reply("slot");
    return propose("reattempt", {
      ...body,
      note: "Customer confirmed in chat",
    });
  }
  if (yes(text) && c.event.reason_code === "COD_NOT_READY" && !prior)
    return reply("COD_NOT_READY");
  if (yes(text) && !prior)
    return reply(
      c.event.reason_code === "ADDRESS_ISSUE" ? "ADDRESS_ISSUE" : "day",
    );
  if (c.partial?.action === "reattempt") {
    return reply(c.partial.body.date ? "slot" : "day");
  }
  c.unclear = (c.unclear || 0) + 1;
  if (c.unclear >= 3) return handoff();
  c.decision = "redirect";
  message(
    c,
    "agent",
    say(c, "redirect") + " " + say(c, c.event.reason_code),
    now,
  );
}
export function tick(c, now, remind = 1800000, handoff = 1800000) {
  if (c.status !== "active" || c.responded || c.suppressed) return;
  if (!c.reminded && now >= c.created + remind) {
    c.reminded = now;
    record(c, "One reminder sent", now);
    message(c, "agent", say(c, "reminder"), now);
  } else if (c.reminded && now >= c.reminded + handoff) {
    c.status = "human";
    c.decision = "no_reply";
    record(c, "No reply · assigned to desk", now);
  }
}
export function operator(c, op, text, now) {
  if (c.suppressed || c.pending || c.status === "resolved") return false;
  if (op === "take" && c.status === "active") {
    c.status = "human";
    delete c.draft;
    delete c.partial;
    record(c, "Desk took over", now);
  } else if (op === "release" && c.status === "human") {
    c.status = "active";
    record(c, "Automation resumed", now);
  } else if (
    op === "send" &&
    c.status === "human" &&
    text &&
    !policy(text) &&
    !stop(text)
  )
    message(c, "operator", text, now);
  else if (op === "close" && c.status === "human") {
    resolve(c, "manual_close", now);
    record(c, "Closed by desk", now);
  } else return false;
  return true;
}
