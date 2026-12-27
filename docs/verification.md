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
