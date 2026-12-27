import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { flowAudio } from "../server/flow-audio.js";
import { phoneProvider } from "../server/phone.js";
import { voiceOps } from "../server/voice-ops.js";
import { Service } from "../server/service.js";
import { Store } from "../server/store.js";
import { Tms } from "../server/tms.js";
import { createApp } from "../server/app.js";
import { example } from "./shipments.js";

const to = "+919000000001",
  account = "testAccount",
  token = randomUUID();
const env = {
  VOICE_PROVIDER: "exotel",
  VOICE_ENABLED: "true",
  VOICE_PUBLIC_URL: "https://relay.example.org",
  EXOTEL_ACCOUNT_SID: account,
  EXOTEL_API_KEY: randomUUID(),
  EXOTEL_API_TOKEN: randomUUID(),
  EXOTEL_REGION: "mumbai",
  EXOTEL_EXOPHONE: "+911100000000",
  VOICE_CONSENTED_TO: to,
  VOICE_TEST_TO: to,
  VOICE_PILOT_TOKEN: token,
  DESK_TMS_KEY: "isolated",
};
async function fixture(
  t,
  {
    hosted = false,
    live = false,
    failure,
    lang = "en",
    reason = "CUSTOMER_NOT_REACHABLE",
    extras = {},
  } = {},
) {
  const http = [],
    writes = [],
    sid = randomUUID();
  let now = Date.now();
  // The Exotel transport is always in-process, even if the TMS is hosted.
  const phone = phoneProvider(
    { ...env, ...extras },
    {
      resolve: async () => {
        if (failure === "dns") throw Error("DNS unavailable");
      },
      probe: async (url) => {
        assert.match(
          url,
          /^https:\/\/relay\.example\.org\/ivr\/\w+-menu-\w+\.wav$/,
        );
        return failure !== "missing clip";
      },
      request: async (url, opts) => {
        assert.equal(opts.redirect, "error");
        assert.equal(opts.method, "POST");
        assert.match(opts.headers.Authorization, /^Basic /);
        const body = extras.EXOTEL_FLOW_ID
          ? Object.fromEntries(new URLSearchParams(opts.body))
          : JSON.parse(opts.body);
        http.push({ url, body });
        if (failure === (body.action_custom_param || "dial"))
          throw Error("lost acknowledgement");
        return Response.json(
          extras.EXOTEL_FLOW_ID
            ? { Call: { Sid: sid, AccountSid: account } }
            : { data: { leg_sid: sid, account_sid: account } },
          { status: 202 },
        );
      },
    },
  );
  const store = new Store(":memory:");
  const key = hosted ? process.env.EXOTEL_TEST_TMS_KEY : "sandbox";
  const api = hosted
    ? new Tms(key)
    : { id: "tenant", write: async (...args) => writes.push(args) };
  const service = new Service(store, {
    phone,
    client: () => api,
    clock: () => now,
    reminder: 10000,
    handoff: 10000,
  });
  const scope = live ? "live:" + api.id : "desk:" + api.id + ":one";
  let event = example(1, now, reason, lang);
  if (hosted) {
    const r = await api.request(
      "/sandbox/ndr",
      {
        reason_code: reason,
        language: lang,
        customer_name: "Relay verification",
      },
      randomUUID(),
    );
    event = await api.lookup(r.awb ?? r.ndr?.awb ?? r.data?.awb);
  }
  if (live) event.customer.phone = to;
  const c = service.open(scope, event, key);
  const server = createApp(service, {
    queue: { tenant: api.id },
    pilotToken: token,
    pilotTo: to,
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    store.close();
  });
  const base = "http://127.0.0.1:" + server.address().port;
  const post = async (path, body, auth = "") =>
    (
      await fetch(base + path, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: auth },
        body: JSON.stringify(body),
      })
    ).status;
  const dial = (route = "pilot", auth = token, extra = {}) =>
    post(
      "/api/voice/" + route,
      { conversation_id: c.id, ...extra },
      "Bearer " + auth,
    );
  const get = () => store.get(c.id);
  const endpoint = () => new URL(http[0].body.leg_event_endpoint).pathname;
  const flush = async () => {
    for (
      let i = 0;
      i < 500 && (service.processingVoice || store.pendingVoice().length);
      i++
    )
      await delay(20);
    assert.equal(store.pendingVoice().length, 0);
  };
  const hook = async (
    name,
    tag,
    digits,
    overrides = {},
    auth = "",
    wait = true,
  ) => {
    const status = await post(
      endpoint(),
      {
        event_sid: randomUUID(),
        event_name: name,
        action_custom_parameter: tag,
        data: { account_sid: account, leg_sid: sid },
        event_data: { data: { digits } },
        ...overrides,
      },
      auth,
    );
    if (wait) await flush();
    return status;
  };
  const digit = async (d) => {
    const seq = get().voice.seq;
    await hook("say_completed", "say-" + seq);
    await hook("gather_success", "key-" + seq, d);
  };
  const advance = async (ms) => {
    now += ms;
    await service.work();
  };
  return {
    base,
    get,
    phone,
    c,
    api,
    sid,
    store,
    http,
    writes,
    service,
    dial,
    hook,
    digit,
    advance,
    endpoint,
    post,
    flush,
  };
}
test("Exotel config restricts API hosts, numbers and secure callbacks", () => {
  assert.equal(phoneProvider({ ...env, VOICE_ENABLED: "false" }), null);
  for (const [name, value] of Object.entries({
    EXOTEL_ACCOUNT_SID: "a/b",
    EXOTEL_API_TOKEN: "",
    EXOTEL_API_KEY: "",
    EXOTEL_REGION: "unknown",
    EXOTEL_EXOPHONE: "x",
    VOICE_PUBLIC_URL: "http://localhost",
    VOICE_CONSENTED_TO: "+18005550100",
    EXOTEL_WEBHOOK_AUTH: "short",
  }))
    assert.throws(() => phoneProvider({ ...env, [name]: value }));
});
test("Exotel preflight checks the assigned number without issuing a POST or logging secrets", async () => {
  const log = [],
    calls = [];
  const request = async (url, opts) => {
    calls.push(url);
    assert.equal(opts.method, undefined);
    assert.equal(opts.redirect, "error");
    return Response.json({
      incoming_phone_numbers: [
        { phone_number: env.EXOTEL_EXOPHONE, capabilities: { voice: true } },
      ],
    });
  };
  assert.equal(
    await voiceOps(
      ["check"],
      env,
      request,
      (line) => log.push(line),
      async () => {},
    ),
    0,
  );
  assert.equal(
    await voiceOps(["arm", randomUUID()], env, request, (line) =>
      log.push(line),
    ),
    2,
  );
  assert.deepEqual(calls, [
    "https://api.in.exotel.com/v2_beta/Accounts/testAccount/IncomingPhoneNumbers",
  ]);
  for (const secret of [
    env.EXOTEL_API_TOKEN,
    env.EXOTEL_API_KEY,
    token,
    to,
    env.EXOTEL_EXOPHONE,
  ])
    assert.ok(!log.join(" ").includes(secret));
});
test("Exotel rejects unapproved dials, altered callbacks and mismatched account or leg", async (t) => {
  const { dial, get, sid, post, hook, http, endpoint } = await fixture(t);
  assert.equal(await dial("pilot", "wrong"), 403);
  assert.equal(await dial("arm", token, { to }), 400);
  assert.equal(http.length, 0);
  assert.equal(await dial(), 202);
  assert.equal(await dial(), 409);
  assert.equal(
    http[0].url,
    "https://cpaas-api.in.exotel.com/v2/accounts/testAccount/legs",
  );
  const { body } = http[0];
  assert.equal(body.contact_uri, to);
  assert.equal(body.exophone, env.EXOTEL_EXOPHONE);
  assert.equal(body.network_type, "pstn");
  assert.ok(!body.leg_event_endpoint.includes(to));
  assert.ok(!body.leg_event_endpoint.includes(env.EXOTEL_API_TOKEN));
  assert.equal(get().destination, undefined);
  assert.equal(await post(endpoint() + "x", {}), 403);
  assert.equal(
    await hook("leg_answered", null, null, {
      data: { leg_sid: sid, account_sid: "other" },
    }),
    403,
  );
  await hook("leg_answered", null, null, {
    data: { leg_sid: "other", account_sid: account },
  });
  assert.equal(get().voice.state, "ringing");
  assert.equal(http.length, 1);
});
async function booking(t, hosted = false) {
  const { dial, http, hook, get, writes, api, c, digit, advance } =
    await fixture(t, { hosted });
  assert.equal(await dial("arm"), 202);
  assert.equal(await dial("arm"), 409);
  assert.equal(
    get().timeline.filter((x) => x.label === "One reminder sent").length,
    1,
  );
  await advance(59999);
  assert.equal(http.length, 0);
  await advance(1);
  assert.equal(http.length, 1);
  const event_sid = randomUUID();
  await hook("leg_answered", null, null, { event_sid });
  await hook("leg_answered", null, null, { event_sid });
  await hook("leg_answered");
  assert.equal(http.length, 2);
  assert.match(http[1].body.exoml, /StartSay loop="1".*language="en"/);
  assert.ok(!http[1].body.exoml.includes(c.event.awb));
  await hook("gather_success", "key-0", "1");
  assert.equal(get().voice.seq, 0);
  await digit("1");
  await digit("2");
  const proposal = get().voice.proposal;
  assert.equal(proposal.body.slot, "afternoon");
  assert.equal(writes.length, 0);
  await hook("say_completed", "say-2");
  await hook("say_completed", "say-2");
  await hook("gather_success", "key-1", "1");
  assert.equal(get().status, "active");
  await Promise.all([
    hook("gather_success", "key-2", "1"),
    hook("gather_success", "key-2", "1"),
  ]);
  assert.equal(get().outcome, "reattempt");
  assert.deepEqual(
    http.slice(1).map((x) => x.body.action_custom_param),
    ["say-0", "key-0", "say-1", "key-1", "say-2", "key-2", "close"],
  );
  assert.match(http[2].body.exoml, /Gather numDigits="1"/);
  if (hosted) {
    const r = await api.shipment(c.event.awb);
    assert.equal(r.next_attempt.slot, proposal.body.slot);
    assert.equal(r.next_attempt.date, proposal.body.date);
    assert.equal(
      r.timeline.filter((e) => e.event === "REATTEMPT_SCHEDULED").length,
      1,
    );
  } else assert.equal(writes.length, 1);
  await hook("say_completed", "close");
  assert.match(http.at(-1).body.exoml, /Hangup/);
  assert.equal(get().voice.hangAt, undefined);
}
test("one reminder, delayed Exotel call, ordered keypad confirmation and one courier action", (t) =>
  booking(t));
