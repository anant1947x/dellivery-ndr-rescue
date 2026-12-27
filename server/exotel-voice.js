// Exotel Voice v1 (an App Bazaar flow) or Legs v2 + ExoML.
// Events carry phone numbers. Only minimal validated actions enter the queue.
import { createHmac, timingSafeEqual } from "node:crypto";
import { lookup } from "node:dns/promises";
import { voiceView, inCall } from "../agent/voice.js";
import { normalizeNumber } from "./numbers.js";
import { flowAudio, checkPrompt } from "./flow-audio.js";

const regions = {
  mumbai: "in.exotel.com",
  singapore: "exotel.com",
};
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const validSid = (s) =>
  typeof s === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(s);
const equal = (left, right) => {
  const a = Buffer.from(left),
    b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
};
const escapeXml = (text) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export function exotelSettings(env) {
  const base = env.VOICE_PUBLIC_URL;
  const region = env.EXOTEL_REGION?.toLowerCase();
  const host = Object.hasOwn(regions, region) ? regions[region] : null;
  const account = env.EXOTEL_ACCOUNT_SID;
  // Optional one-call mode. Only a short-lived operator bridge token is on
  // the VM. The local operator holds the provider credentials until hangup.
  const bridge = env.EXOTEL_TRIAL_BRIDGE_TOKEN;
  const key = bridge ? "trial" : env.EXOTEL_API_KEY;
  const secret = bridge || env.EXOTEL_API_TOKEN;
  const exophone = normalizeNumber(env.EXOTEL_EXOPHONE);
  const allowed = new Set(
    (env.VOICE_CONSENTED_TO || "")
      .split(",")
      .map(normalizeNumber)
      .filter((n) => /^\+91[6-9]\d{9}$/.test(n)),
  );
  const missing = [];
  const flow = env.EXOTEL_FLOW_ID;
  if (flow && !/^[1-9]\d{0,14}$/.test(flow)) missing.push("EXOTEL_FLOW_ID");
  if (
    bridge &&
    (!/^[a-f0-9]{64}$/.test(bridge) ||
      env.TMS_API_KEY ||
      allowed.size !== 1 ||
      !allowed.has(normalizeNumber(env.VOICE_TEST_TO)) ||
      !env.DESK_TMS_KEY)
  )
    missing.push("Exotel trial bridge configuration");
  if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(base))
    missing.push("VOICE_PUBLIC_URL");
  if (!host) missing.push("EXOTEL_REGION (mumbai or singapore)");
  if (!validSid(account)) missing.push("EXOTEL_ACCOUNT_SID");
  if (!key || /[:\s]/.test(key)) missing.push("EXOTEL_API_KEY");
  if (!secret || /\s/.test(secret)) missing.push("EXOTEL_API_TOKEN");
  if (!exophone) missing.push("EXOTEL_EXOPHONE (international format)");
  if (!allowed.size) missing.push("VOICE_CONSENTED_TO (+91)");
  const webhook = env.EXOTEL_WEBHOOK_AUTH;
  if (webhook && !/^[^\s:]+:\S{16,}$/.test(webhook))
    missing.push("EXOTEL_WEBHOOK_AUTH");
  return {
    base,
    allowed,
    host,
    account,
    key,
    secret,
    exophone,
    webhook,
    flow,
    bridge,
    missing,
  };
}
const basic = (value) => "Basic " + Buffer.from(value).toString("base64");

// This endpoint only lists assigned numbers. It does not prove that Legs v2
// is provisioned on a given trial, or that the trial still has free credit.
export async function checkExoPhone(config, request = fetch) {
  const { host, account, key, secret, exophone } = config;
  if (!host || !validSid(account) || !key || !secret || !exophone) return false;
  const response = await request(
    "https://api." +
      host +
      "/v2_beta/Accounts/" +
      account +
      "/IncomingPhoneNumbers",
    {
      headers: { Authorization: basic(key + ":" + secret) },
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    },
  );
  if (!response.ok) return false;
  const json = await response.json();
  const numbers = (json.data ?? json).incoming_phone_numbers;
  return (
    Array.isArray(numbers) &&
    numbers.some(
      (n) =>
        normalizeNumber(n.phone_number) === exophone &&
        n.capabilities?.voice === true,
    )
  );
}

