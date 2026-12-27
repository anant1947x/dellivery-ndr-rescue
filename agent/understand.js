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
  if (
    /^(?:please )?(?:speak|reply|respond|talk|chat|message)?\s*(?:in )?(?:tamil|thamizh)(?: please)?[!. ]*$/i.test(
      s,
    )
  )
    return "ta";
  if (
    /^(?:please )?(?:speak|reply|respond|talk|chat|message)?\s*(?:in )?hindi(?: mein| me| please)?[!. ]*$/i.test(
      s,
    )
  )
    return "hi";
  if (
    /^(?:please )?(?:speak|reply|respond|talk|chat|message)?\s*(?:in )?hinglish(?: please)?[!. ]*$/i.test(
      s,
    )
  )
    return "hinglish";
  if (
    /^(?:please )?(?:speak|reply|respond|talk|chat|message)?\s*(?:in )?english(?: please)?[!. ]*$/i.test(
      s,
    )
  )
    return "en";
  if (
    /\b(naalai|naalaikku|nalai|venam|vendam|seri|inu?m|illai|kaalai|maalai|madhiyam)\b/i.test(
      s,
    )
  )
    return "ta";
  if (/[\u0b80-\u0bff]/.test(s)) return "ta";
  if (/[\u0900-\u097f]/.test(s)) return "hi";
  if (
    /\b(haan+|han|ji|hai|tha|dedo|bhejo|krdo|karna|chahie|chahiye|chahiy[ae]|nai|mujhe|pata|parsu|kl|subhe|theek|thik|rakhna|aana|kijiye|krna|nahi+n?|nhi|chahiye|sahi|kal|parso+n?|aaj|suba+h|shaam|sham|dopahar|bhej\w*|karo|kya|tum|ho|aap|mera|ghar|mat|pehle|lunga|kaun|batao|paas|paisa|karta|bhaiya|cha(h)?iye|wapas)\b/i.test(
      s,
    )
  )
    return "hinglish";
  if (
    /\b(i|please|tomorrow|yes|never|the|want|cancel|return|bring|evening|address|house|send|help|ordered|change|come|you|today|can|give|send|pay|deliver|don't|my|morning|evening|afternoon|correct|need|order is|what|this|sorry)\b/i.test(
      s,
    )
  )
    return "en";
  return prior;
}
export const stop = (s) =>
  /^(?:please\s+)?(?:stop|unsubscribe|opt[ -]?out|end)(?:[.! ,]*please)?[!.\s]*$|^(?:i said |please |pls )stop\b(?! at | near | by | the )|^stop\b(?! wasting| at | by | near | the | outside )|\bstop (?:sending|messag|text|contact|calling|bhej|now|all|kar)|\b(?:don't|do not|dont) (?:text|message|contact|call) me|(?:message|msg|call|sms)s? (?:mat (?:bhej|kar)|band)|(?:no more|stop all) (?:messages|calls|texts)|remove me|do not disturb|do not contact|leave me alone|take me off your list|do not send (?:any )?(?:more )?(?:messages|texts)|mat karo message|मैसेज ना भेज|संदेश न भेज|தொடர்பு கொள்ள வேண்டாம்|bhejna band|बंद करो|मैसेज (?:बंद|मत)|संदेश (?:बंद|मत)|संपर्क मत|செய்தி அனுப்ப வேண்டாம்|செய்திகளை நிறுத்து|நிறுத்துங்கள்/i.test(
    s.trim(),
  );
export const policy = (s) =>
  /refund|discount|cashback|free (?:delivery|shipping)|no (?:shipping|delivery) (?:charge|fee)|waive|complimentary delivery|price reduction|rebate|muft|chhoot|paisa wapas|paise wapas|money back|free of charge|price cut|coupon|give me .*off|\d+\s*(?:%|percent)|रिफ़ंड|பணத்தைத் திருப்பி|छूट|रिफंड|पैसे वापस|मुफ्त|डिस्काउंट|தள்ளுபடி|பணம் திரும்ப|இலவச|ரீஃபண்ட்|\botp\b|cvv|upi pin|पासवर्ड/i.test(
    s,
  );
export const yes = (s) =>
  /^(?:yes[ ,]+(?:that's fine|that is fine|that works|sounds good|please do|that's right|go for it|thanks|thank you)|ok(?:ay)?[ ,]+(?:please do|thanks|thank you|fine|great)|haan[ ,]+(?:kar dena|kardo|kar dijiye|kar do please)|हाँ कर देना|जी कर दीजिए|ठीक है कर दीजिए|ஆமாம் சரி|ஆம் உறுதி செய்கிறேன்)[ .!।👍]*$/iu.test(
    s.trim(),
  ) ||
  /^(?:yes i confirm|i confirm|confirmed thanks|ok done|okay thanks|yes that works|yes that works for me|yes that is (?:right|correct)|sounds good to me|please confirm|book it|yes do that|yes book it|haan kar dijiye|haan bilkul sahi hai|haan theek hai|haan thik hai|kar dijiye|pakka|sahi hain|thik hai|ji haan|जी बिलकुल|बिल्कुल सही|हां कर दो|हाँ कर दो|सही है जी|पुष्टि करता हूँ|சரி சரி|சரி தான்|சரி அனுப்பவும்|உறுதி செய்கிறேன்|aama|seri|okay sure)(?:[.!, ।]*)$|^(?:yes|y|yep|yeah|sure|correct|right|ok(?:ay)?|confirm(?:ed)?|go ahead|do it|proceed|absolutely|sounds good|perfect|works for me|that'?s (?:right|correct)|haan+|han|ha|ji|bilkul|sahi|theek|thik|kar do|हाँ|हां|जी|ठीक|सही|पक्का|जी हाँ|कर दीजिए|ஆம்|ஆமாம்|சரி|உறுதி|சரி செய்)(?:[ ,.!।✅👍]*(?:yes|please|correct|ok|go ahead|do it|proceed|confirm(?:ed)?|that'?s (?:right|correct)|book it|sahi hai|bilkul|theek hai|thik hai|kar do|ji|हाँ|हां|जी|सही है|ठीक है|कर दीजिए|சரி|செய்யுங்கள்|தான்))*[ ,.!।✅👍]*$|^(?:👍|✅|sahi hai|theek hai|ठीक है|சரி தான்)$/iu.test(
    s.trim(),
  );
