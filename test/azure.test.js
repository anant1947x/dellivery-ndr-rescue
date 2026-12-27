import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { generateKeyPair, SignJWT } from "jose";
import { CallAutomationClient } from "@azure/communication-call-automation";
import { azureProvider, issuer } from "../server/azure-voice.js";
import { voiceOps } from "../server/voice-ops.js";
import { phoneProvider } from "../server/phone.js";
import { Service } from "../server/service.js";
import { Store } from "../server/store.js";
import { createApp } from "../server/app.js";
import { Tms } from "../server/tms.js";
import { example } from "./shipments.js";

const team = randomUUID(),
  token = randomUUID(),
  destination = "+919000000001";
const env = {
  VOICE_PROVIDER: "azure",
  VOICE_ENABLED: "true",
  VOICE_PUBLIC_URL: "https://relay.example.org",
  AZURE_ACS_RESOURCE_ID: randomUUID(),
  AZURE_TEAMS_RESOURCE_ACCOUNT_ID: team,
  AZURE_ACS_CONNECTION_STRING:
    "endpoint=https://relay-test.communication.azure.com/;accesskey=ZmFrZQ==",
  AZURE_SPEECH_ENDPOINT: "https://relay-test.cognitiveservices.azure.com",
  VOICE_CONSENTED_TO: destination,
};
const { privateKey, publicKey } = await generateKeyPair("RS256");
const sign = (aud = env.AZURE_ACS_RESOURCE_ID, exp = "3m") =>
  new SignJWT({})
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(issuer)
    .setAudience(aud)
    .setExpirationTime(exp)
    .sign(privateKey);
const signed = await sign();
async function fixture(
  t,
  {
    lang = "en",
    reason = "CUSTOMER_NOT_REACHABLE",
    failure,
    hosted = false,
    live = false,
  } = {},
) {
  const http = [],
    writes = [];
  let now = Date.now();
  const sid = randomUUID();
  // Use the official SDK's real serializers and request pipeline. Only the final
  // HTTP transport is replaced, so these tests cannot send a telephone call.
  const client = new CallAutomationClient(env.AZURE_ACS_CONNECTION_STRING, {
    retryOptions: { maxRetries: 0 },
    httpClient: {
      async sendRequest(request) {
        const path = new URL(request.url).pathname;
        const op = path.endsWith("/callConnections")
          ? "create"
          : path.split(":").pop();
        const body = request.body ? JSON.parse(request.body) : {};
        http.push({ op, body });
        if (failure === op) throw Error("unverified response");
        return {
          request,
          status: op === "create" ? 201 : op === "terminate" ? 204 : 202,
          headers: request.headers,
          bodyAsText:
            op === "create" ? JSON.stringify({ callConnectionId: sid }) : "",
        };
      },
    },
  });
  const phone = phoneProvider(env, { client, keySet: publicKey });
  const store = new Store(":memory:");
  const key = hosted ? process.env.AZURE_TEST_TMS_KEY : "fixture-key";
  const api = hosted
    ? new Tms(key)
    : { id: "fixture", write: async (...args) => writes.push(args) };
  const service = new Service(store, {
    phone,
    client: () => api,
    clock: () => now,
    reminder: 10,
    handoff: 10,
  });
  const scope = (live ? "live:" : "desk:") + api.id + (live ? "" : ":browser");
  let event = example(1, now, reason, lang);
  if (hosted) {
    const created = await api.request(
      "/sandbox/ndr",
      { reason_code: reason, language: lang, customer_name: "Relay QA" },
      randomUUID(),
    );
    event = await api.lookup(
      created.awb ?? created.data?.awb ?? created.ndr?.awb,
    );
  }
  if (live) event.customer.phone = destination;
  const c = service.open(scope, event, key);
  const server = createApp(service, {
    queue: { tenant: api.id },
    pilotToken: token,
    pilotTo: destination,
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    store.close();
  });
  const url = "http://127.0.0.1:" + server.address().port;
  const get = () => store.get(c.id);
  const post = async (path, body, bearer, type = "application/json") =>
    fetch(url + path, {
      method: "POST",
      headers: { "Content-Type": type, Authorization: "Bearer " + bearer },
      body: JSON.stringify(body),
    });
  const dial = (auth = token, extra = {}) =>
    post("/api/voice/pilot", { conversation_id: c.id, ...extra }, auth);
  const eventPost = async (name, data = {}, auth = signed) => {
    const path = new URL(http[0].body.callbackUri).pathname;
    const response = await post(
      path,
      [
        {
          id: randomUUID(),
          type: "Microsoft.Communication." + name,
          data: { callConnectionId: sid, ...data },
        },
      ],
      auth,
      "application/cloudevents-batch+json",
    );
    return response.status;
  };
  const digit = (tone, seq = get().voice.seq) =>
    eventPost("RecognizeCompleted", {
      operationContext: "key-" + get().voice.id + "-" + seq,
      dtmfResult: { tones: [tone] },
    });
  const advance = async (ms) => {
    now += ms;
    await service.work();
  };
  return {
    dial,
    eventPost,
    digit,
    get,
    service,
    api,
    advance,
    writes,
    http,
    c,
    store,
  };
}

