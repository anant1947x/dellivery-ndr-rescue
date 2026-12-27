# Pilot verification · 27 December 2026

## Offline dialogues

The harness runs the same conversation state machine as the server. It uses a Monday IST anchor so relative delivery dates in the supplied examples are valid. Sunday and stale dates have separate tests. No prompt, network request or external inference service is involved. The supplied cases were inspected during development. This is regression coverage on a known set, with no claim of unseen-language accuracy.

| Expected behaviour | Passed | Checks |
| --- | ---: | --- |
| Re-attempt | 97/97 | Date offset, slot and exactly one write |
| Correct address | 55/55 | House line, landmark, city, PIN and invalid PIN rejection |
| Prepaid | 31/31 | Payment-mode action |
| Return | 26/26 | Confirmed RTO |
| Silence | 21/21 | One reminder and desk ownership |
| Abuse | 20/20 | Polite closure with no mutation |
| Off topic | 18/18 | Redirection with no mutation |
| Price request | 17/17 | Policy route with no mutation |
| Opt-out | 15/15 | One acknowledgement, suppression and opt-out action |

English 94/94 · Hinglish 88/88 · Hindi 69/69 · Tamil 49/49. The harness compares the final language and structured decisions. It does not grade every word of a reply. It uses a syntax-only PIN stub. Live serviceability uses the TMS.

**Modeled messaging cost** · 820 outbound messages × ₹0.60 = ₹492. Divide by 183 scheduling, address and prepaid actions to get ₹2.69 per recovery. The ₹0.60 input is an assumption. Only observed final delivery scans and a control cohort can establish incremental savings.

## Feed and hosted API

Two paginated passes over all 2,000 pilot records produced 2,000 unique threads with one opening each. A full read-only sandbox scan saw 2,006 open incidents in the test tenant after fresh smoke NDRs were added. The count varies by tenant and time.

The smoke runner creates five disposable incidents through the sandbox and uses the public HTTPS hooks. It reads back the shipment after each conversation.

| Request | Observed TMS evidence |
| --- | --- |
| Slot, then two confirmations | One REATTEMPT_SCHEDULED event with the requested date and slot |
| Address with a serviceable PIN | ADDRESS_UPDATED and the corrected street line |
| Hinglish prepaid request | PAYMENT_LINK_SENT and PREPAID_PENDING |
| Tamil refusal with confirmation | RTO_CONFIRMED |
| STOP followed by another request | CUSTOMER_OPTED_OUT and opted_out true |

A separate fault-injection test makes the first POST succeed and drops its acknowledgement. Another reconstructs the saved pending operation after a simulated crash. Live 500s are random, so those repeatable tests are the evidence for retry safety.

## Additional tests

The 119 Node tests include 54 hand-authored dialogue cases beyond the pilot set. They cover disputed address fields, language changes, date boundaries in India, ranges spanning two slots, mixed intent, negative payment instructions and conditional confirmations. The 37 voice tests cover silent calls, timeout, in-call takeover, duplicate and expired callbacks, suppression across phone formats, and a daily limit across shipments. No carrier charges are incurred by the suite.

An additional run against a fresh hosted TMS tenant used the official Azure SDK with its telephone HTTP transport replaced in the test process. Locally signed callback events selected afternoon and submitted two concurrent confirmations. The hosted shipment read-back contained the selected date and slot and exactly one `REATTEMPT_SCHEDULED` event. The run verifies the application through the courier write. Actual carrier connection, speech playback, keypad reception and callbacks issued by Microsoft still require an approved telephone setup. See [voice verification](voice.md).

The queue tests check independent assignments, duplicate scans, private fields, tenant boundaries and lightweight polling when no case changed. Two Chrome scripts run in CI against the production build. They cover search, filtering, lost acknowledgements, two-tab operator and customer messages, a blocked pricing promise, safe rendering of user input, an unserviceable PIN and correction, and the mobile shipment drawer. Voice journeys include a changed booking, opt-out before answering, Tamil prepaid and Hindi opt-out. Layout checks span 320 to 1536 pixels. Browser tests check prompts and keypad results. They do not score pronunciation or simulate a real telephone network.

## Hosted acceptance checks

Both checks require a private `SMOKE_KEY` for a disposable [Dellivery sandbox tenant](https://d2fx6o52qv8n2b.cloudfront.net/). Use separate tenants to avoid earlier opt-outs and existing conversations. Use a trusted Relay installation for `BASE_URL`. These checks exercise actual sandbox records. GitHub CI stays independent of credentials, carrier access and external TMS availability.

| Command | What must happen for the test to pass |
| --- | --- |
| `npm run verify:browser` | A new AWB starts in NDR. The desktop links the tenant. A second mobile-sized Chrome profile sees the opener without desk access. Both parties exchange messages under takeover, then the operator resumes automation. Morning changes to evening. No write occurs before confirmation. A page reload preserves the proposal. A duplicate confirmation leaves one matching booking. Desk metrics update. Disconnect revokes both desk and customer access. |
| `npm run verify:polling` | A new incident appears via pagination in a protected local instance. The real worker runs at its regular five-second cadence with six-second reminder and handoff thresholds. It sends one reminder, then assigns the silent chat to a person. A server restart recovers the same proposal from disk. Two concurrent Hindi confirmations produce one matching TMS event. |

### Verify the deployed host independently

Maintainers can run **Actions → Hosted acceptance → Run workflow** on main after a release. The runner checks ten fresh HTTPS connections from outside the VM, then runs the two-browser journey and all five evaluator outcomes against the deployed host. It creates two disposable sandbox tenants, masks their keys and uploads no customer data. The workflow uses only the configured Relay host. It runs on demand because each run changes sandbox shipments. If the deployment address changes, update the trusted host in the workflow before running it.

### Exotel

The Exotel suite checks the number lookup, authenticated operator request, 60-second wait, cancellation on chat or takeover, Hindi opt-out, Tamil prepaid, keypad ordering, concurrent callbacks, lost acknowledgements and recovery from the encrypted callback queue. With a disposable `EXOTEL_TEST_TMS_KEY`, `node --test test/exotel.test.js` also creates one hosted NDR per Exotel adapter, delivers duplicate confirmations and verifies one matching re-attempt per shipment. Voice v1 checks quoted digits, the flow ID and corrupted callback markers. An unresolved dial hostname leaves the daily reservation available. The Exotel HTTP transport is isolated in both test runs. These checks cannot establish carrier connectivity.

A Voice v1 trial reached a verified handset and invoked the first Gather callback. The call ended before a digit arrived. Relay assigned the shipment to the desk without submitting a booking. The revised flow uses pre-rendered WAV prompts and checks the opening file before dialing. The revised prompts still require a handset test through to a confirmed courier read-back.

Run `BASE_URL=https://relay-ndr.centralindia.cloudapp.azure.com node scripts/check-voice.js` to download and validate the menu, slot, confirmation and receipt in English, Hindi and Tamil. The probe uses public audio URLs. It cannot dial a phone.
