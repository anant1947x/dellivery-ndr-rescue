import { randomUUID } from "node:crypto";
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