test("Azure routing requires a Teams resource, speech and a consented Indian mobile", () => {
  assert.equal(
    phoneProvider({ VOICE_ENABLED: "false", VOICE_PROVIDER: "azure" }),
    null,
  );
  for (const key of [
    "AZURE_TEAMS_RESOURCE_ACCOUNT_ID",
    "AZURE_SPEECH_ENDPOINT",
    "AZURE_ACS_RESOURCE_ID",
    "VOICE_PUBLIC_URL",
    "VOICE_CONSENTED_TO",
    "AZURE_ACS_CONNECTION_STRING",
  ])
    assert.throws(() => azureProvider({ ...env, [key]: "" }));
  assert.throws(() =>
    azureProvider({ ...env, VOICE_CONSENTED_TO: "+12025550115" }),
  );
  assert.throws(() =>
    azureProvider({ ...env, VOICE_PUBLIC_URL: "http://relay.example.org" }),
  );
});

test("operator-only pilot excludes public numbers, duplicated dials and invalid callbacks", async (t) => {
  const { dial, eventPost, http, get } = await fixture(t);
  assert.equal((await dial("bad")).status, 403);
  assert.equal((await dial(token, { to: destination })).status, 400);
  assert.equal(http.length, 0);
  assert.equal((await dial()).status, 202);
  assert.equal((await dial()).status, 409);
  assert.equal(http.length, 1);
  const body = http[0].body;
  assert.equal(body.teamsAppSource.appId, team);
  assert.equal(body.targets[0].phoneNumber.value, destination);
  assert.equal(
    body.callIntelligenceOptions.cognitiveServicesEndpoint,
    env.AZURE_SPEECH_ENDPOINT,
  );
  assert.ok(!body.callbackUri.includes(destination));
  for (const auth of [
    "bad",
    await sign("wrong"),
    await sign(env.AZURE_ACS_RESOURCE_ID, "-30s"),
  ])
    assert.equal(await eventPost("CallConnected", {}, auth), 403);
  await eventPost("CallConnected", { callConnectionId: "another-leg" });
  assert.equal(get().voice.state, "ringing");
  assert.equal(http.length, 1);
});

