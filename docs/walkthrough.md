# Relay walkthrough

## Three minutes at the desk

**0:00 · Start with a decision.** “A failed delivery has a short window before the van leaves. We have forty people calling from a spreadsheet. I’d let the customer choose the next step and put the desk in charge of exceptions.” Open the [desk](https://relay-ndr.52-172-238-6.sslip.io/) on a laptop. The default inbox is synthetic and private to the browser.

**0:25 · Prove the hard failure.** Select **New simulation**, leave **Unreachable** selected and check **Simulate a lost write response**. Type `Kal subah` (tomorrow morning) or `Parso subah` if tomorrow is Sunday. Change your mind with `Shaam`. Point out that only the proposed slot changed. Press **Haan sahi hai**. In Shipment details show **2 attempts · 1 courier update**. Open **All events** to show one customer confirmation, the lost response and the deduplicated retry. This uses the real retry loop with a simulated courier endpoint.

**1:10 · Recover an address.** Start **Address issue**. Send `Flat 8, Garden Road, near City Library, 56003`, then `560038`. The first PIN fails locally. The second triggers a serviceability check. Only confirm after checking the summary. To show the live endpoint, use **Connect sandbox** with a disposable tenant key and open AWB. It works with the same backend as the eval hooks. Do not put keys on a slide or in a shared recording.

**1:45 · Show control.** Start **COD not ready** in Tamil, choose the Tamil payment suggestion and confirm. Explain why a payment link is still a pending payment. Select **Voice demo → Start voice demo → Answer**. Explain that the customer missed a reminder. Press **1**, select a time, then **0** for human help. The demo speaks in the browser. External phone calls require a private consent list and provider setup. Open the separate customer tab with the arrow icon. Type as an operator, then send STOP from the customer tab. No more replies are allowed after the single confirmation.

**2:30 · Close on economics.** Open **Insights**. Explain the difference between a recovery action and a delivered shipment. At an assumed ₹0.60 per outbound chat, the sample replay costs ₹2.69 per recovery. The finance decision needs measured labour and incremental deliveries against a holdout.

## If Ritu says “Your bot sent our courier to the wrong slot”

> I’m sorry we sent the courier at the wrong time. First I’ll ask dispatch to hold that run and check what’s actually on the manifest. I won’t submit a second booking while the first is uncertain. Fatima can take over the thread, check the customer’s last confirmed date and ask for a fresh confirmation if they’re still opted in.
>
> I’ll compare the original words, the read-back, the confirmed day in IST, the write attempts and the courier timeline. A duplicate and a misunderstood “kal” need different fixes. I’ll check other shipments that used the same rule, pause the affected flow and give you a count of customers and couriers affected. Dispatch will own the correction because this sandbox has no undo endpoint.
>
> I’ll come back today with the cause, the correction and a regression test. Before we turn it back on, we’ll replay that case and verify a single correct instruction with the TMS team.

## What to measure in week one

Track late contact, voice answers, keypad abandonment, opt-outs, unwanted messages, duplicate instructions, rejection codes and ageing handoffs every shift. Pair customer language with the actual slot written. Sample transcripts with native speakers. At day seven, compare next-attempt success and mature RTO cohorts with a randomised desk holdout. Do not count pending payment links as delivered. See [discovery](discovery.md) for denominators and stop conditions.
