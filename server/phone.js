import twilio from "twilio";
import express from "express";
import { voiceView, inCall } from "../agent/voice.js";

import { normalizeNumber } from "./numbers.js";
import { azureProvider, registerAzure } from "./azure-voice.js";
import { exotelProvider, registerExotel } from "./exotel-voice.js";
// No number or callback address is ever taken from a public HTTP request.
export function phoneProvider(env, client) {
  if (env.VOICE_ENABLED !== "true") return null;
  if (env.VOICE_PROVIDER === "exotel") return exotelProvider(env, client);
  if (env.VOICE_PROVIDER === "azure") return azureProvider(env, client);
  if (env.VOICE_PROVIDER && env.VOICE_PROVIDER !== "twilio")
    throw Error("Unsupported voice provider");
  const {
    TWILIO_ACCOUNT_SID: sid,
    TWILIO_AUTH_TOKEN: secret,
    TWILIO_FROM: from,
    VOICE_PUBLIC_URL: base,
  } = env;
  if (
    !sid ||
    !secret ||
    !normalizeNumber(from) ||
    !base ||
    new URL(base).origin !== base ||
    !base.startsWith("https://")
  )
    throw Error("Check voice configuration");
  const allowed = new Set(
    (env.VOICE_CONSENTED_TO || "")
      .split(",")
      .map(normalizeNumber)
      .filter(Boolean),
  );
  if (!allowed.size)
    throw Error("Configure consenting numbers for outbound calls");
  const sdk =
    client ?? twilio(sid, secret, { autoRetry: false, timeout: 7000 });
  const url = (c, step) =>
    base + "/api/voice/twilio/" + c.id + "/" + c.voice.id + "/" + step;
  return {
    name: "twilio",
    allowed: (n) => allowed.has(normalizeNumber(n)),
    validate: (req) =>
      req.body?.AccountSid === sid &&
      twilio.validateRequest(
        secret,
        req.get("X-Twilio-Signature") || "",
        base + req.originalUrl,
        req.body,
      ),
    async dial(c) {
      if (!allowed.has(c.destination) || !c.scope.startsWith("live:"))
        throw Error("Not eligible");
      const call = await sdk.calls.create({
        to: c.destination,
        from: normalizeNumber(from),
        url: url(c, "answer"),
        method: "POST",
        statusCallback: url(c, "status"),
        statusCallbackMethod: "POST",
        statusCallbackEvent: ["completed"],
        timeout: 25,
        timeLimit: 120,
        record: false,
      });
      return call.sid;
    },
    async cancel(id) {
      if (id) await sdk.calls(id).update({ status: "completed" });
    },
    xml(c) {
      const response = new twilio.twiml.VoiceResponse();
      const view = c && voiceView(c);
      if (view?.prompt) {
        const voice = {
          "hi-IN": "Google.hi-IN-Standard-A",
          "ta-IN": "Google.ta-IN-Standard-C",
          "en-IN": "Google.en-IN-Standard-A",
        }[view.locale];
        const target = inCall(c)
          ? response.gather({
              input: "dtmf",
              numDigits: 1,
              timeout: 8,
              actionOnEmptyResult: true,
              action: url(c, view.seq),
              method: "POST",
            })
          : response;
        target.say(
          { voice, language: view.locale },
          view.spoken || view.prompt,
        );
      }
      response.hangup();
      return response.toString();
    },
  };
}
export function registerPhone(app, service) {
  const provider = service.phone;
  if (!provider) return;
  if (provider.name === "exotel") return registerExotel(app, service);
  if (provider.name === "azure") return registerAzure(app, service);
  app.post(
    "/api/voice/twilio/:id/:leg/:step",
    express.urlencoded({ extended: false, limit: "8kb" }),
    async (req, res) => {
      if (!provider.validate(req)) return res.sendStatus(403);
      const { id, leg, step } = req.params;
      const { CallSid, CallStatus, Digits } = req.body;
      if (
        !CallSid ||
        (!["answer", "status"].includes(step) && !/^\d{1,2}$/.test(step))
      )
        return res.sendStatus(400);
      const input =
        step === "answer"
          ? "answer"
          : step === "status"
            ? "end"
            : { seq: Number(step), digit: Digits ?? "" };
      const c = await service.phoneEvent(id, leg, CallSid, input, CallStatus);
      res.type("text/xml").send(provider.xml(step === "status" ? null : c));
    },
  );
}
