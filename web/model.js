export const labels = {
  CUSTOMER_NOT_REACHABLE: "Unreachable",
  ADDRESS_ISSUE: "Address issue",
  COD_NOT_READY: "COD not ready",
  FUTURE_DELIVERY_REQUESTED: "Reschedule",
  CUSTOMER_REFUSED: "Refused",
};
export const languages = {
  en: "English",
  hi: "Hindi",
  hinglish: "Hinglish",
  ta: "Tamil",
};
export const actions = {
  reattempt: "Re-attempt scheduled",
  prepaid: "Payment link sent",
  rto: "Return confirmed",
  address_update: "Address updated",
  opt_out: "Opted out",
  close_politely: "Chat closed",
  manual_close: "Closed by desk",
};
export const money = (n) =>
  "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
export const time = (t) =>
  new Date(t).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Kolkata",
  });
export const date = (t) =>
  new Date(t).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  });
export function age(t) {
  const mins = Math.max(0, Math.floor((Date.now() - t) / 60000));
  return mins < 1
    ? "Now"
    : mins < 60
      ? mins + "m"
      : mins < 1440
        ? Math.floor(mins / 60) + "h"
        : date(t);
}
export function metrics(cases, cost) {
  const resolved = cases.filter((c) => c.status === "resolved");
  const saves = resolved.filter((c) =>
    ["address_update", "reattempt", "prepaid"].includes(c.outcome),
  ).length;
  const durations = resolved
    .map((c) => c.resolved - c.attempted)
    .sort((a, b) => a - b);
  const n = resolved.length;
  const median = n
    ? (durations[Math.floor(n / 2)] + durations[Math.ceil(n / 2) - 1]) / 120000
    : null;
  const messages = cases.reduce((s, c) => s + c.outbound, 0);
  return {
    resolved: n,
    saves,
    median,
    total: cases.length,
    messages,
    spend: messages * cost,
    rate: n ? Math.round((saves * 1000) / n) / 10 : 0,
    replied: cases.filter((c) => c.responded).length,
  };
}
export async function request(path = "", body) {
  const token = sessionStorage.getItem("relay-auth");
  const headers = { "Content-Type": "application/json" };
  if (token && path.startsWith("/desk"))
    headers.Authorization = "Bearer " + token;
  const r = await fetch("/api" + path, {
    headers,
    method: body ? "POST" : "GET",
    body: JSON.stringify(body),
  });
  const json = await r.json();
  if (!r.ok) throw Object.assign(new Error(json.error), { status: r.status });
  return json;
}
