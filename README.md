# Relay · Dellivery NDR Rescue

[![CI](https://github.com/anant1947x/dellivery-ndr-rescue/actions/workflows/ci.yml/badge.svg)](https://github.com/anant1947x/dellivery-ndr-rescue/actions/workflows/ci.yml)

**[Open the live desk](https://relay-ndr.52-172-238-6.sslip.io/)** · [Three-minute walkthrough](docs/walkthrough.md) · [Voice calls](docs/voice.md) · [Discovery](docs/discovery.md) · [Verification](docs/verification.md) · [Operations](docs/operations.md)

Relay helps a customer rescue a failed delivery before the courier sends it back. The agent reads a proposed change back in English, Hindi, Hinglish or Tamil. Only the customer's confirmation releases the write. The ops desk can interrupt the conversation, review what happened and take over.

![Relay dashboard with a pending evening re-attempt, chat and shipment timeline](docs/images/desk.png)

## The demo worth trying

1. Choose **New simulation → Unreachable**. Enable **Simulate a lost write response**.
2. Type `Kal subah` for tomorrow morning. If tomorrow is Sunday, use `Parso subah`. Change the slot with `Shaam`. Verify the new date and time, then confirm.
3. The mock courier accepts the first update and loses the reply. Watch **2 attempts · 1 courier update** appear in the shipment history. Both attempts ran through the same transport client.
4. Try **Address issue** with `Flat 8, Garden Road, near City Library, 56003` and correct the PIN to `560038`. Or choose **COD not ready → Tamil** for a [native-script exchange](docs/images/tamil.png).
5. For an unanswered chat, choose **Voice demo → Start voice demo → Answer**. Select another attempt, change a time, then confirm. Watch the read-back and TMS response in the timeline. [See the voice menu](docs/images/voice.png).
6. To bypass the optional call, use **Skip to reminder** then **Skip to handoff** on a fresh conversation. Open the customer view with the arrow beside **Take over**. The operator and customer can chat in separate tabs. STOP disables further outreach.

[View the retry timeline](docs/images/retry.png) · [View cost and recovery metrics](docs/images/insights.png)

**Demo mode** has isolated synthetic cases and simulated writes. It accepts six-digit PINs except 999999 and 123456. **Connect sandbox** opens a real sandbox shipment using a disposable test key and open AWB. This switches the desk to conversations for that tenant, including evaluator threads. Confirmations and opt-outs now change the hosted TMS. Access expires after two hours, on disconnect or on an app restart. Never enter production credentials or real customer data.

## Evaluator

Base URL is [https://relay-ndr.52-172-238-6.sslip.io](https://relay-ndr.52-172-238-6.sslip.io). Both hooks are enabled on the Azure deployment. They are off by default locally. Use JSON with `Content-Type: application/json`.

| POST | Body | Response |
| --- | --- | --- |
| `/api/eval/conversations` | `{"awb":"DLV…","tms_api_key":"…"}` | `{"conversation_id":"…","messages":[{"text":"…"}]}` |
| `/api/eval/conversations/{id}/messages` | `{"text":"कल शाम"}` | `{"messages":[{"text":"…"}]}` |

The second call waits for the agent and any immediate write attempts. A suppressed shipment returns an empty message list. An already suppressed phone on a different incident can return HTTP 410. Keep conversation IDs private. Use a fresh tenant for each smoke run. The hosted sandbox reuses a phone number for generated NDRs, so a previous STOP can also block new shipments.

## Architecture

```mermaid
flowchart LR
  T[Hosted TMS] -->|Open NDR pages or AWB| S[Orchestrator]
  S <--> C[Customer chat]
  S -->|Silence after one reminder| V[Browser call or consented Twilio call]
  V -->|Keypad and read-back| A
  S <--> O[Ops desk]
  S --> A[Local multilingual agent]
  A -->|Confirmed action| D[(SQLite timeline and pending write)]
  D --> W[Retry worker]
  W -->|Same idempotency key| T
  A -->|Serviceability check| T
```

- **Ingestion** · A configured desk polls every three minutes, follows the actual next page and deduplicates by tenant and NDR. A full rescan repairs gaps caused by changing pages. On-demand eval lookups query the supplied tenant directly.
- **Understanding** · A small local nearest-neighbour classifier compares character trigrams against hand-written intent examples. Script detection, safety rules, slot extraction, address parsing and explicit confirmation constrain actions. Low-confidence input redirects to delivery. See [understanding](agent/understand.js), [dialogue policy](agent/flow.js) and [brand rules](agent/brands.js).
- **Outbound voice** · The public desk runs an interactive browser call with spoken prompts and keypad choices. Private polling deployments support consented Twilio calls with signed callbacks. The live phone provider is off on the public desk. [Configuration and safety](docs/voice.md).
- **Write safety** · Turns are serialised per contact. The encrypted row stores the confirmed body and a stable key before the first POST. A restart can resume that operation. Network failures and 5xx responses back off with jitter. HTTP 429 respects Retry-After. A rolling quota covers reads, writes and retries. An unverified write goes to review, with no success promise.
- **Privacy** · No third-party LLM calls or customer prompts. The service derives a tenant-specific suppression identifier. Only an approved phone destination is retained for dialing, encrypted while waiting. AES-256-GCM protects private payloads, including sandbox keys. Request bodies and conversation content stay out of logs. Operator messages are screened for prohibited terms. Keep the encryption key with protected backups.
- **Limits** · Single-process pilot with a local database. Real WhatsApp delivery, free-form speech recognition, production identity and billing integration are outside the pilot. Free-form language can be misunderstood. Ambiguous changes need a human. An acknowledged delivery action is a proxy until delivery scans arrive.

## Run it

Use Node 22.16+ or Node 24.

```sh
npm ci
npm test
npm run build
ENABLE_EVAL=true npm start
```

Open [localhost:3000](http://127.0.0.1:3000). No API key is needed for demo mode. To run the browser suite with Chrome installed, start the server and run `node scripts/browser-test.js && node scripts/journey-test.js` in a second shell. GitHub Actions runs Node tests and production builds on both supported versions and exercises desktop and mobile Chrome on Node 22.

For a persistent container, build with `docker build -t relay-ndr .` and run the following.

```sh
docker run --rm -p 127.0.0.1:3000:3000 -v relay-state:/app/data -e ENABLE_EVAL=true relay-ndr
```

| Setting | Effect |
| --- | --- |
| `ENABLE_EVAL=true` | Enable evaluator hooks and optional sandbox connection in the demo |
| `TMS_API_KEY` and `OPS_TOKEN` | Replace the demo inbox with a protected polling desk. Enter the operator token at sign-in |
| `DATA_DIR` and `STATE_SECRET` | Persistent storage path and stable secret. A private key file is generated if the secret is omitted |
| `REMINDER_MINUTES`, `HANDOFF_MINUTES` | Default 30 minutes each. Only customers with no response receive a reminder |
| `VOICE_ENABLED` | Off by default. See [telephone setup](docs/voice.md) for Twilio, consent and callbacks |
| `COST_PER_MESSAGE` | Assumed ₹0.60 outbound messaging cost |
| `HOST`, `PORT` | Defaults to 127.0.0.1 and 3000 outside Docker |

## Reproduce the pilot checks

The raw pack is intentionally excluded. Unzip the [provided v1.1 pack](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797841775583-dellivery_pack_v1.1.zip) into the ignored folder below.

```sh
unzip ~/Downloads/1797841775583-dellivery_pack_v1.1.zip -d .local/pack
npm run eval
node scripts/feed-check.js
```

The automated suite includes 88 tests, with 54 extra conversation scenarios and 12 voice tests. The inspected sample set matched **300/300** structured outcomes across four languages. The 2,000-event feed produced 2,000 unique conversations after two scans. Modeled messaging cost was **₹2.69 per recovery**. These are known-sample regression checks. The dashboard shows the current inbox's own metrics.

For a network test, set `SMOKE_KEY` privately to a fresh [TMS sandbox](https://d2fx6o52qv8n2b.cloudfront.net/) tenant key. `node scripts/feed-check.js --live` performs a read-only scan. `npm run smoke` creates and changes five disposable sandbox shipments. Set `BASE_URL` to the HTTPS deployment to exercise the hosted hooks. See [verification](docs/verification.md) for observed shipment states and caveats.