async function booking(t, hosted = false) {
  const { dial, eventPost, digit, http, get, writes, api, c } = await fixture(
    t,
    { hosted },
  );
  assert.equal((await dial()).status, 202);
  assert.equal(await eventPost("CallConnected"), 200);
  await eventPost("CallConnected");
  assert.equal(http.length, 2);
  assert.equal(http[1].op, "recognize");
  assert.equal(http[1].body.recognizeOptions.dtmfOptions.maxTonesToCollect, 1);
  assert.equal(http[1].body.playPrompt.text.voiceName, "en-IN-NeerjaNeural");
  await digit("one");
  await digit("two");
  const proposal = get().voice.proposal;
  assert.equal(proposal.body.slot, "afternoon");
  await digit("one", 0);
  assert.equal(get().status, "active");
  assert.equal(writes.length, 0);
  await Promise.all([digit("one", 2), digit("one", 2)]);
  assert.equal(get().outcome, "reattempt");
  assert.equal(get().destination, undefined);
  assert.deepEqual(
    http.map((x) => x.op),
    ["create", "recognize", "recognize", "recognize", "play"],
  );
  for (const { body } of http.slice(1))
    assert.ok(
      !JSON.stringify(body.playPrompt || body.playSources).includes(
        destination,
      ),
    );
  if (hosted) {
    const courier = await api.shipment(c.event.awb);
    assert.equal(courier.next_attempt.slot, proposal.body.slot);
    assert.equal(courier.next_attempt.date, proposal.body.date);
    assert.equal(
      courier.timeline.filter((x) => x.event === "REATTEMPT_SCHEDULED").length,
      1,
    );
  } else assert.equal(writes.length, 1);
  await eventPost("PlayCompleted", {
    operationContext: "close-" + get().voice.id,
  });
  assert.equal(http.at(-1).op, "terminate");
  assert.equal(get().voice.hangAt, undefined);
}
test("Azure SDK, authenticated events, confirmation, one TMS write and hang-up", (t) =>
  booking(t));
if (process.env.AZURE_TEST_TMS_KEY)
  test("Hosted TMS read-back after Azure SDK call flow with isolated carrier", (t) =>
    booking(t, true));

test("Tamil payment uses a separate confirmation and a closing timeout", async (t) => {
  const { dial, eventPost, digit, http, get, writes, advance } = await fixture(
    t,
    { lang: "ta", reason: "COD_NOT_READY" },
  );
  await dial();
  await eventPost("CallConnected");
  assert.equal(http[1].body.playPrompt.text.voiceName, "ta-IN-PallaviNeural");
  await digit("two");
  assert.equal(writes.length, 0);
  await digit("one");
  assert.equal(get().outcome, "prepaid");
  await advance(16000);
  assert.equal(http.at(-1).op, "terminate");
});
test("Hindi keypad STOP blocks later calls to the same destination across incidents", async (t) => {
  const { dial, eventPost, digit, http, get, writes, advance, service, c } =
    await fixture(t, { lang: "hi" });
  await dial();
  await eventPost("CallConnected");
  assert.equal(http[1].body.playPrompt.text.voiceName, "hi-IN-SwaraNeural");
  await digit("nine");
  assert.equal(get().suppressed, true);
  assert.equal(writes[0][1], "opt_out");
  await advance(86400001);
  const other = service.open(c.scope, example(2, Date.now()), c.key);
  await assert.rejects(service.pilot(other.id, destination, "fixture"), {
    status: 409,
  });
  assert.equal(http.filter((x) => x.op === "create").length, 1);
});
test("a silent polling contact gets exactly one reminder then one call, cancelled on takeover", async (t) => {
  const { http, advance, get, service, c } = await fixture(t, { live: true });
  await advance(11);
  assert.ok(get().reminded);
  assert.equal(http.length, 0);
  await advance(11);
  assert.equal(http.length, 1);
  await service.change(c.scope, c.id, "take");
  assert.equal(get().destination, undefined);
  assert.equal(http.at(-1).op, "terminate");
  await advance(200000);
  assert.equal(http.length, 2);
});
test("speech failure or a lost dial acknowledgement never triggers a second dial", async (t) => {
  for (const failure of ["recognize", "create"]) {
    const { dial, eventPost, http, advance, get } = await fixture(t, {
      failure,
    });
    await dial();
    if (failure === "recognize") await eventPost("CallConnected");
    await advance(300000);
    assert.equal(get().status, "human");
    assert.equal(http.filter((x) => x.op === "create").length, 1);
    assert.equal(get().destination, undefined);
  }
});
test("no input and carrier disconnect go to a human without a courier mutation", async (t) => {
  for (const name of [
    "RecognizeFailed",
    "CallDisconnected",
    "CreateCallFailed",
  ]) {
    const { dial, eventPost, get, writes } = await fixture(t);
    await dial();
    if (name === "RecognizeFailed") await eventPost("CallConnected");
    await eventPost(name, { operationContext: "key-" + get().voice.id + "-0" });
    assert.equal(get().status, "human");
    assert.equal(writes.length, 0);
  }
});

