# Relay walkthrough

## Three minutes at the desk

**0:00 · Start with a decision.** “A failed delivery has a short window before the van leaves. We have forty people calling from a spreadsheet. I’d let the customer choose the next step and put the desk in charge of exceptions.” Open the [desk](https://relay-ndr.centralindia.cloudapp.azure.com/) on a laptop. The inbox holds real NDR assignments from a sandbox with synthetic customer data. The counters change only as the team works those records.

**0:25 · Verify one booking.** Choose **Next shipment → Unreachable → Open shipment**. Check the TMS status. Type `Kal subah` or `Parso subah` if tomorrow is Sunday. Change your mind with `Shaam`. Confirm only after the customer has seen the amended slot. Open **All events** and read the TMS acknowledgement, then press **Check TMS status** to fetch the courier record directly. If the response was lost, retries use the same idempotency key.

**1:10 · Recover an address.** Start **Address issue**. Send `Flat 8, Garden Road, near City Library, 56003`, then `560038`. The first PIN fails locally. The second triggers a serviceability check. Only confirm after checking the summary. To inspect another tenant, use **Switch tenant** with a disposable tenant key and open AWB. It works with the same backend as the eval hooks. Do not put keys on a slide or in a shared recording.

**1:45 · Show control.** Start **COD not ready** in Tamil, choose the Tamil payment suggestion and confirm. Explain why a payment link is still a pending payment. Choose a fresh unreachable shipment, send the single reminder, then select **Browser call → Answer**. Press **1**, select a time, then **0** for human help. The menu speaks in the browser. External phone calls require a private consent list and provider setup. Open the separate customer tab with the arrow icon. Type as an operator, then send STOP from the customer tab. No more replies are allowed after the single confirmation.

**2:30 · Close on economics.** Open **Insights**. Explain the difference between a recovery action and a delivered shipment. At an assumed ₹0.60 per outbound chat, the sample replay costs ₹2.69 per recovery. The finance decision needs measured labour and incremental deliveries against a holdout.

## If Ritu says “Your bot sent our courier to the wrong slot”

> I’m sorry we sent the courier at the wrong time. First I’ll ask dispatch to hold that run and check what’s actually on the manifest. I won’t submit a second booking while the first is uncertain. Fatima can take over the thread, check the customer’s last confirmed date and ask for a fresh confirmation if they’re still opted in.
>
> I’ll compare the original words, the read-back, the confirmed day in IST, the write attempts and the courier timeline. A duplicate and a misunderstood “kal” need different fixes. I’ll check other shipments that used the same rule, pause the affected flow and give you a count of customers and couriers affected. Dispatch will own the correction because this sandbox has no undo endpoint.
>
> I’ll come back today with the cause, the correction and a regression test. Before we turn it back on, we’ll replay that case and verify a single correct instruction with the TMS team.

## What to measure in week one

Track late contact, voice answers, keypad abandonment, opt-outs, unwanted messages, duplicate instructions, rejection codes and ageing handoffs every shift. Pair customer language with the actual slot written. Sample transcripts with native speakers. At day seven, compare next-attempt success and mature RTO cohorts with a randomised desk holdout. Do not count pending payment links as delivered. See [discovery](discovery.md) for denominators and stop conditions.
