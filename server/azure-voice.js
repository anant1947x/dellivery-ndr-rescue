// Teams Phone Extensibility routes PSTN calls through the licensed resource
// account. No caller ID or destination is taken from a web request.
import { CallAutomationClient } from "@azure/communication-call-automation";
import { ManagedIdentityCredential } from "@azure/identity";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { voiceView, inCall } from "../agent/voice.js";
import { normalizeNumber } from "./numbers.js";

export const issuer = "https://acscallautomation.communication.azure.com";
const keys = createRemoteJWKSet(new URL(issuer + "/calling/keys"), {
  timeoutDuration: 5000,
});
const voiceNames = {
  "en-IN": "en-IN-NeerjaNeural",
  "hi-IN": "hi-IN-SwaraNeural",
  "ta-IN": "ta-IN-PallaviNeural",
};
const tones = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
];
const idPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const mobile = (n) => /^\+91[6-9]\d{9}$/.test(n);
const timeout = () => AbortSignal.timeout(8000);

export function azureSettings(env) {
  const base = env.VOICE_PUBLIC_URL;
  const allowed = new Set(
    (env.VOICE_CONSENTED_TO || "")
      .split(",")
      .map(normalizeNumber)
      .filter(mobile),
  );
  const team = env.AZURE_TEAMS_RESOURCE_ACCOUNT_ID;
  const audience = env.AZURE_ACS_RESOURCE_ID;
  const speech = env.AZURE_SPEECH_ENDPOINT;
  const connection = env.AZURE_ACS_CONNECTION_STRING;
  const endpoint = env.AZURE_ACS_ENDPOINT;
  const missing = [];
  if (!base || !/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(base))
    missing.push("VOICE_PUBLIC_URL");
  if (!allowed.size) missing.push("VOICE_CONSENTED_TO (+91)");
  if (!idPattern.test(team)) missing.push("AZURE_TEAMS_RESOURCE_ACCOUNT_ID");
  if (!audience || /\s/.test(audience)) missing.push("AZURE_ACS_RESOURCE_ID");
  if (
    !/^https:\/\/[a-z0-9-]+\.(?:cognitiveservices|services\.ai)\.azure\.com\/?$/i.test(
      speech,
    )
  )
    missing.push("AZURE_SPEECH_ENDPOINT");
  if (
    !connection &&
    !/^https:\/\/[a-z0-9.-]+\.communication\.azure\.com\/?$/i.test(endpoint)
  )
    missing.push("AZURE_ACS_ENDPOINT or AZURE_ACS_CONNECTION_STRING");
  return {
    missing,
    base,
    allowed,
    team,
    audience,
    speech,
    connection,
    endpoint,
  };
}

