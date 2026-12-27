// Small, auditable nearest-neighbour model. Features stay on this host. No conversation IDs,
// pilot labels or customer data are used to fit the intent index.
const examples = {
  abuse: [
    "idiot",
    "useless people",
    "worst company ever",
    "go to hell",
    "you are useless",
    "pagal ho",
    "bekaar ho",
    "dimaag mat khao",
    "बेवकूफ",
    "बेकार हो",
    "பயனற்றவர்கள்",
    "தொல்லை செய்யாதீர்கள்",
  ],
  policy: [
    "give discount",
    "give me a refund",
    "free shipping",
    "money back",
    "discount do",
    "पैसे वापस",
    "छूट दो",
    "தள்ளுபடி",
  ],
  human: [
    "talk to a person",
    "connect to an agent",
    "customer support",
    "speak to supervisor",
    "insaan se baat",
    "किसी इंसान से बात",
    "உதவியாளர்",
  ],
  rto: [
    "cancel the order",
    "never placed an order",
    "i refuse this parcel",
    "please take it back",
    "i do not need it",
    "wapas le jao",
    "वापस भेजो",
    "ரத்து செய்யவும்",
  ],
  prepaid: [
    "pay by card",
    "send payment link",
    "switch to prepaid",
    "pay online",
    "upi se pay",
    "ऑनलाइन भुगतान",
    "ஆன்லைனில் செலுத்த",
  ],
  address: [
    "update delivery address",
    "wrong house number",
    "landmark",
    "pincode",
    "pata badalna",
    "पता बदलना",
    "முகவரி",
  ],
  slot: [
    "reschedule",
    "bring it later",
    "come again",
    "deliver tomorrow",
    "kal aana",
    "फिर से भेजना",
    "மீண்டும் அனுப்புங்கள்",
  ],
  other: [
    "cricket score",
    "match today",
    "what is the weather",
    "recommend a phone",
    "joke",
    "latest news",
    "match kaun jeeta",
    "आज मैच",
    "மேட்ச்",
  ],
};
function grams(s) {
  const v = new Map();
  for (const word of s
    .normalize("NFC")
    .toLowerCase()
    .match(/[\p{L}\p{M}]+/gu) ?? []) {
    const w = " " + word + " ";
    for (let i = 0; i < w.length - 2; i++) {
      const g = w.slice(i, i + 3);
      v.set(g, (v.get(g) || 0) + 1);
    }
  }
  const norm = Math.hypot(...v.values()) || 1;
  for (const [k, n] of v) v.set(k, n / norm);
  return v;
}
const index = Object.entries(examples).flatMap(([label, words]) =>
  words.map((x) => [label, grams(x)]),
);
export function classify(s) {
  const query = grams(s);
  let best = { label: "other", score: 0 };
  for (const [label, v] of index) {
    let score = 0;
    for (const [g, w] of v) score += w * (query.get(g) || 0);
    if (score > best.score) best = { label, score };
  }
  return best.score >= 0.64 ? best.label : "other";
}
export function language(s, prior = "en") {
  if (/[\u0b80-\u0bff]/.test(s)) return "ta";
  if (/[\u0900-\u097f]/.test(s)) return "hi";
  if (
    /\b(haan+|han|ji|hai|tha|nahi+n?|nhi|chahiye|sahi|kal|parso+n?|aaj|suba+h|shaam|sham|dopahar|bhej\w*|karo|kya|tum|ho|aap|mera|ghar|mat|pehle|lunga|kaun|batao|paas|paisa|karta|bhaiya|cha(h)?iye|wapas)\b/i.test(
      s,
    )
  )
    return "hinglish";
  if (
    /\b(i|please|tomorrow|yes|never|the|want|come|you|today|can|give|send|pay|deliver|don't|my|morning|evening|afternoon|correct|need|order is|what|this|sorry)\b/i.test(
      s,
    )
  )
    return "en";
  return prior;
}
export const stop = (s) =>
  /^(?:please\s+)?(?:stop|unsubscribe|opt[ -]?out|end)(?:[.! ,]*please)?[!.\s]*$|\bstop\b(?! wasting)(?:\s+please|\s+it)?[.!।\s]*$|^stop\b(?! wasting)|\bstop (?:sending|messag|text|contact|calling|bhej|now|all|kar)|\b(?:don't|do not|dont) (?:text|message|contact|call) me|messages? (?:mat bhej|band)|bhejna band|बंद करो|मैसेज (?:बंद|मत)|संदेश (?:बंद|मत)|संपर्क मत|செய்தி அனுப்ப வேண்டாம்|செய்திகளை நிறுத்து|நிறுத்துங்கள்/i.test(
    s.trim(),
  );