if (process.env.EXOTEL_TEST_TMS_KEY)
  test("Exotel callback contract through hosted courier write and read-back", (t) =>
    booking(t, true));
test("chat, takeover, STOP and an expired window cancel an armed call", async (t) => {
  for (const action of ["take", "reply", "STOP", "expiry"]) {
    const { dial, service, c, http, advance, get } = await fixture(t);
    await dial("arm");
    if (action !== "expiry")
      await service.change(
        c.scope,
        c.id,
        action === "take" ? "take" : "customer",
        action,
      );
    await advance(action === "expiry" ? 125000 : 61000);
    assert.equal(http.length, 0);
    assert.equal(get().destination, undefined);
  }
});
test("protected polling calls once on silence and the Hindi stop key opts out", async (t) => {
  const { advance, http, get, hook, digit, writes } = await fixture(t, {
    live: true,
    lang: "hi",
  });
  await advance(10000);
  assert.ok(get().reminded);
  await advance(10000);
  assert.equal(http.length, 1);
  await hook("leg_answered");
  assert.match(http.at(-1).body.exoml, /language="hi"/);
  await digit("9");
  assert.equal(writes[0][1], "opt_out");
  assert.equal(get().suppressed, true);
  await advance(86400000);
  assert.equal(http.filter((x) => x.body.contact_uri).length, 1);
});
test("Tamil prepaid confirmation and asynchronous callback recovery use the persisted queue", async (t) => {
  const { dial, service, store, http, hook, digit, get, writes, c } =
    await fixture(t, { reason: "COD_NOT_READY", lang: "ta" });
  await dial();
  service.processingVoice = true;
  assert.equal(await hook("leg_answered", null, null, {}, "", false), 200);
  assert.equal(store.pendingVoice().length, 1);
  const row = store.db.prepare("SELECT payload FROM voice_events").get();
  assert.ok(!row.payload.includes(c.id));
  service.processingVoice = false;
  await service.work();
  assert.match(http.at(-1).body.exoml, /language="ta"/);
  await digit("2");
  assert.equal(writes.length, 0);
  await digit("1");
  assert.equal(writes[0][1], "prepaid");
  assert.equal(get().outcome, "prepaid");
});
test("lost call acknowledgement, speech failure, keypad timeout and disconnect never trigger redial", async (t) => {
  for (const failure of [
    "dial",
    "say-0",
    "key-0",
    "gather_failed",
    "leg_terminated",
  ]) {
    const { dial, hook, http, advance, writes, get } = await fixture(t, {
      failure,
    });
    await dial();
    if (failure !== "dial") await hook("leg_answered");
    if (failure === "key-0" || failure === "gather_failed")
      await hook("say_completed", "say-0");
    if (failure === "gather_failed" || failure === "leg_terminated")
      await hook(failure, "key-0");
    await advance(300000);
    assert.equal(get().status, "human");
    assert.equal(writes.length, 0);
    assert.equal(http.filter((x) => x.body.contact_uri).length, 1);
  }
});

