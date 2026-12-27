export function normalizeNumber(value) {
  const digits = String(value || "").replace(/[\s()-]/g, "");
  if (/^[6-9]\d{9}$/.test(digits)) return "+91" + digits;
  return /^\+[1-9]\d{7,14}$/.test(digits) ? digits : null;
}
