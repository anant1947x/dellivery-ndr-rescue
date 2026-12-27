import { azureSettings, issuer } from "./azure-voice.js";
import {
  exotelSettings,
  checkExoPhone,
  checkExotelHost,
} from "./exotel-voice.js";
import { normalizeNumber } from "./numbers.js";
import { pathToFileURL } from "node:url";
import { realpathSync } from "node:fs";

async function checkSigningKeys(request) {
  const get = async (url) => {
    const res = await request(url, {
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw Error("Signing service unavailable");
    return res.json();
  };
  const metadata = await get(
    issuer + "/calling/.well-known/acsopenidconfiguration",
  );
  if (
    metadata.issuer !== issuer ||
    metadata.jwks_uri !== issuer + "/calling/keys"
  )
    return false;
  const set = await get(metadata.jwks_uri);
  return set.keys?.some(
    (key) => key.kty === "RSA" && key.kid && key.n && key.e,
  );
}

export async function voiceOps(
  args,
  env,
  request = fetch,
  print = console.log,
  resolve,
) {
  const [command, id, confirm] = args;
  const pilot = !env.TMS_API_KEY;
  const exotel = env.VOICE_PROVIDER === "exotel";
  if (command === "call" || command === "arm") {
    if (
      !pilot ||
      (command === "arm" && !exotel) ||
      args.length !== 3 ||
      confirm !== "--confirm-call" ||
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)
    ) {
      print(
        "A desk call requires one conversation UUID and --confirm-call. Nothing sent.",
      );
      return 2;
    }
  } else if (command !== "check" || args.length !== 1) {
    print("Use voice:check to inspect configuration without placing a call.");
    return 2;
  }
  const config = exotel ? exotelSettings(env) : azureSettings(env);
  const { missing, allowed, base } = config;
  if (!exotel && env.VOICE_PROVIDER !== "azure")
    missing.push("VOICE_PROVIDER=azure or exotel");
  if (env.VOICE_ENABLED !== "true") missing.push("VOICE_ENABLED=true");
  if (pilot) {
    if (!env.DESK_TMS_KEY) missing.push("DESK_TMS_KEY");
    if (!allowed.has(normalizeNumber(env.VOICE_TEST_TO)))
      missing.push("VOICE_TEST_TO on consent list");
    if (!(env.VOICE_PILOT_TOKEN?.length >= 32))
      missing.push("VOICE_PILOT_TOKEN (32+ characters)");
  } else if (!env.OPS_TOKEN) missing.push("OPS_TOKEN");
  const keysOK = await (
    exotel ? checkExoPhone(config, request) : checkSigningKeys(request)
  ).catch(() => false);
  if (exotel && !(await checkExotelHost(config, resolve)))
    missing.push(
      "Exotel calling hostname unavailable. Check the region and API product.",
    );
  if (exotel)
    print(
      keysOK
        ? "Voice-enabled ExoPhone found. Verify remaining free trial credit and " +
            (config.flow ? "App Bazaar flow" : "Legs v2 access") +
            " in Exotel."
        : "Could not verify a voice-enabled ExoPhone. Check trial access, region and API credentials.",
    );
  else
    print(
      keysOK
        ? "Microsoft callback signing keys reachable."
        : "Microsoft callback signing keys unavailable or unexpected.",
    );
  if (missing.length)
    print("Missing or invalid settings\n  " + missing.join("\n  "));
  if (missing.length || !keysOK) {
    print("Telephone check failed. No call requested.");
    return 1;
  }
  if (command === "check") {
    print(
      "Configuration present. Calling permissions, speech and carrier routing still need a live check. No call requested.",
    );
    return 0;
  }
  try {
    const res = await request(
      base + (command === "arm" ? "/api/voice/arm" : "/api/voice/pilot"),
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + env.VOICE_PILOT_TOKEN,
        },
        body: JSON.stringify({ conversation_id: id }),
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      },
    );
    const state = res.status === 202 ? (await res.json()).state : null;
    if (command === "arm" && state === "armed") {
      print(
        "One Exotel call scheduled after 60 seconds of silence. Reply or take over to cancel.",
      );
      return 0;
    }
    if (state === "ringing") {
      print(
        (exotel ? "Exotel" : "Azure") +
          " accepted the call request. Watch the shipment timeline for an answer and check TMS status after confirmation.",
      );
      return 0;
    }
    print("Call request returned HTTP " + res.status + ".");
  } catch {
    print("No verified response to the call request.");
  }
  print(
    "Check the timeline and provider records before taking further action. No automatic retry.",
  );
  return 1;
}

// Releases are addressed through /opt/relay-ndr/current, a directory symlink.
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
)
  process.exitCode = await voiceOps(process.argv.slice(2), process.env);