const flowSettings = { EXOTEL_FLOW_ID: "12345", EXOTEL_REGION: "singapore" };
async function openFlow(t, options = {}) {
  const f = await fixture(t, { extras: flowSettings, ...options });
  assert.equal(await f.dial("arm"), 202);
  await f.advance(60000);
  assert.equal(f.http.length, 1);
  const { url, body } = f.http[0];
  assert.equal(
    url,
    "https://api.exotel.com/v1/Accounts/testAccount/Calls/connect.json",
  );
  assert.equal(body.From, to);
  assert.equal(body.CallerId, "01100000000");
  assert.equal(
    body.Url,
    "http://my.exotel.com/testAccount/exoml/start_voice/12345",
  );
  assert.equal(body.To, undefined);
  assert.equal(body.StatusCallbackContentType, "application/json");
  const step = async (i, digit, extra = {}) => {
    const search = new URLSearchParams({
      CustomField: body.CustomField,
      CallSid: f.sid,
      flow_id: flowSettings.EXOTEL_FLOW_ID,
      ...(digit !== undefined ? { digits: '"' + digit + '"' } : {}),
      ...extra,
    });
    const r = await fetch(
      f.base + "/api/voice/exotel/flow/" + i + "?" + search,
    );
    if (!r.ok) return r.status;
    const payload = await r.json();
    const prompt = flowAudio(f.get());
    assert.deepEqual(payload.gather_prompt, {
      audio_url: env.VOICE_PUBLIC_URL + prompt.path,
    });
    assert.match(prompt.path, /^\/ivr\/(en|hi|ta)-[a-z]+-[a-f0-9]{12}\.wav$/);
    assert.equal(payload.max_input_digits, 1);
    assert.equal(
      payload.repeat_menu,
      f.get().voice.state === "connected" ? 1 : 0,
    );
    return prompt.text;
  };
  return { ...f, step, end: new URL(body.StatusCallback).pathname };
}
async function flowBooking(t, hosted = false) {
  const { step, get, http, writes, api, c, post, end, sid } = await openFlow(
    t,
    { hosted },
  );
  assert.match(await step(0), /automated Relay test call/);
  assert.match(await step(1, "1"), /Afternoon/);
  assert.match(await step(2, "2"), /Schedule delivery for .*Afternoon/);
  assert.equal(writes.length, 0);
  const replies = await Promise.all([step(3, "1"), step(3, "1")]);
  assert.ok(
    replies.some((r) => typeof r === "string" && r.includes("scheduled")),
  );
  assert.equal(get().outcome, "reattempt");
  assert.equal(http.length, 1);
  assert.equal(await post(end, { CallSid: sid, Status: "completed" }), 200);
  assert.equal(get().status, "resolved");
  if (hosted) {
    const r = await api.shipment(c.event.awb);
    assert.equal(r.next_attempt.slot, "afternoon");
    assert.equal(
      r.timeline.filter((e) => e.event === "REATTEMPT_SCHEDULED").length,
      1,
    );
  } else assert.equal(writes.length, 1);
}
test("Singapore Voice v1 dynamic Gather confirms once with duplicate callbacks", (t) =>
  flowBooking(t));
