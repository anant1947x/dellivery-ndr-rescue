// Local operator onboarding only. This server is excluded from the Azure release.
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { checkExoPhone, exotelSettings } from "../server/exotel-voice.js";

const nonce = randomBytes(32).toString("hex");
const target = ".local/exotel.env";
const ttl = 20 * 60 * 1000;
let busy = false,
  origin;
const field = (label, name, placeholder, type = "password") =>
  "<label>" +
  label +
  '<input required autocomplete="new-password" type="' +
  type +
  '" name="' +
  name +
  '" placeholder="' +
  placeholder +
  '"></label>';
function page(message = "") {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Relay · Exotel setup</title>
 <style>*{box-sizing:border-box}body{background:#f1f5fa;color:#172d44;font:15px/1.45 system-ui;margin:0;padding:22px}main{max-width:560px;margin:auto;padding:24px 28px;border-radius:22px;background:white;box-shadow:0 3px 15px #142f5010}strong{color:#086a61}h1{margin:8px 0;font-size:24px}p{color:#516678;margin:.65em 0}label{display:block;font-weight:600;font-size:14px;margin:11px 0}input,select,button{font:inherit;color:inherit;background:#f9fbfd;padding:10px;border:1px solid #cdd7df;border-radius:9px;margin-top:4px;width:100%}button{background:#085e59;color:white;padding:12px;font-weight:bold;cursor:pointer}small{display:block;color:#516678;margin-top:10px}</style>
 <main><strong>Relay · Local setup</strong>
 ${
   message
     ? "<h1>" + message + "</h1>"
     : `<h1>Connect your Exotel trial</h1><p>Use your trial account’s API settings. Your Mac saves the settings in a private project file and checks the number with Exotel. This step places no calls.</p>
 <form method="post" action="/save" autocomplete="off"><input type="hidden" name="nonce" value="${nonce}">
 <label>Account region<select name="region" required><option value="">Match the API hostname in Exotel</option><option value="mumbai">Mumbai · api.in.exotel.com</option><option value="singapore">Singapore · api.exotel.com</option></select></label>
 ${field("Account SID", "account", "From API Settings")}
 ${field("API Key", "key", "API Key")}
 ${field("API Token", "secret", "API Token, never your password or OTP")}
 <label>App Bazaar flow ID<input name="flow" inputmode="numeric" pattern="[1-9][0-9]{0,14}" placeholder="Leave empty only for Legs v2"></label>
 ${field("Trial ExoPhone", "from", "Virtual number with country code")}
 ${field("Your verified mobile", "to", "Your own +91 number only")}
 <button>Save privately and check access</button>
 <small>Phone dialing stays disabled. No paid plan or subscription is created. This page closes after saving or after 20 minutes.</small></form>`
 }
 </main></html>`;
}
function indian(value) {
  const text = value.replace(/[()\s-]/g, "");
  if (/^0\d{10}$/.test(text)) return "+91" + text.slice(1);
  if (/^\d{10}$/.test(text)) return "+91" + text;
  if (/^91\d{10}$/.test(text)) return "+" + text;
  return text;
}
const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  );
  const fail = (status, why) => {
    res.statusCode = status;
    res.end(page(why));
  };
  if ("http://" + req.headers.host !== origin)
    return fail(403, "Local setup only");
  if (req.method === "GET" && req.url === "/") return res.end(page());
  if (
    req.method !== "POST" ||
    req.url !== "/save" ||
    req.headers.origin !== origin ||
    !req.headers["content-type"]?.startsWith(
      "application/x-www-form-urlencoded",
    )
  )
    return fail(403, "Use the local setup page.");
  if (busy) return fail(409, "Setup is already running.");
  let body = "";
  try {
    for await (const part of req) {
      body += part;
      if (body.length > 6000) return fail(413, "Form too long.");
    }
    const form = new URLSearchParams(body);
    if (form.get("nonce") !== nonce || busy)
      return fail(403, "Reopen the local setup page.");
    const get = (k) => (form.get(k) || "").trim();
    const values = {
      EXOTEL_REGION: get("region"),
      EXOTEL_ACCOUNT_SID: get("account"),
      EXOTEL_API_KEY: get("key"),
      EXOTEL_API_TOKEN: get("secret"),
      ...(get("flow") ? { EXOTEL_FLOW_ID: get("flow") } : {}),
      EXOTEL_EXOPHONE: indian(get("from")),
      VOICE_TEST_TO: indian(get("to")),
      VOICE_CONSENTED_TO: indian(get("to")),
      VOICE_PILOT_TOKEN: randomBytes(32).toString("hex"),
    };
    const config = exotelSettings({
      ...values,
      VOICE_PUBLIC_URL: "https://localhost",
    });
    if (
      config.missing.length ||
      !/^\+91\d{10}$/.test(values.EXOTEL_EXOPHONE) ||
      values.EXOTEL_EXOPHONE === values.VOICE_TEST_TO ||
      Object.values(values).some((v) => !/^[a-zA-Z0-9_+\/=.-]+$/.test(v))
    )
      return fail(
        400,
        "Check the account fields and both Indian numbers. Go back to correct the form.",
      );
    busy = true;
    mkdirSync(".local", { recursive: true, mode: 0o700 });
    const tmp = target + "." + randomBytes(8).toString("hex");
    writeFileSync(
      tmp,
      Object.entries(values)
        .map(([k, v]) => k + "=" + v + "\n")
        .join(""),
      { flag: "wx", mode: 0o600 },
    );
    renameSync(tmp, target);
    const ok = await checkExoPhone(config).catch(() => false);
    console.log(
      ok
        ? "Saved privately. ExoPhone voice access verified."
        : "Saved privately. ExoPhone access could not be confirmed.",
    );
    res.end(
      page(
        ok
          ? "ExoPhone verified. Calling stays off until you approve the test."
          : "Saved privately. ExoPhone access still needs verification. No call placed.",
      ),
    );
    server.close();
  } catch {
    busy = false;
    fail(500, "Could not save. Reopen setup and try again.");
  }
});
server.listen(0, "127.0.0.1", () => {
  origin = "http://127.0.0.1:" + server.address().port;
  console.log("Open " + origin + " on this computer within 20 minutes.");
});
setTimeout(() => server.close(), ttl).unref();