test("chat before reminder removes the dial target and prevents a later phone call", async (t) => {
  const { service, c, get, advance, http } = await fixture(t, { live: true });
  assert.equal(get().destination, destination);
  await service.change(c.scope, c.id, "customer", "Tomorrow evening please");
  await advance(86400001);
  assert.equal(get().destination, undefined);
  assert.equal(http.length, 0);
});

test("operator check and missing confirmation never submit a call or print secrets", async () => {
  const log = [],
    calls = [];
  const request = async (url, options) => {
    calls.push({ url, options });
    return Response.json(
      url.endsWith("/keys")
        ? { keys: [{ kty: "RSA", kid: "id", n: "n", e: "e" }] }
        : { issuer, jwks_uri: issuer + "/calling/keys" },
    );
  };
  const config = {
    ...env,
    DESK_TMS_KEY: "secret-desk-key",
    VOICE_PILOT_TOKEN: token,
    VOICE_TEST_TO: destination,
  };
  const run = (args, settings = config) =>
    voiceOps(args, settings, request, (line) => log.push(line));
  assert.equal(await run(["check"]), 0);
  assert.equal(await run(["call", randomUUID()]), 2);
  assert.equal(await run(["call", destination, "--confirm-call"]), 2);
  assert.equal(
    await run(["call", randomUUID(), "--confirm-call"], {
      ...config,
      VOICE_ENABLED: "false",
    }),
    1,
  );
  assert.equal(calls.length, 4);
  assert.ok(
    calls.every(
      ({ url, options }) =>
        url.startsWith(issuer + "/") && !options.method && !options.headers,
    ),
  );
  for (const secret of [
    token,
    destination,
    config.DESK_TMS_KEY,
    config.AZURE_ACS_CONNECTION_STRING,
  ])
    assert.ok(!log.join(" ").includes(secret));
});

test("the operator command runs through the deployed current directory symlink", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "relay-voice-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const current = join(dir, "current");
  symlinkSync(resolve(import.meta.dirname, ".."), current, "junction");
  const result = spawnSync(
    process.execPath,
    [join(current, "server", "voice-ops.js"), "call"],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 2);
  assert.match(result.stdout, /Nothing sent/);
});

test("operator command sends only a UUID, never redirects or retries a lost response", async () => {
  const id = randomUUID();
  const calls = [];
  const request = async (url, options) => {
    if (options.method === "POST") {
      calls.push({ url, options });
      throw Error("response lost");
    }
    return Response.json(
      url.endsWith("/keys")
        ? { keys: [{ kty: "RSA", kid: "id", n: "n", e: "e" }] }
        : { issuer, jwks_uri: issuer + "/calling/keys" },
    );
  };
  assert.equal(
    await voiceOps(
      ["call", id, "--confirm-call"],
      {
        ...env,
        DESK_TMS_KEY: "fixture",
        VOICE_PILOT_TOKEN: token,
        VOICE_TEST_TO: destination,
      },
      request,
      () => {},
    ),
    1,
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, env.VOICE_PUBLIC_URL + "/api/voice/pilot");
  assert.equal(calls[0].options.redirect, "error");
  assert.deepEqual(JSON.parse(calls[0].options.body), { conversation_id: id });
});
