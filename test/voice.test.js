import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import twilio from "twilio";
import { Store } from "../server/store.js";
import { Service } from "../server/service.js";
import { phoneProvider } from "../server/phone.js";
import { createApp } from "../server/app.js";
import { voiceView } from "../agent/voice.js";
import { example } from "./shipments.js";
const to = "+12025550113";
const env = {
  VOICE_ENABLED: "true",
  TWILIO_ACCOUNT_SID: "AC" + "1".repeat(32),
  TWILIO_AUTH_TOKEN: "test-only",
  TWILIO_FROM: "+12025550114",
  VOICE_PUBLIC_URL: "https://relay.example.org",
  VOICE_CONSENTED_TO: to,
};
const sid = "CA" + "2".repeat(32);
async function fixture(
  t,
  {
    live = false,
    broken = false,
    reason = "CUSTOMER_NOT_REACHABLE",
    lang = "en",
    destination = to,
  } = {},
) {
  let now = Date.parse("2026-12-26T04:30:00Z");
  const dials = [],
    cancel = [],
    writes = [];
  const calls = (id) => ({ update: async () => cancel.push(id) });
  calls.create = async (options) => {
    dials.push(options);
    if (broken) throw Error("unknown");
    return { sid };
  };
  const phone = phoneProvider(env, { calls });
  const store = new Store(":memory:");
  t.after(() => store.close());
  const client = () => ({
    id: "fixture",
    check: async (pin) => pin === "400013",
    write: async (...args) => writes.push(args),
  });
  const service = new Service(store, {
    phone,
    client,
    clock: () => now,
    reminder: 100,
    handoff: 100,
  });
  const e = example(0, now, reason, lang);
  e.customer.phone = destination;
  const scope = live ? "live:tenant" : "desk:tester";
  const { id } = service.open(scope, e, "test");
  const get = () => store.get(id);
  const op = async (type, text) =>
    (await service.change(scope, id, type, text)).c;
  const advance = async (ms = 110) => {
    now += ms;
    await service.work();
    return get();
  };
  const input = (digit, seq = get().voice.seq) => op("voice", { digit, seq });
  return { service, advance, get, op, input, dials, writes, cancel };
}
test("silent customer gets a reminder, then one browser call, then desk if unanswered", async (t) => {
  const { advance, get, op, dials } = await fixture(t);
  assert.ok((await advance()).reminded);
  assert.equal((await advance()).voice.state, "ringing");
  await assert.rejects(op("call"), { status: 409 });
  await advance(65000);
  assert.equal(get().voice.state, "unanswered");
  assert.equal(get().status, "human");
  assert.equal(dials.length, 0);
});
test("browser keypad requires explicit confirmation and rejects stale replay", async (t) => {
  const { op, input, advance, get } = await fixture(t);
  await advance();
  await op("call");
  await op("voice", "answer");
  const a = await input("1");
  assert.equal(a.voice.date, "2026-12-28");
  const b = await input("3");
  assert.match(voiceView(b).prompt, /Evening/);
  assert.equal((await input("1", 1)).status, "active");
  await input("2");
  assert.equal(get().voice.stage, "menu");
  await input("1");
  await input("2");
  await input("1");
  assert.equal(get().outcome, "reattempt");
  await assert.rejects(input("1"), { status: 409 });
});
test("STOP, takeover, chat replies and declined calls terminate automation", async (t) => {
  for (const [action, value] of [
    ["customer", "STOP"],
    ["take"],
    ["customer", "Tomorrow afternoon"],
    ["voice", "end"],
  ]) {
    const { advance, op, get } = await fixture(t);
    await advance();
    await advance();
    await op(action, value);
    await advance(150000);
    assert.ok(get().voice.ended);
    assert.equal(
      get().timeline.filter((e) => e.label?.includes("ringing")).length,
      1,
    );
    if (value === "STOP") assert.ok(get().suppressed);
  }
});
test("opt-out via keypad commits once and never sends further outreach", async (t) => {
  const { advance, input, op, get } = await fixture(t, { lang: "ta" });
  await advance();
  await advance();
  await op("voice", "answer");
  assert.match(voiceView(get()).spoken, /வணக்கம்/);
  await input("9");
  const size = get().timeline.length;
  await op("customer", "Hi");
  await advance(999999);
  assert.equal(get().timeline.length, size);
  assert.equal(get().outcome, "opt_out");
});
test("phone provider is off without credentials and restricted to consented destinations", async (t) => {
  assert.equal(phoneProvider({}), null);
  assert.throws(() => phoneProvider({ ...env, VOICE_CONSENTED_TO: "" }));
  const { advance, dials, get } = await fixture(t, {
    live: true,
    destination: "+12025550116",
  });
  await advance();
  await advance();
  assert.equal(get().status, "human");
  assert.equal(dials.length, 0);
});
test("a network failure after dialing is not retried", async (t) => {
  const { advance, dials, get } = await fixture(t, {
    live: true,
    broken: true,
  });
  await advance();
  await advance();
  await advance(900000);
  assert.equal(dials.length, 1);
  assert.equal(get().status, "human");
});
test("signed phone callbacks bind to a call and a prompt, preserving one payment action", async (t) => {
  const { service, advance, get, dials, writes } = await fixture(t, {
    live: true,
    reason: "COD_NOT_READY",
    lang: "hi",
  });
  await advance();
  await advance();
  const server = createApp(service).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  assert.equal(dials.length, 1);
  const call = dials[0];
  assert.equal(call.record, false);
  const post = async (target, digit = "", bad = false, id = sid) => {
    const payload = {
      AccountSid: env.TWILIO_ACCOUNT_SID,
      CallSid: id,
      Digits: digit,
    };
    const sig = twilio.getExpectedTwilioSignature(
      env.TWILIO_AUTH_TOKEN,
      target,
      payload,
    );
    return fetch(
      "http://127.0.0.1:" + server.address().port + new URL(target).pathname,
      {
        method: "POST",
        headers: { "X-Twilio-Signature": bad ? "invalid" : sig },
        body: new URLSearchParams(payload),
      },
    );
  };
  assert.equal((await post(call.url, "", true)).status, 403);
  assert.doesNotMatch(
    await (await post(call.url, "", false, "wrong")).text(),
    /Gather/,
  );
  const menu = await (await post(call.url)).text();
  assert.match(menu, /Gather/);
  assert.match(menu, /hi-IN/);
  assert.doesNotMatch(menu, /202555/);
  const action = (n) => call.url.replace(/answer$/, String(n));
  assert.match(await (await post(action(0), "2")).text(), /प्रीपेड/);
  await post(action(0), "1");
  assert.equal(writes.length, 0);
  await Promise.all([post(action(1), "1"), post(action(1), "1")]);
  assert.equal(writes.length, 1);
  assert.equal(get().outcome, "prepaid");
  await post(call.statusCallback);
  assert.equal(get().status, "resolved");
});
test("STOP on chat cancels an already placed phone call", async (t) => {
  const { advance, op, cancel, get } = await fixture(t, { live: true });
  await advance();
  await advance();
  await op("customer", "STOP");
  assert.deepEqual(cancel, [sid]);
  assert.ok(get().suppressed);
});
test("two silent shipments share one daily dial and STOP cancels the ringing sibling", async (t) => {
  const { service, advance, dials, get, writes, cancel } = await fixture(t, {
    live: true,
  });
  await advance();
  await advance();
  const e = example(4, service.clock());
  e.customer.phone = to;
  const c = service.open("live:tenant", e, "test");
  await advance();
  await advance();
  assert.equal(dials.length, 1);
  assert.equal(service.store.get(c.id).status, "human");
  await service.change(c.scope, c.id, "customer", "STOP");
  assert.deepEqual(cancel, [sid]);
  assert.equal(get().suppressed, true);
  assert.equal(get().destination, undefined);
  assert.equal(get().voice.state, "cancelled by chat");
  assert.equal(writes.length, 1);
  await advance(86400000);
  assert.equal(dials.length, 1);
});
test("Indian national and international formatting share suppression across desk and evaluator", async (t) => {
  const { service, op } = await fixture(t, {
    live: true,
    destination: "9000012345",
  });
  await op("customer", "unsubscribe");
  const e = example(5, service.clock());
  e.customer.phone = "+91 90000-12345";
  assert.throws(() => service.open("eval:tenant", e, "test"), { status: 410 });
  assert.ok(service.open("eval:independent", e, "test"));
});
test("a signed but expired confirmation cannot schedule delivery", async (t) => {
  const { service, advance, get, writes } = await fixture(t, { live: true });
  await advance();
  await advance();
  const { id, voice } = get();
  const event = (input) => service.phoneEvent(id, voice.id, sid, input);
  await event("answer");
  await event({ seq: 0, digit: "1" });
  await event({ seq: 1, digit: "1" });
  assert.equal(get().voice.stage, "confirm");
  const old = service.clock();
  service.clock = () => old + 120001;
  await event({ seq: 2, digit: "1" });
  assert.equal(get().status, "human");
  assert.equal(writes.length, 0);
});
test("address issues return to chat without collecting details over voice", async (t) => {
  const { advance, op, input, get, writes } = await fixture(t, {
    reason: "ADDRESS_ISSUE",
  });
  await advance();
  await advance();
  await op("voice", "answer");
  await input("1");
  assert.equal(get().voice.state, "returned to chat");
  assert.equal(get().status, "active");
  assert.equal(writes.length, 0);
  await op("customer", "Flat 51, Park Road near School, 400013");
  assert.equal(get().draft.action, "address_update");
});
