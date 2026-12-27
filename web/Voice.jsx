import React, { useEffect, useState, useRef } from "react";
import {
  Phone,
  PhoneOff,
  PhoneIncoming,
  AudioLines,
  Volume2,
  VolumeX,
} from "lucide-react";
import { languages } from "./model";

export function activeVoice(c) {
  return (
    c.voice?.channel === "browser" &&
    ["ringing", "connected"].includes(c.voice.state)
  );
}

export default function Voice({ c, act, busy }) {
  const v = c.voice;
  const ringing = v.state === "ringing";
  const [muted, mute] = useState(false);
  const [failed, fail] = useState(false);
  const owner = useRef(false);
  const synth = window.speechSynthesis;
  function play() {
    if (!synth || !window.SpeechSynthesisUtterance) {
      fail(true);
      return;
    }
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(v.spoken);
    utterance.lang = v.locale;
    const voice = synth
      .getVoices()
      .find((x) => x.lang.replace("_", "-") === v.locale);
    if (voice) utterance.voice = voice;
    utterance.rate = 0.96;
    utterance.onerror = (e) => {
      if (!["canceled", "interrupted"].includes(e.error)) fail(true);
    };
    utterance.onstart = () => fail(false);
    synth.speak(utterance);
  }
  useEffect(() => {
    if (!ringing && owner.current && !muted) play();
    return () => {
      if (owner.current) synth?.cancel();
    };
  }, [v.seq, muted, ringing]);
  function send(input) {
    if (busy) return;
    owner.current = true;
    synth?.cancel();
    act("voice", input);
  }
  return (
    <div className="call-area" aria-label="Browser voice call">
      <section className="phone-panel">
        <div className={"phone-seal " + (ringing ? "pulse" : "")}>
          {ringing ? <PhoneIncoming /> : <AudioLines />}
        </div>
        <span className="phone-meta">
          {ringing ? "Incoming call" : "Connected"} · {languages[c.lang]} ·
          Browser
        </span>
        <h2>Dellivery</h2>
        {ringing ? (
          <p>
            One reminder went unanswered. Answer here to try the voice menu.
            This demo uses your browser speaker.
          </p>
        ) : (
          <>
            <p aria-live="polite">{v.prompt}</p>
            <div className="dial-options">
              {v.options.map(({ digit, label }) => (
                <button
                  key={digit}
                  disabled={busy}
                  onClick={() => send({ seq: v.seq, digit })}
                >
                  <b>{digit}</b>
                  {label}
                </button>
              ))}
            </div>
            {failed && (
              <small>
                Speech unavailable on this device. Use the keypad below the
                prompt.
              </small>
            )}
          </>
        )}
        <div className="call-actions">
          {ringing ? (
            <button
              className="pick-up"
              disabled={busy}
              onClick={() => send("answer")}
            >
              <Phone /> Answer
            </button>
          ) : (
            <>
              <button
                aria-label={muted ? "Unmute" : "Mute"}
                onClick={() => {
                  owner.current = true;
                  mute(!muted);
                }}
              >
                {muted ? <VolumeX /> : <Volume2 />}
              </button>
              <button
                disabled={busy || muted}
                onClick={() => {
                  owner.current = true;
                  play();
                }}
              >
                Replay
              </button>
            </>
          )}
          <button
            className="hang-up"
            disabled={busy}
            onClick={() => send("end")}
          >
            <PhoneOff />
            {ringing ? "Decline" : "End call"}
          </button>
        </div>
        {ringing && (
          <button
            className="call-stop"
            disabled={busy}
            onClick={() => act("customer", "STOP")}
          >
            Stop all messages and calls
          </button>
        )}
      </section>
    </div>
  );
}
