# Relay · Dellivery NDR Rescue

[![CI](https://github.com/anant1947x/dellivery-ndr-rescue/actions/workflows/ci.yml/badge.svg)](https://github.com/anant1947x/dellivery-ndr-rescue/actions/workflows/ci.yml)
[![Hosted acceptance](https://github.com/anant1947x/dellivery-ndr-rescue/actions/workflows/hosted.yml/badge.svg)](https://github.com/anant1947x/dellivery-ndr-rescue/actions/workflows/hosted.yml)

**Live on Azure** · [https://relay-ndr.centralindia.cloudapp.azure.com/](https://relay-ndr.centralindia.cloudapp.azure.com/)

[Three-minute walkthrough](docs/walkthrough.md) · [Screenshots](#screenshots) · [Evaluator API](#evaluator) · [Discovery](docs/discovery.md) · [Verification](docs/verification.md) · [Operations](docs/operations.md)

When a delivery fails, Relay opens a WhatsApp-style conversation in English, Hindi, Hinglish or Tamil. A customer can change the delivery slot, correct an address or request a prepaid link. Relay reads back the proposed change, waits for confirmation and writes it to the transport management system (TMS). Operators can take over at any point.

## Screenshots

**A customer changes their mind.** The customer first asks for tomorrow morning, then switches to evening. The desk shows the confirmed slot, the courier’s response and the timeline side by side.

[![Relay desk with a revised evening booking, the TMS receipt and the sequence of confirmation and write events](docs/images/booking-verified.png)](docs/images/booking-verified.png)

### On the customer’s phone

| English · Change a slot | Hindi · Schedule a morning delivery | Tamil · Request a prepaid link |
| :---: | :---: | :---: |
| [![Customer changes the proposed morning slot to evening before confirming](docs/images/customer-change.png)](docs/images/customer-change.png) | [![Customer requests कल सुबह and receives a dated confirmation request in Hindi](docs/images/customer-hindi.png)](docs/images/customer-hindi.png) | [![Customer asks to pay online and receives a Tamil confirmation request before COD changes](docs/images/customer-tamil.png)](docs/images/customer-tamil.png) |

### When the customer goes quiet

After one unanswered reminder, the public desk offers a spoken browser call. The customer can choose a slot, ask for a person or opt out. Telephone dialing is disabled on the public site. [Voice setup](docs/voice.md) · [Exotel trial results](docs/verification.md#exotel) · [Mobile keypad](docs/images/voice-mobile.png)

| Browser call · Confirm an afternoon slot | Insights · Compare outcomes by reason and language |
| :---: | :---: |
| [![Browser call with an afternoon read-back, confirmation, help and opt-out choices](docs/images/voice.png)](docs/images/voice.png) | [![Insights with two recoveries, message costs and breakdowns by failure reason and language](docs/images/metrics.png)](docs/images/metrics.png) |

These screenshots come from the Azure deployment using synthetic orders in the hosted TMS sandbox. Select any image to enlarge it. Resolution time starts at the original failed attempt, so historical orders can add days. The rescue rate counts confirmed recovery actions among resolved cases. Final delivery requires a subsequent courier scan.

## Work a shipment

The [public desk](https://relay-ndr.centralindia.cloudapp.azure.com/) connects directly to the [Dellivery TMS sandbox](https://d2fx6o52qv8n2b.cloudfront.net/). The sandbox contains synthetic orders. Confirmations, PIN checks and opt-outs use the hosted API. Each browser gets a separate set of open NDRs, with up to one per failure reason to start. Metrics come from that browser’s cases. The header shows how many unassigned shipments remain across the tenant.

1. Choose **Next shipment → Unreachable → Open shipment**. In **Shipment details**, select **Check TMS status** to read the courier’s record.
2. Type `Kal subah` for tomorrow morning. If tomorrow is Sunday, use `Parso subah`. Change the slot with `Shaam`. Verify the new date and time before confirming.
3. Read the acknowledgement in **Timeline**, then choose **Refresh TMS status**. The courier response should show a single next attempt. The [CI retry test](test/tms.test.js) exercises a lost acknowledgement on every build. [See the retry timeline](docs/images/retry.png).
4. Choose **Address issue** and send `Flat 8, Garden Road, near City Library, 56003`. Correct the PIN to `560038`. Or choose **COD not ready → Tamil** for a [native-script exchange](docs/images/tamil.png).
5. On an unanswered chat select **Browser call → Answer**. Choose a slot and confirm. Check the [voice read-back](docs/images/voice.png) and TMS result.
6. Use the arrow beside **Take over** to open the customer view in a second tab. An operator can take ownership and reply there. STOP blocks further outreach.

**Switch tenant** connects a separate sandbox key and open AWB. This shows that tenant’s evaluator threads until disconnect, expiry after two hours or an app restart. Use **Open customer chat** to copy a single-conversation link for a second device. Disconnecting the tenant revokes its customer links. Never enter production credentials or real customer data.

## Azure deployment

The desk, customer chat and evaluator API share one HTTPS origin. [Check service health](https://relay-ndr.centralindia.cloudapp.azure.com/health) or inspect the [Nginx configuration](deploy/relay-ndr.nginx).

Relay runs on a shared Azure VM in Central India. Its [Azure DNS label](https://learn.microsoft.com/en-us/azure/virtual-network/ip-services/public-ip-addresses) points to a dedicated static public IPv4 address on a secondary network configuration. [Nginx selects the site by hostname](https://nginx.org/en/docs/http/request_processing.html) and forwards requests to Relay on loopback. Certbot renews the HTTPS certificate.

## Evaluator

Base URL is [https://relay-ndr.centralindia.cloudapp.azure.com](https://relay-ndr.centralindia.cloudapp.azure.com). Both hooks are enabled on the Azure deployment. They are off by default locally. Use JSON with `Content-Type: application/json`.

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
  S -->|Silence after one reminder| V[Browser call or consented phone call]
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
- **Outbound voice** · The public desk supports spoken browser calls and keypad choices. The server supports Exotel Voice v1, Exotel Legs v2 and Azure Call Automation with Teams Phone. A durable reservation limits dialing to one attempt per consenting number in 24 hours. Telephone dialing defaults to off. [Configuration and safety](docs/voice.md).
- **Write safety** · Turns are serialised per contact. The encrypted row stores the confirmed body and a stable key before the first POST. A restart can resume that operation. Network failures and 5xx responses back off with jitter. HTTP 429 respects Retry-After. A rolling quota covers reads, writes and retries. An unverified write goes to review, with no success promise.
- **Privacy** · No third-party LLM calls or customer prompts. The service derives a tenant-specific suppression identifier. Only an approved phone destination is retained for dialing, encrypted while waiting. AES-256-GCM protects private payloads, including sandbox keys. Request bodies and conversation content stay out of logs. Operator messages are screened for prohibited terms. Keep the encryption key with protected backups.
- **Limits** · Single-process pilot with a local database. Real WhatsApp delivery, free-form speech recognition, production identity and billing integration are outside the pilot. Free-form language can be misunderstood. Ambiguous changes need a human. An acknowledged delivery action is a proxy until delivery scans arrive.

## AI usage during development

I chose the deployment architecture and directed the rollout on my existing Azure VM. I selected Exotel for outbound calls, set up the trial account and manually tested the call on my verified phone.

I used OpenAI Codex to help structure and write the application code, debug failures and build automated tests.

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
| `VOICE_PROVIDER`, `VOICE_ENABLED` | Telephone dialing defaults to off. See [Exotel and Azure setup](docs/voice.md) for the preflight check, operator command, consent and callbacks |
| `COST_PER_MESSAGE` | Assumed ₹0.60 outbound messaging cost |
| `HOST`, `PORT` | Defaults to 127.0.0.1 and 3000 outside Docker |

## Reproduce the pilot checks

The raw pack is intentionally excluded. Unzip the [provided v1.1 pack](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797841775583-dellivery_pack_v1.1.zip) into the ignored folder below.

```sh
unzip ~/Downloads/1797841775583-dellivery_pack_v1.1.zip -d .local/pack
npm run eval
node scripts/feed-check.js
```

The automated suite includes 119 tests, with 54 extra conversation scenarios and 37 voice tests. The inspected sample set matched **300/300** structured outcomes across four languages. The 2,000-event feed produced 2,000 unique conversations after two scans. Modeled messaging cost was **₹2.69 per recovery**. These are known-sample regression checks. The dashboard shows the current inbox's own metrics.

For a network test, set `SMOKE_KEY` privately to a fresh [TMS sandbox](https://d2fx6o52qv8n2b.cloudfront.net/) tenant key. `node scripts/feed-check.js --live` performs a read-only scan. `npm run smoke` creates and changes five disposable sandbox shipments. Set `BASE_URL` to the HTTPS deployment to exercise the hosted hooks. See [verification](docs/verification.md) for observed shipment states and caveats.

For two end-to-end checks with **new shipments** use a fresh disposable tenant per command. Each check creates and updates a shipment. Neither script calls a phone.

- `BASE_URL=https://your-trusted-host npm run verify:browser` opens two independent Chrome profiles, passes the case between the operator and customer, changes a proposed slot, reloads and checks the courier directly. The operator supplies the tenant key to the selected host.
- `npm run verify:polling` launches the protected service on loopback, polls the hosted TMS, waits for the automatic reminder and handoff, then restarts the service before confirmation. It uses temporary encrypted storage and shortened timers.
