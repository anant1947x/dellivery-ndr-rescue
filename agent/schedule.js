const dayMs = 86400000;
export function istDate(time, offset = 0) {
  return new Date(time + 19800000 + offset * dayMs).toISOString().slice(0, 10);
}
export function validDate(date, now) {
  return (
    [0, 1, 2, 3].some((i) => istDate(now, i) === date) &&
    new Date(date).getUTCDay() !== 0
  );
}
const dayWords = [
  /\bsun(?:day)?\b|रविवार|इतवार|ஞாயிறு|\bravivar\b/,
  /\bmon(?:day)?\b|सोमवार|திங்கள்|\bsomvaar?\b/,
  /\btue(?:s|sday)?\b|मंगलवार|செவ்வாய்/,
  /\bwed(?:nesday)?\b|बुधवार|புதன்/,
  /\bthu(?:rs?|rsday)?\b|गुरुवार|வியாழன்/,
  /\bfri(?:day)?\b|शुक्रवार|வெள்ளி/,
  /\bsat(?:urday)?\b|शनिवार|சனி/,
];
const dateWords = [
  /\b(?:today|aaj|aj|indru|innaiku)\b|आज|இன்று|இன்னைக்கு/g,
  /\b(?:tom+or+ow|tom+or+o|tom+rw|tmrw|tmr|tmw|kal|kl|naalai|nalai|naalaikku|naalaiki)\b|कल|நாளை|நாளைக்கு/g,
  /\bday (?:after|aft) (?:tom+or+ow|tmrw|tmr)|\b(?:parso+n?|parsu|parson|naalai marunaal|naalai maru naal)\b|परस[ोौ]|நாளை\s*மறுநாள்|மறுநாள்/g,
  /\b(?:in three days|teen din baad)\b|तीन दिन बाद|மூன்று நாட்கள் கழித்து/g,
];
const periods = [
  [
    "morning",
    /\b(?:morning|mornin|mrng|morn|sub[ae]?ha?|suba+h?|saver[ae]|kaalai|kalai)\b|सुबह|सवेरे|प्रातः|காலை/,
  ],
  [
    "afternoon",
    /\b(?:afternoon|noon|aftnoon|aftn|d[ou]p[ae]?h?a?r|dophr|madhiyam|mathiyam)\b|दोपहर|मध्याह्न|மதியம்/,
  ],
  [
    "evening",
    /\b(?:evening|evenin|eve|evng|sh+a+m|saam|maalai|malai|saayankaalam)\b|शाम|सायं|மாலை/,
  ],
];
const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
function calendar(day, month, year, now) {
  const current = Number(istDate(now).slice(0, 4));
  const y = year
    ? +year + (year.length === 2 ? 2000 : 0)
    : current + (month === 1 && istDate(now).slice(5, 7) === "12" ? 1 : 0);
  return [y, String(month).padStart(2, "0"), String(day).padStart(2, "0")].join(
    "-",
  );
}

// Collect all mentions rather than choosing the first match. Two incompatible
// days or periods need clarification, including conflicts with an explicit date.
export function schedule(text, now) {
  let x = text.toLowerCase().replace(/\s+/g, " ").trim();
  const dates = new Set(),
    slots = new Set();
  let uncertain = false;
  // An interval ending in am/pm is not a day-month pair. Compare both
  // endpoints and ask for a slot when the interval crosses a boundary.
  x = x.replace(
    /\b(\d{1,2})\s*(?:-|–|to)\s*(\d{1,2})\s*([ap])\.?m\b/g,
    (_, start, end, period) => {
      if (+start > +end && +start !== 12) uncertain = true;
      return start + period + "m " + end + period + "m";
    },
  );
  x = x.replace(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/g, (_, y, m, d) => {
    dates.add(calendar(+d, +m, y, now));
    return " ";
  });
  x = x.replace(
    /\b(\d{1,2})[/.\-](\d{1,2})(?:[/.\-](\d{2,4}))?\b(?!\s*[ap]m)/g,
    (_, d, m, y) => {
      dates.add(calendar(+d, +m, y, now));
      return " ";
    },
  );
  x = x.replace(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b(?:,? (20\d\d))?/g,
    (_, d, m, y) => {
      dates.add(calendar(+d, months.indexOf(m) + 1, y, now));
      return " ";
    },
  );
  x = x.replace(
    /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* (\d{1,2})(?:st|nd|rd|th)?\b(?:,? (20\d\d))?/g,
    (_, m, d, y) => {
      dates.add(calendar(+d, months.indexOf(m) + 1, y, now));
      return " ";
    },
  );
  x = x.replace(
    /(?:\b(?:in|after) (\d+|two|one) days?\b|\b(\d+) (?:din|दिन)(?: बाद| baad)?|\b(\d+) days? (?:later|from now))/g,
    (_, a, b, c) => {
      const token = a || b || c;
      const value = token === "two" ? 2 : token === "one" ? 1 : Number(token);
      dates.add(value <= 3 ? istDate(now, value) : "invalid");
      return " ";
    },
  );
  for (const i of [2, 3, 1, 0])
    x = x.replace(dateWords[i], () => {
      dates.add(istDate(now, i));
      return " ";
    });
  for (const [i, re] of dayWords.entries())
    if (re.test(x))
      dates.add(istDate(now, (i - new Date(istDate(now)).getUTCDay() + 7) % 7));
  if (
    /next (?:week|month)|yesterday|अगले हफ्ते|अगले सप्ताह|அடுத்த வாரம்|(?:in|after) (?:four|five|six|seven) days|(?:next|this) weekend/.test(
      x,
    )
  )
    dates.add("invalid");
  for (const [name, re] of periods) if (re.test(x)) slots.add(name);
  for (const m of x.matchAll(
    /\b(\d{1,2})(?::([0-5]\d))?\s*([ap])\.?m\b|\b([01]?\d|2[0-3]):([0-5]\d)\b/g,
  )) {
    if (m[1] && (+m[1] < 1 || +m[1] > 12)) {
      uncertain = true;
      continue;
    }
    const hour =
      m[4] !== undefined ? +m[4] : (+m[1] % 12) + (m[3] === "p" ? 12 : 0);
    if (hour < 6 || hour >= 22) uncertain = true;
    else slots.add(hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening");
  }
  if (/\b(?:night|midnight|tonight|raat)\b|रात|இரவு/.test(x)) uncertain = true;
  return {
    date: dates.size > 1 ? "invalid" : [...dates][0],
    slot: slots.size === 1 && !uncertain ? [...slots][0] : undefined,
    ambiguous: slots.size > 1 || uncertain,
  };
}

export function nextDate(now) {
  return [1, 2, 3].map((i) => istDate(now, i)).find((d) => validDate(d, now));
}
