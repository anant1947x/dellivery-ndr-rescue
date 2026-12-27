import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ChartNoAxesColumn,
  Inbox as InboxIcon,
  Plus,
  PhoneCall,
  Radio,
  LockKeyhole,
  RefreshCw,
  X,
} from "lucide-react";
import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import "@fontsource-variable/noto-sans-devanagari";
import "@fontsource-variable/noto-sans-tamil";
import "./style.css";
import { Inbox, Scenario, Details, Connect } from "./Desk";
import { Chat, Customer } from "./Chat";
import Insights, { Metrics } from "./Insights";
import { request } from "./model";

function App() {
  const [data, setData] = useState(),
    [current, setCurrent] = useState(),
    [view, setView] = useState("desk"),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [modal, setModal] = useState(false),
    [inboxVersion, setInboxVersion] = useState(0),
    [open, setOpen] = useState(false),
    [mobile, setMobile] = useState(false),
    [epoch, setEpoch] = useState(0);
  const selected = useRef(),
    action = useRef(0);
  function report(e) {
    setError(e.message);
  }
  async function sync() {
    const n = ++action.current;
    try {
      const d = await request("/desk");
      if (n !== action.current) return;
      setData(d);
      const id = d.cases.some((x) => x.id === selected.current)
        ? selected.current
        : d.cases[0]?.id;
      if (!id) return;
      selected.current = id;
      const c = await request("/desk/" + id);
      if (n === action.current && id === selected.current) setCurrent(c);
    } catch (e) {
      report(e);
    }
  }
  useEffect(() => {
    sync();
    const timer = setInterval(() => {
      if (!document.hidden) sync();
    }, 5000);
    return () => clearInterval(timer);
  }, [epoch]);
  async function pick(id) {
    ++action.current;
    selected.current = id;
    setOpen(false);
    setMobile(true);
    setError("");
    try {
      const c = await request("/desk/" + id);
      if (id === selected.current) setCurrent(c);
    } catch (e) {
      report(e);
    }
  }
  async function act(op, text, scenario) {
    if (busy || (!scenario && current?.id !== selected.current)) return false;
    setBusy(true);
    setError("");
    action.current++;
    const id = current?.id;
    try {
      const c = await request(
        "/desk" + (scenario ? "" : "/" + id),
        scenario || { op, text },
      );
      if (scenario) {
        setInboxVersion((n) => n + 1);
        setModal(false);
        setView("desk");
        setMobile(true);
        selected.current = c.id;
        setOpen(false);
      }
      if (c.id === selected.current) setCurrent(c);
      action.current++;
      await sync();
      return true;
    } catch (e) {
      report(e);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const demo = data?.mode === "demo";
  const linked = data?.mode === "sandbox";
  async function link(payload) {
    const result = await request(
      payload ? "/sandbox" : "/sandbox/disconnect",
      payload || {},
    );
    action.current++;
    selected.current = result.id;
    setModal(false);
    setView("desk");
    setMobile(!!result.id);
    setOpen(false);
    setCurrent(null);
    setData(null);
    setError("");
    await sync();
  }
  if (!data && error === "Authentication required")
    return (
      <div className="login">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sessionStorage.setItem("relay-auth", e.target.elements.token.value);
            setError("");
            setEpoch(epoch + 1);
          }}
        >
          <LockKeyhole />
          <h2>Operator sign in</h2>
          <input
            type="password"
            aria-label="Access token"
            name="token"
            placeholder="Access token"
            required
          />
          <button className="primary btn">Open desk</button>
        </form>
      </div>
    );
  return (
    <div className={"app " + (mobile ? "inchat" : "")}>
      <header>
        <div className="logo">
          <img src="/mark.svg" alt="" />
          Relay
        </div>
        <span className="divider" />
        <nav>
          <button
            className={view === "desk" ? "selected" : ""}
            onClick={() => {
              setView("desk");
              setMobile(false);
            }}
          >
            <InboxIcon />
            Rescue desk
          </button>
          <button
            className={view === "insights" ? "selected" : ""}
            onClick={() => {
              setView("insights");
              setMobile(false);
            }}
          >
            <ChartNoAxesColumn />
            Insights
          </button>
        </nav>
        <div className="grow" />
        <span
          className={"system " + data?.feed.state}
          title={
            demo
              ? "Simulated TMS with isolated demo data"
              : "Last scan · " + data?.feed.count + " records"
          }
        >
          <i />
          {linked
            ? "Sandbox connected"
            : demo
              ? "Demo mode"
              : data
                ? "TMS " + data.feed.state
                : "Connecting"}
        </span>
        {demo && (
          <button
            className="btn connect voice-btn"
            title="Voice demo"
            aria-label="Voice demo"
            onClick={() => setModal("voice")}
          >
            <PhoneCall />
            <span>Voice demo</span>
          </button>
        )}
        {data?.canConnect && (
          <button
            title={linked ? "Disconnect" : "Connect sandbox"}
            aria-label={linked ? "Disconnect" : "Connect sandbox"}
            className="btn connect"
            onClick={() =>
              linked ? link().catch(report) : setModal("connect")
            }
          >
            <Radio />
            <span>{linked ? "Disconnect" : "Connect sandbox"}</span>
          </button>
        )}
        {demo ? (
          <button
            aria-label="New simulation"
            className="primary btn create"
            onClick={() => setModal(true)}
          >
            <Plus />
            <span>New simulation</span>
          </button>
        ) : (
          <button className="icon" onClick={sync}>
            <RefreshCw size={16} />
          </button>
        )}
        <div title="Operations desk" className="account">
          OP
        </div>
      </header>
      {error && (
        <div className="error">
          {error}
          <button onClick={() => setError("")}>
            <X size={15} />
          </button>
        </div>
      )}
      {data && (
        <>
          <Metrics {...data} />
          {view === "desk" ? (
            <main className="workspace">
              <Inbox
                key={data.mode + inboxVersion}
                cases={data.cases}
                selected={current?.id}
                onPick={pick}
              />
              {current ? (
                <>
                  <Chat
                    c={current}
                    act={act}
                    busy={busy}
                    back={() => setMobile(false)}
                    showDetails={() => setOpen(true)}
                  />
                  <Details
                    key={current.id}
                    c={current}
                    open={open}
                    close={() => setOpen(false)}
                  />
                </>
              ) : (
                <div className="empty">Waiting for conversations…</div>
              )}
            </main>
          ) : (
            <Insights {...data} onDesk={() => setView("desk")} />
          )}
        </>
      )}
      {modal === "connect" && (
        <Connect close={() => setModal(false)} link={link} />
      )}
      {(modal === true || modal === "voice") && (
        <Scenario
          voiceDemo={modal === "voice"}
          close={() => setModal(false)}
          create={(s) => act(null, null, s)}
          busy={busy}
        />
      )}
    </div>
  );
}
const id = location.hash.match(/^#chat\/([a-f0-9-]{36})$/)?.[1];
createRoot(document.getElementById("root")).render(
  id ? <Customer id={id} /> : <App />,
);
