# Five days at the Gurugram NDR desk

**Decision for Ritu** · Start with two consenting brands and a holdout. Give the desk the conversations where a person changes the outcome. Leave courier scheduling and payment collection with the TMS.

## What we heard

A failed first attempt affects about 18% of COD orders. Forty agents work down a spreadsheet, dial manually and reach about 35%. While the phone queue grows the courier may start the return. A brand loses ₹150–200 in two-way freight on each RTO. Those rates describe different populations. Validate the denominator of the reported 31% RTO baseline with the pilot brands before launch.

| Person | Needed at the point of failure |
| --- | --- |
| Customer | Recognise the brand, respond in familiar words, change a detail, decline or stop without an argument. |
| Fatima's desk | See the last promise and actual courier state, interrupt automation, own exceptions and follow up once. |
| Courier and Karan | One valid instruction per incident, even if the acknowledgement disappears. No Sunday run. |
| Ritu and brand finance | Know what changed in delivered orders, which brands are at risk and what a save cost. |

**From the supplied 2,000 events** · 757 unreachable and 270 future requests make slot recovery the first lever (51.4%). Address problems account for 462, refusals 266 and cash issues 245. All are COD. 613 lack a language preference. Start with the preference when present and switch on the customer's words. The 300 labelled dialogues test behaviour, not conversion.

## Pilot contract

1. Poll the open feed, including repeated scans to catch missed events. Deduplicate by tenant and NDR. Open a WhatsApp-style thread within 30 minutes of the attempt. Track late backfill separately.
2. Offer only a valid IST day and slot, a same-city correction with house, landmark and serviceable PIN, a TMS prepaid link or a confirmed return. Read the exact change back. A correction voids the draft. Only a positive confirmation commits. STOP has priority, including during human handling.
3. One reminder after 30 minutes of silence, then desk handoff after another 30. For an approved voice trial, allow one call before handoff. Escalate ambiguous writes, unsupported requests and requests for a human. Never negotiate price, guarantee refunds or collect payment credentials.
4. A committed recovery is a leading indicator. Reconcile next-run scans and final disposition with Karan daily. Exclude unsolicited calls, real WhatsApp delivery, cash collection, route planning and cross-city moves.

## Week one and exit criteria

Randomise eligible shipments by customer within brand, hub and reason to desk-as-usual or rescue plus desk. Preserve assignment across retries. Compare matured cohorts after the same observation window, including nonresponders. Review daily with Fatima and sample 20 conversations per language for wrong actions and missed opt-outs.

| Measure | Four-week decision |
| --- | --- |
| Final RTO / eligible shipments, by cohort | Below 24% from 31%, report absolute difference vs control and uncertainty |
| Delivered on next attempt / completed re-attempts | Above 70%, report pending runs separately |
| First outreach within 30 min / new NDRs | Aim for 100%. Report p95 latency and backlog age |
| Median time from NDR to confirmed outcome | Under 2 hours. Pair with open age, contact and response rates |
| Messaging, inference, calls and labour / incremental deliveries | Explain above ₹10. Compare with ₹150–200 freight range |

**Stop conditions** · Any duplicate booking, post-STOP contact, PII leak or unconfirmed write pauses automation for the affected flow. Preserve the incident timeline, reconcile with dispatch before another write, notify the brand and customer through an authorised channel, and replay the failure before resuming. Verify courier cutoffs, existing suppression lists, access controls and retention with legal before real traffic. A delayed sandbox or incomplete feed must stay visible to the desk.
