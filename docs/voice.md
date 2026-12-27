# Outbound voice recovery

## Try it now

Open the [public desk](https://relay-ndr.centralindia.cloudapp.azure.com/) and select an unanswered shipment. Choose **Browser call → Answer** above the message field. Browser speech depends on installed voices. All prompts and choices are also visible on screen. Use **Replay** to hear a selection again. After confirmation, **Check TMS status** reads the updated shipment from the hosted sandbox.

![Browser voice confirmation with the customer's slot and timeline](images/voice.png)

- **1** opens delivery choices for the next non-Sunday date. Choose morning, afternoon or evening. Listen to the date and slot, press **2** to change or **1** to confirm.
- For **COD not ready**, **2** requests a prepaid link. The customer must confirm the change. Only the TMS can send the link. Payment remains pending. [Tamil voice example](images/voice-mobile.png)
- For **Address issue**, **1** returns to chat. The agent collects and checks the address there so the call never reads out a street address or PIN.
- **0** sends the case to the desk. **9** stops outreach. Declining, no input and timeout also send the case to a person without a new booking.

Open the customer tab with the arrow beside **Take over** to see the call arrive there. The tab that answers controls audio. A manual call is available once before the customer responds. If no one acts, the worker sends a single reminder, waits another interval and starts the call. The public desk uses spoken prompts and keypad input in the browser. There is no microphone, recording or speech recognition. Hinglish chats use a Hindi voice.

## Exotel telephone setup for India

Relay runs on Azure. Exotel originates the phone call. A browser session never receives Exotel credentials, the operator secret or a field for entering a destination.

1. Confirm the [verified trial recipient](https://support.exotel.com/support/solutions/articles/110606-trial-accounts-how-do-i-test-outbound-calling-), assigned voice number, account region and available trial credit. A trial can run out of credit. Confirm consent and calling hours before enabling any outbound route.
2. For [Voice v1](https://developer.exotel.com/docs/voice-v1/api-reference/connect-to-flow), create a separate App Bazaar flow. Leave existing inbound numbers alone. Chain **four dynamic Gather applets** on the input branches. Set their primary URLs to the public HTTPS origin followed by `/api/voice/exotel/flow/0`, `/api/voice/exotel/flow/1`, `/api/voice/exotel/flow/2` and `/api/voice/exotel/flow/3` in that order. Route every timeout and error to Hangup. Route the last input to Hangup as well. Save and copy the numeric app ID.
3. Run `npm run voice:setup` on your own machine. The temporary form binds to loopback, verifies the voice number and saves a private `.local/exotel.env` file. Keep this file outside source control and release archives. Store the values in the service's private environment. For this systemd unit the optional override is `/etc/relay-ndr-exotel.env`, root-owned with mode 0600. Use a fresh key after any exposure.
4. Set `VOICE_PROVIDER=exotel`, `VOICE_PUBLIC_URL` to your HTTPS origin without a trailing slash and `EXOTEL_REGION` to `singapore` or `mumbai`. Supply `EXOTEL_ACCOUNT_SID`, `EXOTEL_API_KEY`, `EXOTEL_API_TOKEN`, `EXOTEL_EXOPHONE`, `EXOTEL_FLOW_ID` and `VOICE_CONSENTED_TO`. Keep access and query logging off for the callbacks. The [Gather applet](https://docs.exotel.com/business-phone-system/gather-applet) passes phone metadata in the query string.
5. For one approved call, use the assigned desk settings below. Enable dialing only for the test window. On the VM, run the commands from `/opt/relay-ndr/current` and restart only `relay-ndr` for environment changes. Run the second command only after a successful check and explicit consent.

```sh
sudo /opt/node/bin/node --env-file=/etc/relay-ndr.env --env-file=/etc/relay-ndr-exotel.env server/voice-ops.js check
sudo /opt/node/bin/node --env-file=/etc/relay-ndr.env --env-file=/etc/relay-ndr-exotel.env server/voice-ops.js arm CONVERSATION_UUID --confirm-call
```

The check performs a DNS lookup and reads the assigned phone inventory. It cannot prove carrier access. Arming sends one reminder if needed, then waits 60 seconds for a response. A reply or takeover cancels it. The authorization expires if the worker misses its next one-minute window. The `call` command skips the delay. Neither command accepts a phone number.

Voice v1 checks a signed per-attempt marker, the provider call ID and the current step. The fourth applet plays the result. A change that needs another menu at this limit goes to the desk. A takeover stops further actions immediately. Audio already playing can continue until the next applet or timeout. The build uses eSpeak NG offline to render reusable 8 kHz, 16-bit mono WAV prompts in three languages. Relay checks the public opening file before dialing. Each nonterminal applet can repeat once within the same call. The next eligible weekday is unambiguous in the three-day scheduling window. The full date is retained in the shipment record. The files contain no customer data.

For an account provisioned for [Legs v2 and ExoML](https://developer.exotel.com/docs/exoml/overview), omit `EXOTEL_FLOW_ID` and check the regional calling hostname. This route uses language-specific TTS and a durable callback queue. Set `EXOTEL_WEBHOOK_AUTH` only if the provider sends matching Basic credentials. The service never switches providers or regions after an ambiguous dial.

## Azure telephone setup for India

The VM runs the application. A separate phone service provides the caller ID, permission to originate calls and a route to the Indian mobile network. Microsoft [restricts acquisition of new standalone ACS phone numbers](https://learn.microsoft.com/en-us/azure/communication-services/acs-retirement-and-breaking-changes-guide) for customers without a qualifying resource before 23 October 2026. Relay uses the [Teams Phone Extensibility server-initiated outbound call flow](https://learn.microsoft.com/en-us/azure/communication-services/quickstarts/tpe/teams-phone-extensibility-server-outbound-call).

1. Confirm that a licensed operator supports **server-initiated outbound calls from a Teams resource account to +91 mobile numbers** for this tenant. Confirm the applicable calling windows, charges and consent requirements before enabling the worker. [Operator Connect for India](https://learn.microsoft.com/en-us/microsoftteams/operator-connect-india-plan) has specific licensing and location requirements. A user calling plan by itself does not establish that this route works.
2. Have the Teams administrator assign the service number and outbound routing, associate the resource account with Azure Communication Services (ACS), and grant server calling access through the Teams Phone access assignment API. Use the resource account's Microsoft Entra object ID as the source.
3. Connect an Azure AI resource with Speech permissions to ACS for the [spoken keypad menus](https://learn.microsoft.com/en-us/azure/communication-services/how-tos/call-automation/recognize-action). Allow public HTTPS callbacks to `/api/voice/azure/{conversation}/{attempt}`. Keep proxy authorization headers intact. The server checks the [Microsoft token issuer, signature, audience and expiry](https://learn.microsoft.com/en-us/azure/communication-services/how-tos/call-automation/secure-webhook-endpoint).
4. Set the values below in the protected service environment. On this VM that file is `/etc/relay-ndr.env`. Keep credentials and phone numbers out of Git, chat, command arguments and screenshots.

| Setting | Value |
| --- | --- |
| `VOICE_PROVIDER`, `VOICE_ENABLED` | Select `azure`. Leave dialing `false` until the authorized test window. |
| `VOICE_PUBLIC_URL` | Relay's public HTTPS origin, without a trailing slash |
| `AZURE_ACS_ENDPOINT` | ACS endpoint for a VM managed identity with permission to use Call Automation |
| `AZURE_ACS_CONNECTION_STRING` | Alternative to the endpoint. If set, this takes precedence. |
| `AZURE_ACS_RESOURCE_ID` | ACS resource ID used as the webhook token audience |
| `AZURE_TEAMS_RESOURCE_ACCOUNT_ID` | Entra object ID of the authorized resource account |
| `AZURE_SPEECH_ENDPOINT` | Linked Azure AI resource endpoint |
| `VOICE_CONSENTED_TO` | Comma-separated list of approved Indian mobile numbers in +91 format |

## One authorized phone call on an assigned shipment

Use a dedicated sandbox tenant in `DESK_TMS_KEY`, with `TMS_API_KEY` unset. Set `VOICE_TEST_TO` to a single consenting recipient from the list and `VOICE_PILOT_TOKEN` to a separate random secret of at least 32 characters. Only the operator command can initiate this flow with the secret. The request body contains just a conversation UUID. An operator cannot submit a destination in the request.

Run `npm run voice:check` locally or use the following read-only check on the VM. For Azure it reports missing setting names and verifies access to Microsoft's public callback signing keys. For Exotel use the two environment files shown above. A successful check does not verify calling privileges, carrier routing or speech quality.

```sh
cd /opt/relay-ndr/current
sudo /opt/node/bin/node --env-file=/etc/relay-ndr.env server/voice-ops.js check
```

When authorized, set `VOICE_ENABLED=true`, repeat the check and restart **only** `relay-ndr`. Open an unanswered, assigned shipment and copy the UUID from the customer tab after `#chat/`. Leave the browser call button alone. The following command **requests a billable call** and a confirmed keypad choice changes the selected sandbox shipment.

```sh
sudo /opt/node/bin/node --env-file=/etc/relay-ndr.env server/voice-ops.js call CONVERSATION_UUID --confirm-call
```

A 202 response from the immediate call command means the provider returned a call identifier. For a delayed call, 202 only means the worker accepted the schedule. Watch for **Voice call answered** in the timeline, press 1 for delivery, 2 for afternoon and 1 to confirm. Use **Check TMS status** and verify one scheduled attempt for the requested day and slot. If the response is missing, check the timeline and provider records before acting. To close the test window, set `VOICE_ENABLED=false`, remove the test destination and token, and restart only Relay after the call has ended.

### Automatic calls on a protected polling desk

Use `TMS_API_KEY` and `OPS_TOKEN` on a private installation. Remove the operator test settings. With telephone dialing enabled the worker can call eligible shipments automatically, including after a restart. Only allowlisted contacts present at ingestion qualify. It waits 30 minutes for a reply, sends one reminder, then waits another 30 minutes by default. Cases without a permitted route go to an operator. Never allowlist a number from the supplied dataset without independent consent. Evaluator sessions cannot dial.

The reservation is saved before dialing. A keyed phone identifier enforces one attempt per number in 24 hours across cases. STOP or keypad 9 blocks further outreach. Takeover and a chat reply interrupt an active call. A lost dial response goes to human review without redial. Each input must match the call, attempt and current prompt. Spoken menus omit names, tracking IDs and addresses. Relay records no audio. Carrier and speech fees are excluded from the messaging estimate.

### Verify without calling anyone

`node --test test/azure.test.js` exercises the official SDK with a local HTTP transport and test signing keys. To include a courier read-back, export `AZURE_TEST_TMS_KEY` privately for a disposable sandbox tenant. The additional test creates one shipment and submits two confirmations concurrently. It checks that the courier recorded exactly one matching re-attempt. Neither run contacts a telephone provider.


`node --test test/exotel.test.js` exercises both Exotel API contracts. Set `EXOTEL_TEST_TMS_KEY` for two fresh courier shipments and live write-back checks. The test suite sends no requests to the phone provider.