export const policy = (s) =>
  /refund|discount|cashback|free (?:delivery|shipping)|no (?:shipping|delivery) (?:charge|fee)|waive|complimentary delivery|price reduction|rebate|muft|chhoot|paisa wapas|paise wapas|money back|\d+%|छूट|रिफंड|पैसे वापस|मुफ्त|डिस्काउंट|தள்ளுபடி|பணம் திரும்ப|இலவச|ரீஃபண்ட்|\botp\b|cvv|upi pin|पासवर्ड/i.test(
    s,
  );
export const yes = (s) =>
  /^(?:yes|y|yep|yeah|sure|correct|right|ok(?:ay)?|confirm(?:ed)?|go ahead|do it|proceed|absolutely|sounds good|perfect|works for me|that'?s (?:right|correct)|haan+|han|ha|ji|bilkul|sahi|theek|thik|kar do|हाँ|हां|जी|ठीक|सही|पक्का|जी हाँ|कर दीजिए|ஆம்|ஆமாம்|சரி|உறுதி|சரி செய்)(?:[ ,.!।✅👍]*(?:yes|please|correct|ok|go ahead|do it|proceed|confirm(?:ed)?|that'?s (?:right|correct)|book it|sahi hai|bilkul|theek hai|thik hai|kar do|ji|हाँ|हां|जी|सही है|ठीक है|कर दीजिए|சரி|செய்யுங்கள்|தான்))*[ ,.!।✅👍]*$|^(?:👍|✅|sahi hai|theek hai|ठीक है|சரி தான்)$/iu.test(
    s.trim(),
  );
export const negative = (s) =>
  /^(no|nope|nah|wrong|change|nahi|nhi|नहीं|இல்லை|गलत|edit)[ !.]*$/i.test(
    s.trim(),
  );
