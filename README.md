# Relay · Dellivery NDR Rescue

[![CI](https://github.com/anant1947x/dellivery-ndr-rescue/actions/workflows/ci.yml/badge.svg)](https://github.com/anant1947x/dellivery-ndr-rescue/actions/workflows/ci.yml)

**[Open the live desk](https://relay-ndr.52-172-238-6.sslip.io/)** · [Three-minute walkthrough](docs/walkthrough.md) · [Voice calls](docs/voice.md) · [Discovery](docs/discovery.md) · [Verification](docs/verification.md) · [Operations](docs/operations.md)

Relay helps a customer rescue a failed delivery before the courier sends it back. The agent reads a proposed change back in English, Hindi, Hinglish or Tamil. Only the customer's confirmation releases the write. The ops desk can interrupt the conversation, review what happened and take over.

![Relay inbox with a TMS assignment, customer chat and shipment timeline](docs/images/desk.png)

## Work a shipment

The [public desk](https://relay-ndr.52-172-238-6.sslip.io/) connects directly to the [Dellivery TMS sandbox](https://d2fx6o52qv8n2b.cloudfront.net/). The sandbox contains synthetic orders. Confirmations, PIN checks and opt-outs use the hosted API. Each browser gets a separate set of open NDRs, with up to one per failure reason to start. Metrics come from that browser’s cases. The header shows how many unassigned shipments remain across the tenant.

1. Choose **Next shipment → Unreachable → Open shipment**. In **Shipment details**, select **Check TMS status** to read the courier’s record.
2. Type `Kal subah` for tomorrow morning. If tomorrow is Sunday, use `Parso subah`. Change the slot with `Shaam`. Verify the new date and time before confirming.
3. Read the acknowledgement in **Timeline**, then check the TMS again. The courier response should show a single next attempt. The [CI retry test](test/tms.test.js) exercises a lost acknowledgement on every build.
4. Choose **Address issue** and send `Flat 8, Garden Road, near City Library, 56003`. Correct the PIN to `560038`. Or choose **COD not ready → Tamil** for a [native-script exchange](docs/images/tamil.png).
5. On an unanswered chat select **Browser call → Answer**. Choose a slot and confirm. Check the [voice read-back](docs/images/voice.png) and TMS result.
6. Use the arrow beside **Take over** to open the customer view in a second tab. An operator can take ownership and reply there. STOP blocks further outreach.

[Retry timeline from CI](docs/images/retry.png) · [Cost and recovery metrics](docs/images/insights.png)

**Switch tenant** connects a separate sandbox key and open AWB. This shows that tenant’s evaluator threads until disconnect, expiry after two hours or an app restart. Use **Open customer chat** to copy a single-conversation link for a second device. Disconnecting the tenant revokes its customer links. Never enter production credentials or real customer data.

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
  S -->|Silence after one reminder| V[Browser call or consented Azure call]
  V -->|Keypad and read-back| A
  S <--> O[Ops desk]
  S --> A[Local multilingual agent]
  A -->|Confirmed action| D[(SQLite timeline and pending write)]
  D --> W[Retry worker]
  W -->|Same idempotency key| T
  A -->|Serviceability check| T
```

- **Ingestion** · The public queue scans every five minutes. A protected desk polls every three minutes, follows the actual next page and deduplicates by tenant and NDR. A full rescan repairs gaps caused by changing pages. On-demand eval lookups query the supplied tenant directly.
- **Understanding** · A small local nearest-neighbour classifier compares character trigrams against hand-written intent examples. Script detection, safety rules, slot extraction, address parsing and explicit confirmation constrain actions. Low-confidence input redirects to delivery. See [understanding](agent/understand.js), [dialogue policy](agent/flow.js) and [brand rules](agent/brands.js).
- **Outbound voice** · The public desk supports spoken browser calls and keypad choices. The server also supports Azure Call Automation with Teams Phone, signed callbacks and a limit of one telephone attempt per consenting number in 24 hours. Telephone dialing is disabled on this deployment pending a licensed route. [Configuration and safety](docs/voice.md).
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

Open [localhost:3000](http://127.0.0.1:3000). Put a dedicated sandbox key in DESK_TMS_KEY in the ignored .env file for automatic assignment, or use **Connect TMS** to open an AWB with a sandbox key. Without a connection, the inbox stays empty. To run the browser suite locally, stop the app, run `node test/fixture-server.js`, then run `node scripts/browser-test.js && node scripts/journey-test.js` in another terminal. This test server uses a fault-injecting transport and is excluded from the Azure release. GitHub Actions runs Node tests and production builds on both supported versions and exercises desktop and mobile Chrome on Node 22.

For a persistent container, build with `docker build -t relay-ndr .` and run the following.

```sh
docker run --rm -p 127.0.0.1:3000:3000 -v relay-state:/app/data -e ENABLE_EVAL=true relay-ndr
```

| Setting | Effect |
| --- | --- |
| `ENABLE_EVAL=true` | Enable evaluator hooks |
| `DESK_TMS_KEY` | Dedicated disposable sandbox key for public, isolated assignments. Everyone who opens the site can modify their assigned sandbox records |
| `TMS_API_KEY` and `OPS_TOKEN` | Enable a protected polling desk instead of public assignments. Enter the operator token at sign-in |
| `DATA_DIR` and `STATE_SECRET` | Persistent storage path and stable secret. A private key file is generated if the secret is omitted |
| `REMINDER_MINUTES`, `HANDOFF_MINUTES` | Default 30 minutes each. Only customers with no response receive a reminder |
| `VOICE_PROVIDER=azure`, `VOICE_ENABLED` | Telephone dialing defaults to off. See [Azure setup](docs/voice.md) for the preflight check, operator command, consent and callbacks |
| `COST_PER_MESSAGE` | Assumed ₹0.60 outbound messaging cost |
| `HOST`, `PORT` | Defaults to 127.0.0.1 and 3000 outside Docker |

## Reproduce the pilot checks

The raw pack is intentionally excluded. Unzip the [provided v1.1 pack](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797841775583-dellivery_pack_v1.1.zip) into the ignored folder below.

```sh
unzip ~/Downloads/1797841775583-dellivery_pack_v1.1.zip -d .local/pack
npm run eval
node scripts/feed-check.js
```

The automated suite includes 106 tests, with 54 extra conversation scenarios and 24 voice tests. The inspected sample set matched **300/300** structured outcomes across four languages. The 2,000-event feed produced 2,000 unique conversations after two scans. Modeled messaging cost was **₹2.69 per recovery**. These are known-sample regression checks. The dashboard shows the current inbox's own metrics.

For a network test, set `SMOKE_KEY` privately to a fresh [TMS sandbox](https://d2fx6o52qv8n2b.cloudfront.net/) tenant key. `node scripts/feed-check.js --live` performs a read-only scan. `npm run smoke` creates and changes five disposable sandbox shipments. Set `BASE_URL` to the HTTPS deployment to exercise the hosted hooks. See [verification](docs/verification.md) for observed shipment states and caveats.

For two end-to-end checks with **new shipments** use a fresh disposable tenant per command. Each check creates and updates a shipment. Neither script calls a phone.

- `BASE_URL=https://your-trusted-host npm run verify:browser` opens two independent Chrome profiles, passes the case between the operator and customer, changes a proposed slot, reloads and checks the courier directly. The operator supplies the tenant key to the selected host.
- `npm run verify:polling` launches the protected service on loopback, polls the hosted TMS, waits for the automatic reminder and handoff, then restarts the service before confirmation. It uses temporary encrypted storage and shortened timers.
