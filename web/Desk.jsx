import React, { useState, useRef, useEffect } from "react";
import {
  Search,
  SlidersHorizontal,
  Check,
  Copy,
  PhoneOff,
  MapPin,
  CalendarClock,
  Banknote,
  PackageX,
  Package,
  ChevronRight,
  ArrowRight,
  Headset,
  Clock3,
  Activity,
  MessageSquare,
  UserRound,
  CheckCircle2,
  Sparkles,
  X,
  Radio,
  Truck,
  ArrowDownUp,
} from "lucide-react";
import {
  actions,
  age,
  date,
  labels,
  languages,
  money,
  time,
  request,
} from "./model";
import { Avatar } from "./Chat";
const reasonIcon = {
  CUSTOMER_NOT_REACHABLE: PhoneOff,
  ADDRESS_ISSUE: MapPin,
  COD_NOT_READY: Banknote,
  FUTURE_DELIVERY_REQUESTED: CalendarClock,
  CUSTOMER_REFUSED: PackageX,
};
export function Reason({ reason }) {
  const Icon = reasonIcon[reason] || Package;
  return (
    <span className="reason">
      <Icon />
      {labels[reason] || reason}
    </span>
  );
}
export function Select({ label, value, set, options, any }) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => set(e.target.value)}>
        {any && <option value="">All {any}</option>}
        {Object.entries(options).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Inbox({ cases, selected, onPick }) {
  const [query, setQuery] = useState(""),
    [tab, setTab] = useState("all"),
    [reason, setReason] = useState(""),
    [lang, setLang] = useState(""),
    [brand, setBrand] = useState(""),
    [filters, setFilters] = useState(false),
    [oldest, setOldest] = useState(false),
    [limit, setLimit] = useState(60);
  const brands = Object.fromEntries(
    [...new Set(cases.map((c) => c.brand))].sort().map((b) => [b, b]),
  );
  const rows = cases.filter(
    (c) =>
      (!lang || c.lang === lang) &&
      (!reason || reason === c.reason) &&
      (!brand || brand === c.brand) &&
      [c.name, c.awb, c.brand, c.city]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  );
  const human = (c) => ["human", "review"].includes(c.status);
  const filtered = rows.filter(
    (c) => tab === "all" || (tab === "human" ? human(c) : c.status === tab),
  );
  if (oldest) filtered.reverse();
  const reset = () => {
    setLang("");
    setReason("");
    setBrand("");
    setQuery("");
    setTab("all");
    setOldest(false);
  };
  return (
    <aside className="inbox">
      <div className="search-panel">
        <div className="row">
          <h2>
            Conversations <span className="counter">{filtered.length}</span>
          </h2>
          <div className="grow" />
          <button
            title={oldest ? "Newest first" : "Oldest first"}
            aria-label="Change sort order"
            className={"icon " + (oldest ? "pressed" : "")}
            onClick={() => setOldest(!oldest)}
          >
            <ArrowDownUp size={16} />
          </button>
          <button
            title="Filter conversations"
            aria-label="Filter conversations"
            className={
              "icon " + (filters || lang || reason || brand ? "pressed" : "")
            }
            onClick={() => setFilters(!filters)}
          >
            <SlidersHorizontal size={17} />
          </button>
        </div>
        <div className="search">
          <Search size={16} />
          <input
            placeholder="Search name, AWB or brand"
            aria-label="Search conversations"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button aria-label="Clear search" onClick={() => setQuery("")}>
              <X size={14} />
            </button>
          )}
        </div>
        {filters && (
          <div className="filter-box">
            <Select
              label="Reason"
              value={reason}
              set={setReason}
              options={labels}
              any="reasons"
            />
            <Select
              label="Language"
              value={lang}
              set={setLang}
              options={languages}
              any="languages"
            />
            <Select
              label="Brand"
              value={brand}
              set={setBrand}
              options={brands}
              any="brands"
            />
            <div className="row">
              <button onClick={reset}>Clear filters</button>
              <button className="btn primary" onClick={() => setFilters(false)}>
                Done
              </button>
            </div>
          </div>
        )}
        <div className="tabs">
          {[
            ["all", "All"],
            ["active", "AI active"],
            ["human", "Needs you"],
            ["resolved", "Resolved"],
          ].map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={key === tab ? "selected" : ""}
            >
              {label}
              {key === "human" && <small>{rows.filter(human).length}</small>}
            </button>
          ))}
        </div>
      </div>
      <div className="scroll">
        {filtered.slice(0, limit).map((c) => (
          <button
            className={"case " + (c.id === selected ? "current" : "")}
            key={c.id}
            onClick={() => onPick(c.id)}
          >
            <div className="portrait">
              <Avatar c={c} />
              <i className={c.status} />
            </div>
            <div className="grow">
              <div className="row">
                <b>{c.name}</b>
                <time>{age(c.updated)}</time>
              </div>
              <div className="preview">{c.preview}</div>
              <div className="meta">
                <Reason reason={c.reason} />
                <span>{c.brand}</span>
                {human(c) && <Headset className="needs" size={14} />}
              </div>
            </div>
          </button>
        ))}
        {limit < filtered.length && (
          <button className="more" onClick={() => setLimit(limit + 60)}>
            Load more
          </button>
        )}
        {!filtered.length && (
          <div className="empty">
            No conversations here.
            <button className="btn" onClick={reset}>
              Clear filters
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
function Next({ c }) {
  const proposal = c.proposal;
  const body = proposal?.body;
  const slot = body?.date && date(body.date) + " · " + body.slot;
  const descriptor = {
    reattempt: slot,
    address_update: body?.city + " · " + body?.pincode,
    prepaid: "COD to prepaid",
    rto: "Return to origin",
  };
  let state = ["Waiting for a reply", "One reminder if unanswered"];
  if (c.reminded)
    state = [
      "Reminder sent",
      c.canCall ? "Browser call available" : "Awaiting response",
    ];
  if (c.responded) state = ["Customer replied", "Waiting for further details"];
  if (c.voice?.state === "ringing")
    state = [
      "Calling customer",
      c.voice.channel === "phone" ? "Telephone" : "Browser voice",
    ];
  if (c.voice?.state === "connected")
    state = ["Connected", "Voice menu active"];
  if (c.voice?.state === "returned to chat")
    state = ["Back in chat", "Waiting for address"];
  if (proposal) state = ["Awaiting confirmation", descriptor[c.draft]];
  if (c.status === "human")
    state = ["Assigned to desk", "Automated replies paused"];
  if (c.status === "resolved")
    state = [
      actions[c.outcome],
      c.suppressed ? "Further messages blocked" : "Conversation resolved",
    ];
  if (c.pending) state = ["Verifying update", "Check the TMS before acting"];
  return (
    <div className={"next " + c.status}>
      <div className="nexticon">
        {c.status === "resolved" ? (
          <CheckCircle2 />
        ) : c.status === "human" ? (
          <Headset />
        ) : (
          <Clock3 />
        )}
      </div>
      <div>
        <b>{state[0]}</b>
        <p>{state[1]}</p>
      </div>
    </div>
  );
}
function Receipt({ c }) {
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function check() {
    setBusy(true);
    setError("");
    try {
      setResult(await request("/desk/" + c.id + "/verify"));
    } catch {
      setError("Couldn’t read this shipment. Please retry.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="receipt">
      <button className="link" type="button" onClick={check} disabled={busy}>
        <Truck size={14} />
        {busy
          ? "Checking TMS…"
          : result
            ? "Refresh TMS status"
            : "Check TMS status"}
      </button>
      {error && <span role="alert">{error}</span>}
      {result && (
        <div role="status">
          <b>
            {result.status.replaceAll("_", " ")} ·{" "}
            {result.payment.replaceAll("_", " ")}
          </b>
          {result.next?.date && (
            <span>
              {result.next.date} · {result.next.slot}
            </span>
          )}
          <span>
            {result.events.at(-1)?.event.replaceAll("_", " ")} ·{" "}
            {time(result.checked)} IST
          </span>
        </div>
      )}
    </div>
  );
}
export function Details({ c, close, open }) {
  const [copied, setCopied] = useState(false);
  const [full, setFull] = useState(false);
  const items = c.timeline
    .filter((e) => full || !e.role)
    .slice()
    .reverse();
  return (
    <aside className={"details " + (open ? "shown" : "")}>
      <div className="detail-top">
        <div className="row">
          <h2>Shipment details</h2>
          <div className="grow" />
          <button
            className="icon mobile-details"
            aria-label="Close shipment details"
            onClick={close}
          >
            <X />
          </button>
        </div>
        <div className="parcel">
          <div className="sym blue">
            <Package />
          </div>
          <div className="grow">
            <b>{c.brand}</b>
            <span>{c.item}</span>
          </div>
        </div>
        <dl>
          {[
            [
              "AWB",
              <button
                className="awb"
                title="Copy AWB"
                onClick={async () => {
                  await navigator.clipboard.writeText(c.awb);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
              >
                {c.awb}
                {copied ? <Check size={13} /> : <Copy size={13} />}
              </button>,
            ],
            ["Destination", c.city],
            [
              "Payment",
              c.outcome === "prepaid"
                ? "Link sent"
                : "COD · " + money(c.amount),
            ],
            ["Attempt", "#" + c.attempt],
            ["Failure reason", <Reason reason={c.reason} />],
          ].map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <Next c={c} />
        <Receipt key={c.id + c.outcome} c={c} />
      </div>
      <div className="history">
        <div className="row">
          <h2>Timeline</h2>
          <button className="link" onClick={() => setFull(!full)}>
            {full ? "Key events" : "All events"}
            <ChevronRight size={13} />
          </button>
        </div>
        <ol>
          {items.map((e, i) => {
            const Icon = e.role
              ? MessageSquare
              : e.label.includes("failed")
                ? Truck
                : e.label.includes("acknowledged")
                  ? CheckCircle2
                  : e.label.includes("confirmation")
                    ? Clock3
                    : Activity;
            return (
              <li key={i}>
                <div className="node">
                  <Icon size={13} />
                </div>
                <div>
                  <b>
                    {e.label ||
                      {
                        agent: "Relay AI",
                        customer: "Customer",
                        operator: "Desk agent",
                      }[e.role]}
                  </b>
                  {e.role && <p>{e.text}</p>}
                  <time>
                    {date(e.at)}, {time(e.at)} IST
                  </time>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </aside>
  );
}

export function Assignment({ close, create, busy, error }) {
  const [reason, setReason] = useState("CUSTOMER_NOT_REACHABLE"),
    [lang, setLang] = useState("");
  const ref = useRef();
  useEffect(() => {
    ref.current.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current && !busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          create({ reason, lang: lang || null });
        }}
      >
        <div className="row">
          <span className="sym purple">
            <Truck />
          </span>
          <button
            type="button"
            className="icon"
            onClick={close}
            disabled={busy}
            aria-label="Close"
          >
            <X />
          </button>
        </div>
        <h2>Next shipment</h2>
        <p>
          Assign an open NDR from the Dellivery TMS sandbox to this inbox.
          Confirmed changes update its courier record.
        </p>
        <Select
          label="Failure reason"
          value={reason}
          set={setReason}
          options={labels}
        />
        <Select
          label="Starting language"
          value={lang}
          set={setLang}
          options={{ "": "Customer preference", ...languages }}
        />
        {error && <p role="alert">{error}</p>}
        <button className="btn primary" disabled={busy}>
          {busy ? "Assigning…" : "Open shipment"} <ArrowRight />
        </button>
      </form>
    </dialog>
  );
}

export function Connect({ close, link }) {
  const ref = useRef();
  const [error, setError] = useState(""),
    [waiting, setWaiting] = useState(false);
  useEffect(() => {
    ref.current.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        if (waiting) e.preventDefault();
        else close();
      }}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const fields = new FormData(e.currentTarget);
          setWaiting(true);
          try {
            await link({
              awb: fields.get("awb").trim(),
              tms_api_key: fields.get("key").trim(),
            });
          } catch (err) {
            setError(err.message);
            setWaiting(false);
          }
        }}
      >
        <div className="row">
          <span className="sym green">
            <Radio />
          </span>
          <button
            type="button"
            className="icon"
            disabled={waiting}
            onClick={close}
            aria-label="Close"
          >
            <X />
          </button>
        </div>
        <h2>Connect a TMS tenant</h2>
        <p>
          Open a shipment with a test tenant key. Confirmed actions update that
          tenant in the hosted TMS. Use synthetic data only.
        </p>
        <label>
          Sandbox API key
          <input
            required
            type="password"
            autoComplete="off"
            name="key"
            placeholder="Test tenant key"
          />
        </label>
        <label>
          Open shipment AWB
          <input required name="awb" autoComplete="off" placeholder="DLV…" />
        </label>
        <p>
          The key is encrypted on the server for retries. Desk access expires in
          two hours or when you disconnect.
        </p>
        {error && <p role="alert">{error}</p>}
        <button className="btn primary" disabled={waiting}>
          {waiting ? "Reading shipment…" : "Open tenant inbox"}
          <ArrowRight />
        </button>
      </form>
    </dialog>
  );
}
