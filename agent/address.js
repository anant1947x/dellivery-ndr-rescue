const clean = (x) => x?.replace(/^[\s,.:;।-]+|[\s,.:;।-]+$/g, "").trim();
const pinLabel =
  /(?:\b(?:pin(?:\s?code)?|postal code|zip(?: code)?)|पिन(?:\s?कोड)?|பின்\s?கோடு)\s*(?:is|hai|है)?\s*[:=-]?\s*(\d[\d -]{2,10}\d)\b/i;
const phone = /(?:\+91[ -]?)?\b[6-9]\d{4}[ -]?\d{5}\b/g;
const label =
  /(?:^|[,\s])(?:near(?:by)?|opp(?:osite)?\.?|next to|beside|behind|in front of|landmark(?: is)?|land mark|लैंडमार्क|पास में|அடையாளம்)[:\s-]+(.+)$/iu;
const suffix =
  /(?:^|,)\s*([^,]+?)\s+(?:ke paa?s|के पास|அருகில்|அருகே|के सामने)\s*$/iu;
const addressStart =
  /^(?:(?:please |pls )?(?:deliver (?:it )?to|send (?:it )?to|change (?:my )?address to|(?:my |the )?(?:correct(?:ed)? |full |new )?(?:delivery )?address(?: is)?|it'?s|it is|mera (?:naya )?pata|मेरा (?:नया )?पता|पता है|முகவரி|sorry)\s*[:=-]?\s*)+/i;

export function parseAddress(s, old = {}) {
  const out = { ...old };
  let body = s
    .replace(phone, "")
    .replace(/\n+/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
  const pin =
    body.match(pinLabel) ?? body.match(/\b(\d{3}[ -]\d{3}|\d{5,7})\b/);
  if (pin) {
    out.pincode = pin[1].replace(/\D/g, "");
    body = body.replace(pin[0], "");
  }
  body = clean(
    body
      .replace(
        /^.*?(?:missing|galat|incorrect|wrong)(?: tha| hai)?[.।]\s+/i,
        "",
      )
      .replace(
        /^(?:the |my )?address (?:is )?(?:wrong|incorrect|galat hai)[.,]?\s*|^(?:पता गलत है।|முகவரி தவறு\.)\s*/i,
        "",
      ),
  );
  body = clean(
    body
      .replace(
        /^.*?(?:full address|correct address|new address)\s*[:=]\s*/i,
        "",
      )
      .replace(addressStart, ""),
  );
  const marker = body.match(suffix) || body.match(label);
  if (marker) {
    out.landmark = clean(marker[1]);
    body = clean(body.slice(0, marker.index));
  }
  if (/\d/.test(body) && !/^\d{5,}$/.test(body)) {
    if (
      old.line1 &&
      /^(?:flat|house|door|plot|unit|apartment|room|मकान)\s*(?:no\.?\s*)?[\w/-]+$/i.test(
        body,
      ) &&
      old.line1.includes(",")
    ) {
      out.line1 = body + old.line1.slice(old.line1.indexOf(","));
    } else out.line1 = body;
  } else if (
    !pin &&
    !marker &&
    old.line1 &&
    !old.landmark &&
    body.length >= 2 &&
    body.length < 100 &&
    !/[?]|\b(?:not sure|don't know|no landmark|unknown|sorry|nothing|don't have|what|why|can't|hello)\b/i.test(
      body,
    )
  ) {
    out.landmark = body;
  }
  return out;
}