export function azureProvider(env, { client, keySet = keys } = {}) {
  const {
    missing,
    base,
    allowed,
    team,
    audience,
    speech,
    connection,
    endpoint,
  } = azureSettings(env);
  if (missing.length)
    throw Error(
      "Missing or invalid Azure voice settings: " + missing.join(", "),
    );
  const options = { retryOptions: { maxRetries: 0 } };
  const sdk =
    client ??
    (connection
      ? new CallAutomationClient(connection, options)
      : new CallAutomationClient(
          endpoint,
          new ManagedIdentityCredential(),
          options,
        ));
  const cancel = async (sid) => {
    if (sid)
      await sdk.getCallConnection(sid).hangUp(true, { abortSignal: timeout() });
  };
  return {
    name: "azure",
    allowed: (n) => allowed.has(normalizeNumber(n)),
    async dial(c) {
      if (
        !allowed.has(c.destination) ||
        !(
          c.scope.startsWith("live:") ||
          (c.scope.startsWith("desk:") && c.voice.pilot)
        )
      )
        throw Error("Ineligible phone call");
      const call = await sdk.createCall(
        { targetParticipant: { phoneNumber: c.destination } },
        base + "/api/voice/azure/" + c.id + "/" + c.voice.id,
        {
          teamsAppSource: { teamsAppId: team },
          callIntelligenceOptions: { cognitiveServicesEndpoint: speech },
          operationContext: c.voice.id,
          abortSignal: timeout(),
        },
      );
      const sid = call.callConnectionProperties.callConnectionId;
      if (!sid) throw Error("Unknown dial result");
      return sid;
    },
    cancel,
    async validate(req) {
      const token = /^Bearer ([^\s]+)$/i.exec(
        req.get("Authorization") || "",
      )?.[1];
      if (!token) return false;
      try {
        await jwtVerify(token, keySet, {
          algorithms: ["RS256"],
          issuer,
          audience,
          requiredClaims: ["exp"],
          clockTolerance: 5,
        });
        return true;
      } catch {
        return false;
      }
    },
    async prompt(c) {
      const v = c.voice,
        view = voiceView(c);
      const media = sdk.getCallConnection(v.sid).getCallMedia();
      const source = {
        kind: "textSource",
        voiceName: voiceNames[view.locale],
        sourceLocale: view.locale,
        text: view.spoken || view.prompt,
      };
      if (!inCall(c)) {
        if (!source.text) return cancel(v.sid);
        await media.playToAll([source], {
          operationContext: "close-" + v.id,
          abortSignal: timeout(),
        });
        return;
      }
      // DTMF recognition needs the remote participant throughout the call.
      if (!allowed.has(c.destination))
        throw Error("Destination no longer authorised");
      await media.startRecognizing(
        { phoneNumber: c.destination },
        {
          kind: "callMediaRecognizeDtmfOptions",
          maxTonesToCollect: 1,
          playPrompt: source,
          interruptPrompt: true,
          initialSilenceTimeoutInSeconds: 8,
          operationContext: "key-" + v.id + "-" + v.seq,
          abortSignal: timeout(),
        },
      );
    },
  };
}

export function registerAzure(app, service) {
  app.post("/api/voice/azure/:id/:leg", async (req, res) => {
    if (!(await service.phone.validate(req))) return res.sendStatus(403);
    const { id, leg } = req.params;
    if (!idPattern.test(id) || !idPattern.test(leg)) return res.sendStatus(400);
    const events = Array.isArray(req.body) ? req.body : [req.body];
    for (const event of events) {
      const data = event?.data;
      const sid = data?.callConnectionId;
      if (!sid || typeof sid !== "string") continue;
      const context = data.operationContext;
      const dispatch = (input, status) =>
        service.phoneEvent(id, leg, sid, input, status);
      switch (event.type) {
        case "Microsoft.Communication.CallConnected":
          await dispatch("answer");
          break;
        case "Microsoft.Communication.CreateCallFailed":
        case "Microsoft.Communication.CallDisconnected":
          await dispatch(
            "end",
            event.type.endsWith("Failed") ? "failed" : "ended",
          );
          break;
        case "Microsoft.Communication.RecognizeCompleted":
        case "Microsoft.Communication.RecognizeFailed":
        case "Microsoft.Communication.RecognizeCanceled": {
          const match = new RegExp("^key-" + leg + "-([0-9]{1,2})$").exec(
            context,
          );
          if (!match) break;
          const input = data.dtmfResult?.tones;
          const index =
            event.type.endsWith("Completed") &&
            Array.isArray(input) &&
            input.length === 1
              ? tones.indexOf(input[0])
              : -1;
          await dispatch({
            seq: Number(match[1]),
            digit: index < 0 ? "" : String(index),
          });
          break;
        }
        case "Microsoft.Communication.PlayCompleted":
        case "Microsoft.Communication.PlayFailed":
        case "Microsoft.Communication.PlayCanceled":
          if (context === "close-" + leg) await dispatch("hangup");
          break;
      }
    }
    res.sendStatus(200);
  });
}