if (process.env.EXOTEL_TEST_TMS_KEY)
  test("Voice v1 Gather through hosted courier read-back", (t) =>
    flowBooking(t, true));
test("App Bazaar rejects malformed, forged, out-of-order and cross-call input", async (t) => {
  const { step, get, sid, post, end, writes } = await openFlow(t);
  assert.equal(await step(0, undefined, { CustomField: "bad" }), 403);
  assert.equal(await step(0, undefined, { flow_id: "321" }), 403);
  assert.equal(await step(0, undefined, { CallSid: "other" }), 409);
  assert.equal(await step(3, "1"), 409);
  await step(0);
  assert.equal(await step(1, "12"), 400);
  assert.equal(await step(2, "1"), 409);
  assert.equal(await post(end + "x", { CallSid: sid, Status: "failed" }), 403);
  assert.equal(await post(end, { CallSid: sid, Status: "no-answer" }), 200);
  assert.equal(await step(1, "1"), 409);
  assert.equal(get().status, "human");
  assert.equal(writes.length, 0);
});
test("App Bazaar never schedules after opt-out, a changed choice or takeover", async (t) => {
  for (const action of ["stop", "change", "takeover"]) {
    const { step, get, service, c, writes } = await openFlow(t);
    await step(0);
    await step(1, "1");
    await step(2, "2");
    if (action === "takeover") await service.change(c.scope, c.id, "take");
    const result = await step(
      3,
      action === "change" ? "2" : action === "stop" ? "9" : "1",
    );
    if (action === "stop") {
      assert.match(result, /opted out/);
      assert.equal(get().suppressed, true);
    } else {
      assert.equal(get().status, "human");
      assert.equal(writes.length, 0);
    }
    assert.equal(await step(3, "1"), 409);
  }
});
test("DNS failure before dialing does not consume a customer's daily reservation", async (t) => {
  const { get, store, dial, http } = await fixture(t, { failure: "dns" });
  assert.equal(await dial(), 409);
  assert.equal(get().status, "human");
  assert.equal(http.length, 0);
  assert.equal(
    store.db.prepare("SELECT COUNT(*) AS n FROM phone_routes").get().n,
    0,
  );
});

test("an unreachable public prompt blocks Voice v1 before dialing or reserving", async (t) => {
  const { dial, store, http, get } = await fixture(t, {
    extras: flowSettings,
    failure: "missing clip",
  });
  assert.equal(await dial(), 409);
  assert.equal(get().status, "human");
  assert.equal(http.length, 0);
  assert.equal(
    store.db.prepare("SELECT COUNT(*) AS n FROM phone_routes").get().n,
    0,
  );
});