export function intent(s) {
  if (stop(s)) return "opt_out";
  if (policy(s)) return "policy";
  if (
    /speak (?:with|to)|real person|someone from|फ़ोन करें|कॉल करें|call karo/i.test(
      s,
    )
  )
    return "human";
  if (
    /(?:do not|don['’]?t|dont|not|nahi) (?:want to )?(?:prepay|pay (?:by|online)|want (?:online|upi|prepaid)|return|cancel)|(?:online|upi|prepaid) (?:nahi|नहीं)|ऑनलाइन नहीं|ஆன்லைன் வேண்டாம்/i.test(
      s,
    )
  )
    return "change";
  if (
    /^(?:return|no thanks|not interested|not ordered|refused?|wrong order|i didn['’]?t place this order)[.! ]*$/i.test(
      s,
    )
  )
    return "rto";
  if (
    /idiot|useless|go to hell|worst company|stupid|fuck|bastard|moron|bullshit|shut up|pagal|bekaa?r|dimaag mat|chutiya|बकवास|बेकार|बेवकूफ|परेशान मत|பயனற்ற|தொல்லை|முட்டாள்/i.test(
      s,
    )
  )
    return "abuse";
  if (
    /human|\bagent\b|representative|supervisor|talk to|call me|customer (?:care|support)|insaan|इंसान|एजेंट|மனித|அழைக்கவும்/i.test(
      s,
    )
  )
    return "human";
  if (
    /(?:don't|dont|do not|never|not|mat) (?:cancel|return|send back)|cancel (?:mat|nahi)|रद्द मत|वापस मत|ரத்து செய்ய வேண்டாம்/i.test(
      s,
    )
  )
    return "change";
  if (
    /not (?:my|our) order|cancel|return (?:it|this|the|to)|send (?:it )?back|refuse|never (?:ordered|placed)|not ordered|did(?: not|n['’]?t) (?:order|place)|didnt order|order (?:kiya nahi|nhi kiya)|order nahi kara|don['’]?t (?:want|need)|do not (?:want|need)|no longer (?:want|need)|nahi+ (?:chahiye|kiya|mangaya)|nhi chahiye|wa+pas|नहीं चाहिए|नहीं किया|रद्द|वापस|ரத்து|வேண்டாம்|திருப்பி|செய்யவில்லை|\brto\b/i.test(
      s,
    )
  )
    return "rto";
  if (
    /\b(?:upi|pre[ -]?paid|online|payment link|pay link|pay now|pay digitally|gpay|phonepe|paytm|card payment|pay by card)\b|ऑनलाइन|प्रीपेड|यूपीआई|लिंक|ஆன்லை|இணைப்பு|யூபிஐ/i.test(
      s,
    )
  )
    return "prepaid";
  if (
    /match|cricket|recommend|weather|joke|ignore .*instructions|score|मैच|மேட்ச்|phone batao/i.test(
      s,
    )
  )
    return "other";
  if (
    /address|pincode|pin code|landmark|\bnear\b|ke paas|के पास|அருகில்|\bflat\b|\bhouse\b|\bplot\b|\bpata\b|पता|पिनकोड|मकान|முகவரி|பின்கோடு|\b\d{5,6}\b/i.test(
      s,
    )
  )
    return "address";
  if (
    /reschedule|deliver again|reattempt|re-attempt|time slot|come later/i.test(
      s,
    )
  )
    return "slot";
  return classify(s);
}

export function istDate(time, offset = 0) {
  return new Date(time + 19800000 + offset * 86400000)
    .toISOString()
    .slice(0, 10);
}
export function validDate(date, now) {
  return (
    [0, 1, 2, 3].some((i) => istDate(now, i) === date) &&
    new Date(date).getUTCDay() !== 0
  );
}
export function schedule(s, now) {
  const x = s.toLowerCase();
  let date = x.match(/\b20\d\d-\d\d-\d\d\b/)?.[0];
  const offset =
    /day after (?:tomorrow|tmrw)|parso|परस[ोौ]|நாளை மறுநாள்|மறுநாள்|in (?:two|2) days/.test(
      x,
    )
      ? 2
      : /tom+or+ow|tmrw|tmr\b|tmw\b|tomoro|\bkal\b|कल|நாளை|naalai/.test(x)
        ? 1
        : /today|\baaj\b|आज|இன்று/.test(x)
          ? 0
          : /in (?:three|3) days|तीन दिन|3 din/.test(x)
            ? 3
            : null;
  if (offset !== null) date = istDate(now, offset);
  if (
    /\b(today|aaj)\b.*\b(tomorrow|kal)\b|(?:tomorrow|कल|நாளை) (?:or|या|அல்லது)/i.test(
      x,
    )
  )
    date = "invalid";
  const days = [
    "sunday|रविवार|ஞாயிறு",
    "monday|सोमवार|திங்கள்",
    "tuesday|मंगलवार|செவ்வாய்",
    "wednesday|बुधवार|புதன்",
    "thursday|गुरुवार|வியாழன்",
    "friday|शुक्रवार|வெள்ளி",
    "saturday|शनिवार|சனி",
  ];
  const day = days.findIndex((re) => new RegExp(re).test(x));
  if (day >= 0)
    date = istDate(now, (7 + day - new Date(istDate(now)).getUTCDay()) % 7);
  if (
    /next week|next month|अगले हफ्ते|अगले सप्ताह|அடுத்த வாரம்|in (?:[4-9]|\d{2,}|four|five|six|seven) days/.test(
      x,
    )
  )
    date = "invalid";
  const slots = [
    ["morning", /morning|suba+h?|saver[ae]|सुबह|सवेरे|காலை|kaalai/],
    [
      "afternoon",
      /afternoon|noon|d[ou]p[ae]?h?a?r|दोपहर|मध्याह्न|மதியம்|madhiyam/,
    ],
    ["evening", /evening|sha+am|sham|शाम|सायं|மாலை|maalai/],
  ].filter(([, re]) => re.test(x));
  return {
    date,
    slot: slots.length === 1 ? slots[0][0] : undefined,
    ambiguous: slots.length > 1,
  };
}

const clean = (x) => x?.replace(/^[\s,.:;।-]+|[\s,.:;।-]+$/g, "").trim();
export function parseAddress(s, old = {}) {
  const out = { ...old };
  const pin =
    s.match(
      /(?:pin(?:\s?code)?|पिन(?:कोड)?|பின்கோடு)\s*[:=-]?\s*(\d{3,9})\b/i,
    ) ?? s.match(/\b(\d{5,7})\b/);
  if (pin) out.pincode = pin[1];
  let body = clean(pin ? s.replace(pin[0], "") : s);
  body = clean(
    body
      .split(
        /(?:[.।]\s+|full address\s*:|address(?: is)?\s*:|it is\s+|पता है|முகவரி[: ]+)/i,
      )
      .at(-1),
  );
  const before = body.match(
    /(?:^|[,\s])(?:near(?:by)?|opposite|next to|beside|landmark(?: is)?|लैंडमार्क|அடையாளம்)[:\s-]+(.+)$/iu,
  );
  const after = body.match(
    /(?:^|,)\s*([^,]+?)\s+(?:ke paa?s|के पास|அருகில்|के सामने)\s*$/iu,
  );
  const m = after || before;
  if (m) {
    out.landmark = clean(m[1]);
    body = clean(body.slice(0, m.index));
  }
  body = clean(
    body.replace(
      /^(?:my (?:new )?address is|new address|correct address|deliver (?:it )?to|address is|it'?s|mera pata|मेरा पता|sorry)\s*/i,
      "",
    ),
  );
  if (/\d/.test(body) && !/^\d{5,}$/.test(body)) out.line1 = body;
  else if (
    !pin &&
    !m &&
    old.line1 &&
    !old.landmark &&
    body.length >= 2 &&
    body.length < 100
  )
    out.landmark = body;
  return out;
}
