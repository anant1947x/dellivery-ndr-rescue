import { Tms } from "./tms.js";
import { randomUUID } from "node:crypto";
import { begin, receive, record } from "../agent/flow.js";
import { istDate, validDate } from "../agent/understand.js";

export const demoApi = {
  id: "simulation",
  check: async (p) =>
    /^[1-9]\d{5}$/.test(p) && !["999999", "123456"].includes(p),
  write: async () => ({ ok: true }),
};
export const reasons = [
  "CUSTOMER_NOT_REACHABLE",
  "ADDRESS_ISSUE",
  "COD_NOT_READY",
  "FUTURE_DELIVERY_REQUESTED",
  "CUSTOMER_REFUSED",
];
const names = [
  "Aarav Mehta",
  "Priya Nair",
  "Karthik Rajan",
  "Nisha Verma",
  "Rohan Shah",
  "Divya Iyer",
  "Kabir Singh",
  "Meera Rao",
  "Neha Das",
  "Aditya Batra",
  "Ananya Sen",
  "Ravi Kumar",
  "Siddharth Kapoor",
  "Tara Patel",
  "Isha Jain",
  "Arjun Rao",
];
const brands = [
  "boAt",
  "Mamaearth",
  "Wakefit",
  "The Souled Store",
  "Snitch",
  "Plum",
  "Sugar Cosmetics",
  "Bewakoof",
];
const cities = [
  "Mumbai",
  "Bengaluru",
  "Chennai",
  "Delhi",
  "Ahmedabad",
  "Pune",
  "Lucknow",
  "Hyderabad",
];
export function example(i, now, reason = reasons[i % 5], lang = "en") {
  const n = i % names.length,
    b = i % brands.length,
    uid = randomUUID();
  return {
    ndr_id: uid,
    awb:
      "DLV" +
      (i < 100
        ? String(784290361 + i * 783)
        : String(Math.floor(100000000 + Math.random() * 900000000))),
    reason_code: reason,
    brand: brands[b],
    attempt_no: i % 3 === 2 ? 2 : 1,
    attempted_at: new Date(now - 420000).toISOString(),
    payment_mode: "COD",
    cod_amount: [1499, 849, 2299, 1199, 999, 599, 1899, 749][b],
    customer: { name: names[n], preferred_language: lang },
    address: { city: cities[b] },
    items: [
      {
        name: [
          "Airdopes 141",
          "Vitamin C serum",
          "Memory foam pillow",
          "Oversized tee",
          "Oxford shirt",
          "Face wash",
          "Lip tint",
          "Cotton hoodie",
        ][b],
      },
    ],
  };
}
export function nextDate(now) {
  return [1, 2, 3].map((i) => istDate(now, i)).find((d) => validDate(d, now));
}
export async function seed(scope, save, now) {
  for (let i = 0; i < 56; i++) {
    const age = i < 8 ? i * 90000 + 120000 : (12 + i * 4) * 60000;
    const end = now - age,
      start = end - (i < 8 ? 4 : 3 + ((i * 7) % 24)) * 60000;
    const reason = reasons[i % 5],
      lang = ["en", "en", "ta", "hi", "en", "en", "hinglish", "en"][i % 8];
    const c = begin(example(i, start, reason, lang), start);
    c.scope = scope;
    c.contact = c.id;
    const send = async (text, t) =>
      receive(c, text, { now: t, api: demoApi, save: () => {} });
    const date = nextDate(start);
    if (i === 0) {
      await send(
        "I was in a meeting and missed the call. Can you try again " +
          (date === istDate(start, 1) ? "tomorrow" : date) +
          "?",
        start + 60000,
      );
      await send("Evening works best for me", end);
    } else if ([1, 6, 9, 13, 19, 28].includes(i)) {
      await send(
        i === 1
          ? "Can I speak to someone about my address?"
          : "Please connect me to a human",
        end,
      );
    } else if (i === 2) await send("ஆன்லைனில் செலுத்தலாமா?", end);
    else if (i === 3) await send("कल दोपहर में भेज दीजिए", end);
    else if (i === 4 || i === 7) {
      record(c, "Waiting for customer", end);
    } else {
      const req = [
        date + " morning",
        "Flat 4, Garden Road, near Blue Cafe, 560038",
        "Send a UPI link",
        date + " afternoon",
        "Please return it",
      ][i % 5];
      await send(req, start + 60000);
      await send("Yes", end);
    }
    save(c);
  }
}

// Exercise the real retry loop with a simulated transport. The first call mutates the
// mock courier state then throws, so the client has to replay its idempotency key.
export function transportFor(c, now) {
  if (!c.dropAck) return demoApi;
  const transport = new Tms("simulator-" + c.id, {
    send: async (url, { headers }) => {
      const key = headers["Idempotency-Key"];
      c.attempts = (c.attempts || 0) + 1;
      if (!c.bookings.includes(key)) {
        c.bookings.push(key);
        record(c, "Simulation · courier accepted update", now);
        throw new Error("Connection dropped after commit");
      }
      record(c, "Same key replayed · duplicate prevented", now);
      return Response.json({ ok: true });
    },
  });
  return { ...demoApi, write: transport.write.bind(transport) };
}
