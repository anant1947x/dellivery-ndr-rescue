import React, { useState, useEffect, useRef } from "react";
import {
  ArrowLeft,
  CheckCheck,
  Headset,
  ChevronDown,
  SendHorizontal,
  SquareArrowOutUpRight,
  Package,
  Languages,
  CheckCircle2,
  Sparkles,
  MessageCircle,
  PhoneCall,
  ShieldCheck,
} from "lucide-react";
import Voice, { activeVoice } from "./Voice";
import { actions, date, languages, time, request } from "./model";

export function Avatar({ c }) {
  const name = c.name || "Customer";
  const initials = name
    .split(" ")
    .slice(0, 2)
    .map((s) => s[0])
    .join("");
  return (
    <span className={"avatar tone" + ((name.charCodeAt(0) + name.length) % 6)}>
      {initials}
    </span>
  );
}
export function Status({ c }) {
  const state = {
    active: "Agent active",
    human: "Human desk",
    resolved: "Resolved",
    writing: "Updating TMS",
    review: "Needs review",
  }[c.status];
  return (
    <span className={"status " + c.status}>
      <i />
      {state}
    </span>
  );
}

function suggestions(c) {
  if (c.draft)
    return {
      hi: ["हाँ, सही है", "नहीं"],
      ta: ["ஆம், சரி", "இல்லை"],
      hinglish: ["Haan sahi hai", "Nahi"],
      en: ["Yes, confirm", "Change"],
    }[c.lang];
  const options = {
    ADDRESS_ISSUE: [
      "Flat 8, Park Road, near City Library, 560038",
      "House 12, Lake Road, near School, 999999",
    ],
    COD_NOT_READY: ["Send a UPI link", "Kal shaam", "ஆன்லைனில் செலுத்தலாமா?"],
    CUSTOMER_REFUSED: ["Return it", "I want it tomorrow morning"],
  };
  return (
    options[c.reason] || [
      "Tomorrow morning",
      "Kal shaam",
      "कल दोपहर",
      "நாளை மாலை",
    ]
  );
}
export function Thread({ c, customer = false }) {
  const log = useRef();
  useEffect(() => {
    log.current.scrollTop = log.current.scrollHeight;
  }, [c.id, c.timeline.length]);
  const messages = c.timeline.filter((e) => e.role);
  return (
    <div className="thread" ref={log} role="log" aria-live="polite">
      {messages.map((m, i) => {
        const own = customer ? m.role === "customer" : m.role !== "customer";
        const day = date(m.at);
        return (
          <React.Fragment key={i}>
            {(!i || date(messages[i - 1].at) !== day) && (
              <div className="date">
                {date(Date.now()) === day ? "Today" : day}
              </div>
            )}
            <div className={"bubble " + (own ? "own" : "other")}>
              {!customer && own && (
                <strong>
                  {m.role === "operator" ? (
                    <>
                      <Headset /> Desk agent
                    </>
                  ) : (
                    <>
                      <Sparkles /> Relay AI
                    </>
                  )}
                </strong>
              )}
              <div dir="auto">
                {m.text}
                <small>
                  {time(m.at)}
                  {own && <CheckCheck />}
                </small>
              </div>
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
}
export function Composer({ c, act, busy, customer = false }) {
  const [text, setText] = useState("");
  const [asUser, setAsUser] = useState(false);
  const human = c.status === "human";
  const mode = human && !customer && !asUser ? "send" : "customer";
  const input = useRef();
  const submit = async (value) => {
    if (!value.trim() || busy) return;
    // A slow desk refresh may finish after the customer has started typing
    // their next answer. Clear only this send, and preserve any newer draft.
    const fromComposer = value === text;
    if (fromComposer) setText("");
    input.current?.focus();
    const accepted = await act(mode, value.trim());
    if (!accepted && fromComposer) setText((next) => next || value);
  };
  if (["resolved", "writing", "review"].includes(c.status))
    return (
      <div className="closed">
        <CheckCircle2 size={17} />
        {customer
          ? "Conversation closed"
          : actions[c.outcome] || "Waiting for the transport system"}
        {customer && !c.suppressed && (
          <button
            className="chip"
            disabled={busy}
            onClick={() => act("customer", "STOP")}
          >
            STOP
          </button>
        )}
      </div>
    );
  if (c.operatorOnly && !human)
    return (
      <div className="closed">
        Waiting for the customer. Take over to reply.
      </div>
    );
  return (
    <div className="composer">
      {!customer && (
        <div className="suggestions">
          {c.canCall && (
            <button
              className="chip skip"
              title="Call in the customer’s browser"
              disabled={busy}
              onClick={() => act("call")}
            >
              <PhoneCall size={13} /> Browser call
            </button>
          )}
          {c.canRemind && (
            <button
              className="chip"
              disabled={busy}
              onClick={() => act("remind")}
            >
              Send reminder
            </button>
          )}
          {c.operatorOnly ? (
            <span className="as">Reply as operator</span>
          ) : human ? (
            <button className="as" onClick={() => setAsUser(!asUser)}>
              Reply as {asUser ? "customer" : "operator"}{" "}
              <ChevronDown size={14} />
            </button>
          ) : (
            <span className="as">Customer</span>
          )}
          {!c.operatorOnly &&
            (!human || asUser) &&
            [...suggestions(c), "STOP"].map((x) => (
              <button
                disabled={busy}
                key={x}
                className="chip"
                onClick={() => submit(x)}
              >
                {x}
              </button>
            ))}
          {human && !asUser && (
            <button className="chip" onClick={() => act("close")}>
              Close case
            </button>
          )}
        </div>
      )}
      <form
        className="compose-row"
        onSubmit={(e) => {
          e.preventDefault();
          submit(text);
        }}
      >
        <input
          ref={input}
          maxLength={1200}
          value={text}
          placeholder={
            customer
              ? "Message"
              : mode === "send"
                ? "Reply to " + c.name + "…"
                : "Type as customer…"
          }
          aria-label="Message"
          onChange={(e) => setText(e.target.value)}
        />
        <button
          type="submit"
          className="send"
          aria-label="Send message"
          disabled={busy || !text.trim()}
        >
          <SendHorizontal size={18} />
        </button>
      </form>
    </div>
  );
}

export function Chat({ c, act, busy, back, showDetails }) {
  return (
    <section className="chat">
      <div className="chathead">
        <button
          className="icon mobile"
          aria-label="Back to conversations"
          onClick={back}
        >
          <ArrowLeft />
        </button>
        <Avatar c={c} />
        <div className="grow">
          <h2>{c.name}</h2>
          <div className="sub">
            <Status c={c} />
            <span className="lang">
              <Languages size={14} />
              {languages[c.lang]}
            </span>
          </div>
        </div>
        <button
          className="icon mobile-details"
          title="Shipment details"
          aria-label="Shipment details"
          onClick={showDetails}
        >
          <Package size={19} />
        </button>
        <a
          className="icon"
          href={"/#chat/" + (c.customerId || c.id)}
          target="_blank"
          rel="noreferrer"
          title="Open customer chat"
          aria-label="Open customer chat"
        >
          <SquareArrowOutUpRight size={17} />
        </a>
        {["active", "human"].includes(c.status) && (
          <button
            className="btn take"
            disabled={busy}
            onClick={() => act(c.status === "active" ? "take" : "release")}
          >
            {c.status === "active" ? (
              <>
                <Headset />
                Take over
              </>
            ) : (
              <>
                <Sparkles />
                Resume AI
              </>
            )}
          </button>
        )}
      </div>
      {activeVoice(c) ? (
        <Voice key={c.id} {...{ c, act, busy }} />
      ) : (
        <>
          <Thread c={c} />
          <Composer key={c.id + c.status} {...{ c, act, busy }} />
        </>
      )}
    </section>
  );
}
export function Customer({ id }) {
  const [c, setC] = useState(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const path = "/chat/" + encodeURIComponent(id);
  const version = useRef(0);
  const pending = useRef(false);
  async function sync(payload) {
    if (!payload && pending.current) return;
    const n = ++version.current;
    try {
      const result = await request(path, payload);
      if (n !== version.current) return;
      setC(result);
      setError("");
      return true;
    } catch (e) {
      if (n !== version.current) return false;
      if (e.status === 404) {
        setC(null);
        setError("This chat link is no longer active.");
      } else setError(e.message);
      return false;
    }
  }
  useEffect(() => {
    sync();
    const timer = setInterval(() => sync(), 3000);
    return () => clearInterval(timer);
  }, []);
  async function act(op, t) {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    try {
      return await sync(op === "voice" ? { voice: t } : { text: t });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <main className="customer">
      <section className="chat">
        <div className="chathead">
          <div className="avatar">
            <MessageCircle size={22} />
          </div>
          <div>
            <h2>
              Dellivery <ShieldCheck size={17} />
            </h2>
            <span>{c?.brand} · Delivery support</span>
          </div>
        </div>
        {error && <div className="error">{error}</div>}
        {c &&
          (activeVoice(c) ? (
            <Voice {...{ c, act, busy }} />
          ) : (
            <>
              <Thread c={c} customer />
              <Composer customer c={c} busy={busy} act={act} />
            </>
          ))}
      </section>
    </main>
  );
}