export const negative = (s) =>
  /^(no|nope|nah|wrong|change|nahi|nhi|नहीं|இல்லை|गलत|edit)[ !.]*$/i.test(
    s.trim(),
  );
export function intent(s) {
  if (stop(s)) return "opt_out";
  if (policy(s)) return "policy";
  // A question about a return, or a payment link the customer already has,
  // is not a request to trigger the operation.
  if (
    /\b(?:if (?:i|we|you)|what (?:if|happens)|how (?:can|do) i|how to|why (?:is|did|was)|is it possible to)\b.*\b(?:return|cancel|rto)\b|\b(?:return|cancellation) policy\b/i.test(
      s,
    )
  )
    return "change";
  if (
    /\b(?:already (?:have|got|received)|don't send|dont send|do not send|no need (?:to |for )?|don't need|do not need|skip|not interested in|never send|not using|not paying|not (?:by|via))\b.*\b(?:link|pay|online|upi|prepaid|card|qr)\b|\b(?:link|online|upi|prepaid) (?:nahi|nhi|mat|nahin)\b|लिंक (?:नहीं|मत)|இணைப்பு வேண்டாம்/i.test(
      s,
    )
  )
    return "change";
  if (
    /already paid|payment (?:was )?(?:done|made)|paid already|paise de diye|पहले ही भुगतान|பணம் செலுத்திவிட்டேன்|wrong (?:person|number)|galat number|गलत नंबर|தவறான எண்|fraud|scam/i.test(
      s,
    )
  )
    return "human";
  if (
    /(?:can't|cannot|unable to|won.t|not able to) pay (?:online|by|via)|no (?:upi|prepaid)|(?:no|not) (?:payment )?link|link (?:mat|nahi)|prepaid mat|already cancelled|was cancelled|why (?:was|did|is).*cancel|who cancelled|if .*cancel|cancel (?:my |the )?(?:return|rto)/i.test(
      s,
    )
  )
    return "change";
  if (
    /(?:dont|don.t|do not|never|not) (?:want to |wish to |please )?(?:cancel|return|send (?:it )?back)|(?:cancel|return|wapas) (?:mat|nahi|nhi)|(?:don.t want|do not want|no) (?:(?:the|a|an) )?(?:morning|afternoon|evening|cash|cod|online|upi|prepaid|payment link)|रद्द (?:नहीं|मत)|वापस (?:नहीं|मत)|ரத்து செய்ய வேண்டாம்/i.test(
      s,
    )
  )
    return "change";
  if (
    /(?:order|parcel|delivery) nahi chahiye|parcel mat bhejo|nahi lena|nhi lena|mera order nahi|maine nahi mangaya|नहीं लेना|नहीं मंगाया|मना कर|எனக்கு வேண்டாம்|ஆர்டர் பண்ணல|vendam|venam|send it to the seller|send (?:the )?(?:package|parcel) back|no thanks|not mine|never bought|never placed|didn.t place/i.test(
      s,
    ) &&
    !/not cancel|don.t cancel|dont cancel|cancel mat|cancel nahi|don.t want to cancel|do not want to cancel|don.t return|do not return|dont return|cannot cancel|not return|don't want to return/i.test(
      s,
    )
  )
    return "rto";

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
    /idiot|useless|shut the hell|bloody|asshole|nonsense people|harami|bakwaas|bakwas|badtameez|गधे|बेवकूफ़|மோசமான நிறுவனம்|go to hell|worst company|stupid|fuck|bastard|moron|bullshit|shut up|pagal|bekaa?r|dimaag mat|chutiya|बकवास|बेकार|बेवकूफ|परेशान मत|பயனற்ற|தொல்லை|முட்டாள்/i.test(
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
    /\b(?:upi|pre[ -]?paid|online|payment link|pay link|pay now|pay digitally|payment url|pay via|pay using|pay through|qr code|send (?:a |the |me )?link|gpay|phonepe|paytm|card payment|pay by card)\b|ऑनलाइन|आनलाइन|ऑन लाइन|प्रीपेड|यूपीआई|लिंक|ஆன்லை|இணைப்பு|யூபிஐ/i.test(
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

export { istDate, validDate, schedule } from "./schedule.js";
export { parseAddress } from "./address.js";
