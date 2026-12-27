import React from "react";
import {
  MessagesSquare,
  Timer,
  CheckCircle2,
  IndianRupee,
  LifeBuoy,
  ArrowUpRight,
} from "lucide-react";
import { metrics, money, labels, languages } from "./model";

function Stat({ icon: Icon, tone, label, value, sub }) {
  return (
    <div className="stat">
      <div className={"sym " + tone}>
        <Icon />
      </div>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        <small>{sub}</small>
      </div>
    </div>
  );
}
export function Metrics({ cases, cost }) {
  const m = metrics(cases, cost);
  return (
    <section className="stats">
      <Stat
        icon={MessagesSquare}
        tone="blue"
        label="Contacted"
        value={m.total}
        sub={m.replied + " replied"}
      />
      <Stat
        icon={CheckCircle2}
        tone="green"
        label="Resolved"
        value={m.resolved}
        sub={m.total - m.resolved + " still open"}
      />
      <Stat
        icon={LifeBuoy}
        tone="purple"
        label="Rescue rate"
        value={m.resolved ? m.rate + "%" : "—"}
        sub={m.saves + " of " + m.resolved + " resolved"}
      />
      <Stat
        icon={Timer}
        tone="orange"
        label="Median resolution"
        value={m.median === null ? "—" : Math.round(m.median) + " min"}
        sub="From first failure"
      />
      <Stat
        icon={IndianRupee}
        tone="teal"
        label="Cost per rescue"
        value={m.saves ? "₹" + (m.spend / m.saves).toFixed(2) : "—"}
        sub="Messaging estimate"
      />
    </section>
  );
}
function Breakdown({ title, cases, values, field }) {
  return (
    <section className="sheet">
      <h2>{title}</h2>
      <div className="barrow small">
        <span>Segment</span>
        <div>Rescued / contacted</div>
        <span>Rate</span>
      </div>
      {Object.entries(values).map(([key, label]) => {
        const rows = cases.filter((c) => c[field] === key),
          m = metrics(rows, 0);
        const rate = m.total ? Math.round((m.saves / m.total) * 100) : 0;
        return (
          <div className="barrow" key={key}>
            <span>{label}</span>
            <div>
              <div className="bar">
                <i style={{ width: rate + "%" }} />
              </div>
              {m.saves} / {m.total}
            </div>
            <b>{rate}%</b>
          </div>
        );
      })}
    </section>
  );
}
export default function Insights({ cases, cost, onDesk }) {
  const m = metrics(cases, cost);
  const onTime = cases.filter((c) => c.created - c.attempted <= 1800000).length;
  return (
    <main className="insights">
      <div className="sheet impact">
        <div>
          <span>Potential freight avoided</span>
          <h1>
            {money(m.saves * 150)} – {money(m.saves * 200)}
          </h1>
          <p>
            At ₹150–200 per return, if every recovery prevents an RTO. Reconcile
            with final courier scans before claiming savings.
          </p>
        </div>
        <div>
          <span>Outreach within 30 minutes</span>
          <h1>{m.total ? Math.round((onTime / m.total) * 100) : 0}%</h1>
          <p>
            {onTime} of {m.total} shipments contacted on time
          </p>
        </div>
        <div>
          <span>Estimated message spend</span>
          <h1>{money(m.spend)}</h1>
          <p>
            {m.messages} outbound messages × {money(cost)}. Excludes hosting and
            labour.
          </p>
        </div>
      </div>
      <Breakdown
        title="Recovery by failure reason"
        cases={cases}
        values={labels}
        field="reason"
      />
      <Breakdown
        title="Recovery by language"
        cases={cases}
        values={languages}
        field="lang"
      />
      <div className="sheet definitions">
        <h2>What counts as a rescue?</h2>
        <p>
          A confirmed re-attempt, address correction or payment link
          acknowledged by the transport system. Payment may still be pending.
          The headline rate uses resolved cases. The breakdowns include open
          shipments so you can spot a backlog.
        </p>
        <button className="btn" onClick={onDesk}>
          Back to inbox
          <ArrowUpRight />
        </button>
      </div>
    </main>
  );
}
