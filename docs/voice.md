# Outbound voice recovery

## Try it now

Open the [public desk](https://relay-ndr.52-172-238-6.sslip.io/) and select an unanswered shipment. Choose **Browser call → Answer** above the message field. Browser speech depends on installed voices. All prompts and choices are also visible on screen. Use **Replay** to hear a selection again. After confirmation, **Check TMS status** reads the updated shipment from the hosted sandbox.

![Browser voice confirmation with the customer's slot and timeline](images/voice.png)

- **1** opens delivery choices for the next non-Sunday date. Choose morning, afternoon or evening. Listen to the date and slot, press **2** to change or **1** to confirm.
- For **COD not ready**, **2** requests a prepaid link. The customer must confirm the change. Only the TMS can send the link. Payment remains pending. [Tamil voice example](images/voice-mobile.png)
- For **Address issue**, **1** returns to chat. The agent collects and checks the address there so the call never reads out a street address or PIN.
- **0** sends the case to the desk. **9** stops outreach. Declining, no input and timeout also send the case to a person without a new booking.

Open the customer tab with the arrow beside **Take over** to see the call arrive there. The tab that answers controls audio. A manual call is available once before the customer responds. If no one acts, the worker sends a single reminder, waits another interval and starts the call. The public desk uses spoken prompts and keypad input in the browser. There is no microphone, recording or speech recognition. Hinglish chats use a Hindi voice.

## Private telephone configuration

The worker checks for silence every five seconds. Defaults are 30 minutes to the reminder and another 30 to escalation. The desk receives the case unless a voice route is eligible. External dialing uses the [Twilio Calls API](https://www.twilio.com/docs/voice/api/call-resource) with a server-side allowlist. Only shipments from the configured polling tenant with an approved destination at ingestion can qualify. Public assignments, evaluator conversations and the sandbox connector cannot supply a phone destination.

Store these values privately in the process environment or in the VM's root-readable /etc/relay-ndr.env. Use HTTPS and keep the origin identical to the externally visible URL, with no trailing slash. Never commit credentials or phone numbers.

| Variable | Value |
| --- | --- |
| VOICE_ENABLED | true only after consent and telephone provider setup |
| TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN | Credentials for the calling account |
| TWILIO_FROM | Outbound caller number in international format |
| VOICE_PUBLIC_URL | HTTPS origin for signed callbacks |
| VOICE_CONSENTED_TO | Comma-separated list of consenting destinations in international format |
| TMS_API_KEY, OPS_TOKEN | Enable the protected polling inbox for normal outreach |

For an authorised one-off test, configure the provider and set VOICE_TEST_TO to an allowlisted test number and VOICE_TEST_RUN to a unique non-secret test ID. Starting the service with both values **places a billable call** for a synthetic COD incident. No real shipment is changed. Remove both test settings after the run. A repeated ID reuses the saved incident. A dry run needs only `npm test`, which uses a fake provider.

## Failure and privacy boundaries

The service saves the attempt before dialing and never retries an uncertain call creation. A second shipment for the same tenant and contact goes to the desk if a call began in the last 24 hours. New customer messages, takeover or STOP interrupt an active call. A failed cancellation cannot authorise a later keypad change. The provider needs the approved telephone number to place the call. The destination is encrypted while waiting and removed from the case after the dial attempt. It never enters the browser response, prompts or application logs.

The server [validates webhook signatures](https://www.twilio.com/docs/usage/webhooks/webhooks-security) and checks the account, call ID, call attempt and current prompt. Each [keypad request](https://www.twilio.com/docs/voice/twiml/gather) consumes one prompt sequence. A replay of **1** cannot confirm the next choice. [Spoken prompts](https://www.twilio.com/docs/voice/twiml/say/text-speech) include no customer name, AWB or address. A confirmed choice goes through the same saved, idempotent TMS writer as chat.

The public deployment has browser calls enabled. Twilio dialing is disabled. Automated tests exercise signed callbacks against a fake dialer, including stale prompts, a duplicated confirmation, invalid signatures and failed call creation. A real carrier call and the provider's speech quality still need a consenting test number and account. Confirm caller permissions, calling windows, consent history, carrier cost and retention before expanding beyond test recipients. The dashboard's cost estimate covers chat only.