export async function checkExotelHost({ host, flow }, resolve = lookup) {
  if (!host) return false;
  try {
    await resolve((flow ? "api." : "cpaas-api.") + host);
    return true;
  } catch {
    return false;
  }
}

function speech(c) {
  const { locale, spoken, prompt } = voiceView(c);
  const language = locale.split("-")[0];
  const greeting =
    c.voice.pilot && inCall(c) && c.voice.seq === 0
      ? {
          en: "This is an automated Relay test call. ",
          hi: "यह रिले की स्वचालित परीक्षण कॉल है। ",
          ta: "இது ரிலே சேவையின் தானியங்கி சோதனை அழைப்பு. ",
        }[language]
      : "";
  return { language, text: greeting + (spoken || prompt) };
}

export function exotelProvider(
  env,
  { request = fetch, resolve = lookup, probe = checkPrompt } = {},
) {
  const {
    missing,
    base,
    allowed,
    host,
    account,
    key,
    secret,
    exophone,
    webhook,
    flow,
    bridge,
  } = exotelSettings(env);
  if (missing.length)
    throw Error("Missing or invalid Exotel settings: " + missing.join(", "));
  const root =
    "https://cpaas-api." + host + "/v2/accounts/" + account + "/legs";
  const sign = (id, leg) =>
    createHmac("sha256", secret)
      .update(["relay/exotel/v1", account, id, leg].join("/"))
      .digest("base64url");
  const post = async (path, payload) => {
    // Do not replay a dial when an acknowledgement is lost.
    const response = await request(
      (bridge ? "http://127.0.0.1:39187/legs" : root) + path,
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(7000),
        headers: {
          Authorization: bridge
            ? "Bearer " + bridge
            : basic(key + ":" + secret),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      },
    );
    if (!response.ok) throw Error("Exotel did not accept request");
    return response;
  };
  async function action(sid, tag, xml) {
    if (!validSid(sid)) throw Error("Invalid Exotel leg");
    const response = await post("/" + sid + "/actions", {
      action_custom_param: tag,
      exoml: '<?xml version="1.0" encoding="UTF-8"?><Flow>' + xml + "</Flow>",
    });
    await response.body?.cancel();
  }
  return {
    name: "exotel",
    async ready(c, pilot) {
      if (!(await checkExotelHost({ host, flow }, resolve))) return false;
      if (!flow) return true;
      const prompt = flowAudio({
        ...c,
        voice: { state: "connected", stage: "menu", pilot },
      });
      return probe(base + prompt.path).catch(() => false);
    },
    testAllowed: (n) =>
      allowed.has(n) &&
      n === normalizeNumber(env.VOICE_TEST_TO) &&
      env.VOICE_PILOT_TOKEN?.length >= 32,
    allowed: (n) => allowed.has(normalizeNumber(n)),
    async dial(c) {
      const leg = c.voice.id;
      if (
        !allowed.has(c.destination) ||
        !(
          c.scope.startsWith("live:") ||
          (c.scope.startsWith("desk:") && c.voice.pilot)
        )
      )
        throw Error("Ineligible Exotel call");
      if (flow) {
        const marker = [c.id, leg, sign(c.id, leg)].join(".");
        const form = new URLSearchParams({
          From: c.destination,
          CallerId: exophone.startsWith("+91")
            ? "0" + exophone.slice(3)
            : exophone,
          Url: "http://my.exotel.com/" + account + "/exoml/start_voice/" + flow,
          CallType: "trans",
          TimeLimit: "150",
          TimeOut: "25",
          CustomField: marker,
          StatusCallback: base + "/api/voice/exotel/end/" + marker,
          StatusCallbackContentType: "application/json",
        });
        const res = await request(
          bridge
            ? "http://127.0.0.1:39187/connect"
            : "https://api." +
                host +
                "/v1/Accounts/" +
                account +
                "/Calls/connect.json",
          {
            method: "POST",
            redirect: "error",
            signal: AbortSignal.timeout(8000),
            headers: {
              Authorization: bridge
                ? "Bearer " + bridge
                : basic(key + ":" + secret),
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body: form.toString(),
          },
        );
        if (!res.ok) throw Error("Exotel did not accept the flow call");
        const call = (await res.json()).Call;
        if (
          !validSid(call?.Sid) ||
          (call.AccountSid && call.AccountSid !== account)
        )
          throw Error("Unverified flow call");
        return call.Sid;
      }
      const endpoint =
        base + "/api/voice/exotel/" + c.id + "/" + leg + "/" + sign(c.id, leg);
      const result = await (
        await post("", {
          contact_uri: c.destination,
          exophone,
          leg_event_endpoint: endpoint,
          network_type: "pstn",
          time_limit: 150,
          ring_timeout: 25,
          timeout: 30,
          setup_timeout: 20,
        })
      ).json();
      const data = result.data ?? result;
      if (
        !validSid(data.leg_sid) ||
        (data.account_sid && data.account_sid !== account)
      )
        throw Error("Unknown Exotel dial result");
      return data.leg_sid;
    },
    ...(flow
      ? {
          flow,
          base,
          // The V1 flow owns termination. Interrupts invalidate the next Gather
          // callback, which takes the applet's failure branch straight to Hangup.
          async cancel() {},
          validateMarker(marker) {
            if (typeof marker !== "string") return null;
            const [id, leg, proof, extra] = marker.split(".");
            if (
              extra !== undefined ||
              !uuid.test(id) ||
              !uuid.test(leg) ||
              !proof ||
              !equal(proof, sign(id, leg))
            )
              return null;
            return { id, leg };
          },
        }
      : {
          cancel: (sid) => action(sid, "end", "<Hangup></Hangup>"),
          async prompt(c) {
            const v = c.voice;
            const { language, text } = speech(c);
            const tag = inCall(c) ? "say-" + v.seq : "close";
            const xml =
              '<StartSay loop="1" preferredTTSEngine="googletts" language="' +
              language +
              '">' +
              escapeXml(text) +
              "</StartSay>";
            await action(v.sid, tag, xml);
          },
          listen(c) {
            return action(
              c.voice.sid,
              "key-" + c.voice.seq,
              '<Gather numDigits="1" timeoutInSec="10"></Gather>',
            );
          },
          validate(req) {
            const { id, leg, proof } = req.params;
            if (
              !uuid.test(id) ||
              !uuid.test(leg) ||
              !equal(proof, sign(id, leg))
            )
              return false;
            if (
              webhook &&
              !equal(req.get("Authorization") || "", basic(webhook))
            )
              return false;
            return req.body?.data?.account_sid === account;
          },
        }),
  };
}

function parseEvent(body) {
  const { event_name: name, action_custom_parameter: tag } = body;
  if (name === "leg_answered") return { input: "answer" };
  if (name === "leg_terminated" || name === "leg_failed_to_create")
    return {
      input: "end",
      status: name === "leg_terminated" ? "ended" : "failed",
    };
  if (
    tag === "close" &&
    ["say_completed", "say_failed_to_start"].includes(name)
  )
    return { input: "hangup" };
  const match = /^(say|key)-(\d{1,2})$/.exec(tag);
  if (!match) return;
  const seq = Number(match[2]);
  if (match[1] === "say") {
    if (name === "say_completed") return { input: { seq, phase: "listen" } };
    if (name === "say_failed_to_start")
      return { input: { seq, phase: "failed" } };
    return;
  }
  if (!["gather_success", "gather_failed", "gather_interrupted"].includes(name))
    return;
  const digits = body.event_data?.data?.digits;
  const digit =
    name === "gather_success" &&
    typeof digits === "string" &&
    /^\d$/.test(digits)
      ? digits
      : "";
  return { input: { seq, digit } };
}

function registerFlow(app, service) {
  const phone = service.phone;
  // Exotel fetches the next menu with the previous digit in double quotes.
  // The numeric URL is fixed in App Bazaar. Neither the URL nor caller ID
  // alone authorizes an action. Never log these query strings.
  app.get("/api/voice/exotel/flow/:step", async (req, res) => {
    if (req.method !== "GET" || !/^[0-3]$/.test(req.params.step))
      return res.sendStatus(400);
    const step = Number(req.params.step);
    const q = req.query;
    const target = phone.validateMarker(q.CustomField ?? q.customfield);
    const sid = q.CallSid ?? q.callsid;
    const flow = q.flow_id ?? q.FlowId;
    if (
      !target ||
      !validSid(sid) ||
      (flow !== undefined && flow !== phone.flow)
    )
      return res.sendStatus(403);
    const raw = q.digits ?? q.Digits;
    if (step && (typeof raw !== "string" || !/^(?:"\d"|\d)$/.test(raw.trim())))
      return res.sendStatus(400);
    const input = step
      ? { seq: step - 1, digit: raw.replaceAll('"', "").trim() }
      : "answer";
    const { id, leg } = target;
    let c = await service.phoneEvent(id, leg, sid, input);
    if (!c || c.voice.seq !== step) return res.sendStatus(409);
    // Stop if a new selection could not be explicitly confirmed in the
    // remaining applets. The fourth applet only plays the receipt.
    if (
      inCall(c) &&
      (c.voice.invalid ||
        step === 3 ||
        (step === 2 && c.voice.stage !== "confirm") ||
        (step === 1 && c.voice.stage === "menu"))
    )
      c = await service.phoneEvent(id, leg, sid, "end", "completed");
    if (!c) return res.sendStatus(409);
    res.json({
      gather_prompt: { audio_url: phone.base + flowAudio(c).path },
      max_input_digits: 1,
      finish_on_key: "#",
      input_timeout: inCall(c) ? 8 : 1,
      repeat_menu: inCall(c) ? 1 : 0,
    });
  });
  app.post("/api/voice/exotel/end/:marker", async (req, res) => {
    const target = phone.validateMarker(req.params.marker);
    if (!target) return res.sendStatus(403);
    const { CallSid, Status, CallStatus } = req.body || {};
    const state = Status ?? CallStatus;
    if (
      !validSid(CallSid) ||
      !["completed", "busy", "failed", "canceled", "no-answer"].includes(state)
    )
      return res.sendStatus(400);
    await service.phoneEvent(target.id, target.leg, CallSid, "end", state);
    res.sendStatus(200);
  });
}

export function registerExotel(app, service) {
  if (service.phone.flow) return registerFlow(app, service);
  app.post("/api/voice/exotel/:id/:leg/:proof", (req, res) => {
    if (!service.phone.validate(req)) return res.sendStatus(403);
    const { id, leg } = req.params;
    const sid = req.body.data.leg_sid,
      event = req.body.event_sid;
    if (
      !validSid(sid) ||
      !validSid(event) ||
      (req.get("X-Exotel-Event-Sid") && req.get("X-Exotel-Event-Sid") !== event)
    )
      return res.sendStatus(400);
    const step = parseEvent(req.body);
    const c = service.store.get(id);
    if (
      !step ||
      c?.voice?.id !== leg ||
      c.voice.provider !== "exotel" ||
      (c.voice.sid && c.voice.sid !== sid)
    )
      return res.sendStatus(200);
    // Exotel expects the ack within ~1s. Persist first, then do the carrier
    // action and TMS I/O outside the request. A restart drains this same inbox.
    service.store.enqueueVoice(
      event,
      { id, leg, sid, ...step },
      service.clock(),
    );
    res.sendStatus(200);
    setImmediate(() =>
      service.drainVoice().catch(() => console.error("Voice event deferred")),
    );
  });
}
